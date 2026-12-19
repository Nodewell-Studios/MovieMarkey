// The sign-in choices under the card (NOD-351, NOD-459): Continue with Google,
// or email + password. Each extra choice shows only once it's switched on (logic/sign-in.js).
// The email box walks through its steps in place (ui.authStep); the 2FA code step shows for
// anyone who has 2FA on, whichever way they signed in. Taps and forms: ui/sign-in/signin-events.js.
import { esc } from "../dom.js";
import { signInChoices, SIGN_IN_SWITCHES, PASSWORD_MIN, CODE_BOX } from "../../logic/sign-in.js";
import { LIMITS } from "../../logic/limits.js";
import { GOOGLE_G as G } from "../../data/palette.js";

const GOOGLE_G = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="${G.red}"
  d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="${G.blue}"
  d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="${G.yellow}"
  d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"/><path fill="${G.green}"
  d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>`;
const MAIL = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/></svg>`;

const err = (ui) => (ui.signInError ? `<p class="err" role="alert">${esc(ui.signInError)}</p>` : "");
const v = (ui, k) => esc(ui.authDraft?.[k] ?? "");
const busy = (ui) => (ui.signingIn ? " disabled" : "");
const back = (label = "Other ways to sign in", to = "choose") => `<button class="link si-back" type="button" data-auth="${to}">‹ ${label}</button>`;

// A password is never written back into the page: a redraw empties its box (signin-events.js
// forgets it too), so it can't linger in the page's HTML.
function field(ui, { id, key, label, type = "text", auto, extra = "" }) {
  return `<label class="si-field" for="${id}"><span>${label}</span>
    <input id="${id}" name="${key}" type="${type}" value="${type === "password" ? "" : v(ui, key)}" autocomplete="${auto}" data-auth-key="${key}"${extra}></label>`;
}
const email = (ui) => field(ui, { id: "si-email", key: "email", label: "Email", type: "email", auto: "email", extra: ' autocapitalize="none" spellcheck="false" required' });
const password = (ui, auto, label = "Password") => field(ui, { id: "si-password", key: "password", label, type: "password", auto, extra: ` minlength="${PASSWORD_MIN}" required` });

// The buttons. What the screen opens with.
function choices(ui, switches) {
  const list = signInChoices(switches);
  const wait = ui.signingIn;
  return `<div class="si-choices">
    <button class="btn pri big google" data-action="sign-in" data-provider="google"${busy(ui)}>
      ${GOOGLE_G}<span>${wait === "google" ? "Opening Google…" : "Continue with Google"}</span></button>
    ${list.includes("email") ? `<div class="si-or" aria-hidden="true"><span>or</span></div>
      <button class="btn big si-mail" type="button" data-auth="signin"${busy(ui)}>${MAIL}<span>Continue with email</span></button>` : ""}
  </div>${err(ui)}`;
}

const FORMS = {
  signin: (ui) => `<form class="si-form" data-auth-form="signin" novalidate>
      <h2>Sign in with email</h2>
      ${email(ui)}${password(ui, "current-password")}
      <button class="btn pri big" type="submit"${busy(ui)}>${ui.signingIn ? "Signing in…" : "Sign in"}</button>
      ${err(ui)}
      <p class="si-links"><button class="link" type="button" data-auth="forgot">Forgot password?</button>
        <button class="link" type="button" data-auth="signup">New here? Make an account</button></p>
      ${back()}
    </form>`,
  signup: (ui) => `<form class="si-form" data-auth-form="signup" novalidate>
      <h2>Make an account</h2>
      ${field(ui, { id: "si-name", key: "name", label: "First name", auto: "given-name", extra: ` maxlength="${LIMITS.firstName.max}" data-cap="firstName" required` })}
      ${email(ui)}${password(ui, "new-password")}
      <p class="meta">At least ${PASSWORD_MIN} characters, with a number or a symbol.</p>
      <button class="btn pri big" type="submit"${busy(ui)}>${ui.signingIn ? "Making it…" : "Make my account"}</button>
      ${err(ui)}
      <p class="meta si-tip">We'll email you a link to confirm. After that, turn on 2FA in Settings → Account: we strongly recommend it for email accounts.</p>
      <p class="si-links"><button class="link" type="button" data-auth="signin">Have an account? Sign in</button></p>
      ${back()}
    </form>`,
  forgot: (ui) => `<form class="si-form" data-auth-form="forgot" novalidate>
      <h2>Reset your password</h2>
      <p class="meta">We'll email you a link. Open it in this browser to pick a new password.</p>
      ${email(ui)}
      <button class="btn pri big" type="submit"${busy(ui)}>${ui.signingIn ? "Sending…" : "Send the link"}</button>
      ${err(ui)}
      ${back("Back to sign in", "signin")}
    </form>`,
  sent: (ui) => `<div class="si-form" role="status">
      <h2>Check your email</h2>
      <p>${ui.authSent === "reset" ? "If there's an account for" : "We sent a link to"} <b>${v(ui, "email")}</b>${ui.authSent === "reset" ? ", a reset link is on its way." : "."}</p>
      <p class="meta">Open it in this browser. Nothing there? Look in spam, or wait a minute and try again.</p>
      ${back()}
    </div>`,
  code: (ui) => `<form class="si-form" data-auth-form="code" novalidate>
      <h2>Two-step sign-in</h2>
      <p class="meta">Type the 6-digit code from your authenticator app.</p>
      ${field(ui, { id: "si-code", key: "code", label: "Code", auto: "one-time-code", extra: ` inputmode="numeric" maxlength="${CODE_BOX}" pattern="[0-9 ]*" required` })}
      <button class="btn pri big" type="submit"${busy(ui)}>${ui.signingIn ? "Checking…" : "Confirm"}</button>
      ${err(ui)}
      <p class="si-links"><button class="link" type="button" data-auth="cancel-code">Use another account</button></p>
    </form>`,
  "new-password": (ui) => `<form class="si-form" data-auth-form="new-password" novalidate>
      <h2>Pick a new password</h2>
      ${password(ui, "new-password", "New password")}
      <p class="meta">At least ${PASSWORD_MIN} characters, with a number or a symbol.</p>
      <button class="btn pri big" type="submit"${busy(ui)}>${ui.signingIn ? "Saving…" : "Save and sign in"}</button>
      ${err(ui)}
    </form>`,
};

// ui.authStep, the step of the email box: "choose" (the buttons only), "signin", "signup",
// "forgot", "sent" (check your email), "code" (2FA code after the password) or "new-password"
// (after a reset link).
export function signInOptions(ui, switches = SIGN_IN_SWITCHES) {
  const step = ui.authStep || "choose";
  // Email steps only while email is switched on; the code and new-password steps always.
  const allowed = step === "code" || step === "new-password" || (switches.email && FORMS[step]);
  return allowed && step !== "choose" ? FORMS[step](ui) : choices(ui, switches);
}
