// More ways to sign in (NOD-351, NOD-459): the choices on the sign-in screen, the email
// steps, 2FA in Settings, and the email/2FA calls to Supabase (with a pretend Supabase).
// The database side of 2FA is in tests/database/two-step-sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { signInChoices, SIGN_IN_SWITCHES, emailProblem, passwordProblem, nameProblem, codeProblem, cleanCode, friendlyError, PROVIDER } from "../../src/logic/sign-in.js";
import { signInOptions } from "../../src/ui/sign-in/signin-options.js";
import { twoStepBlock } from "../../src/ui/settings/two-step.js";
import { emailAuth } from "../../src/store/auth-email.js";

const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");
const ALL_ON = { email: true };

test("only Google shows until email is switched on in Supabase", () => {
  assert.deepEqual(SIGN_IN_SWITCHES, { email: false }, "switch it on only once the mail sender is set up");
  assert.deepEqual(signInChoices(), ["google"]);
  assert.deepEqual(signInChoices(ALL_ON), ["google", "email"]);
  const html = signInOptions({});
  assert.match(html, /Continue with Google/);
  assert.doesNotMatch(html, /Microsoft|Continue with email/);
  assert.deepEqual(Object.keys(PROVIDER), ["google"], "Microsoft sign-in was taken out (NOD-476)");
});

test("all on: two choices, Google first; tapping one says which is opening", () => {
  const html = signInOptions({}, ALL_ON);
  const order = ["Continue with Google", "Continue with email"].map((t) => html.indexOf(t));
  assert.ok(order.every((i, k) => i > -1 && (k === 0 || i > order[k - 1])), "Google, then email");
  assert.doesNotMatch(html, /microsoft/i);
  const opening = signInOptions({ signingIn: "google" }, ALL_ON);
  assert.match(opening, /Opening Google…/);
  assert.equal((opening.match(/ disabled/g) || []).length, 2, "every choice waits while one opens");
});

test("email steps: sign in, make an account, reset, check your email", () => {
  const ui = (authStep, extra = {}) => ({ authStep, authDraft: { email: "a@b.co", name: "Ti<b>" }, ...extra });
  const signin = signInOptions(ui("signin"), ALL_ON);
  assert.match(signin, /data-auth-form="signin"/);
  assert.match(signin, /autocomplete="current-password"/);
  assert.match(signin, /Forgot password\?/);
  assert.match(signin, /value="a@b.co"/);
  const signup = signInOptions(ui("signup"), ALL_ON);
  assert.match(signup, /autocomplete="new-password"/);
  assert.match(signup, /value="Ti&lt;b&gt;"/, "typed text is escaped");
  assert.match(signup, /2FA/, "sign-up points people at 2FA");
  assert.match(signInOptions(ui("forgot"), ALL_ON), /Send the link/);
  assert.match(signInOptions(ui("sent", { authSent: "reset" }), ALL_ON), /If there's an account for/, "never says whether the email has an account");
  // Email switched off: an email step falls back to the buttons.
  assert.match(signInOptions(ui("signup")), /Continue with Google/);
  // A password is never drawn back into the page.
  assert.doesNotMatch(signInOptions({ authStep: "signin", authDraft: { password: "hunter22!" } }, ALL_ON), /hunter22/);
});

test("the 2FA code and new-password steps show even with email switched off", () => {
  const code = signInOptions({ authStep: "code", signInError: "That code didn't work." });
  assert.match(code, /Two-step sign-in/);
  assert.match(code, /autocomplete="one-time-code"/);
  assert.match(code, /role="alert"/);
  assert.match(code, /Use another account/);
  assert.match(signInOptions({ authStep: "new-password" }), /Pick a new password/);
});

test("boxes say what's wrong in plain words", () => {
  assert.equal(emailProblem(" Titus@Example.com "), "");
  assert.match(emailProblem(""), /Type your email/);
  assert.match(emailProblem("titus@"), /doesn't look like/);
  assert.equal(passwordProblem("popcorn9"), "");
  assert.match(passwordProblem("short1"), /at least 8/);
  assert.match(passwordProblem("popcornpopcorn"), /number or a symbol/);
  assert.match(passwordProblem("12345678"), /number or a symbol/);
  assert.match(nameProblem("  "), /first name/);
  assert.equal(codeProblem("123 456"), "");
  assert.equal(cleanCode("123-456"), "123456");
  assert.match(codeProblem("12345"), /6-digit/);
});

test("Supabase errors become plain words, and never reveal whether an email has an account", () => {
  assert.equal(friendlyError({ code: "invalid_credentials" }), friendlyError({ message: "Invalid login credentials" }));
  assert.match(friendlyError({ code: "over_email_send_rate_limit" }), /Try again in an hour/);
  assert.match(friendlyError({ code: "mfa_verification_failed" }), /newest one/);
  assert.match(friendlyError({ status: 429 }), /Too many tries/);
  assert.equal(friendlyError({ code: "who_knows" }, "Fallback"), "Fallback");
});

// A pretend Supabase that writes down every call.
function fakeSupabase({ factors = [], aal = { currentLevel: "aal1", nextLevel: "aal1" }, provider = "email" } = {}) {
  const calls = [];
  const rec = (name, answer = {}) => async (arg) => { calls.push([name, arg]); return { data: answer, error: null }; };
  return {
    calls,
    auth: {
      signInWithPassword: rec("signInWithPassword"),
      signUp: rec("signUp", { session: null }),
      resetPasswordForEmail: async (email, opts) => { calls.push(["reset", email, opts]); return { error: null }; },
      updateUser: rec("updateUser"),
      getUser: async () => ({ data: { user: { app_metadata: { provider } } } }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: aal, error: null }),
        listFactors: async () => ({ data: { all: factors, totp: factors.filter((f) => f.status === "verified") }, error: null }),
        challengeAndVerify: rec("challengeAndVerify"),
        enroll: rec("enroll", { id: "new", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "ABC" } }),
        unenroll: rec("unenroll"),
      },
    },
  };
}
const backHere = ({ reset } = {}) => `https://moviemarkey.com/${reset ? "?reset=1" : ""}`;

test("email calls: tidy email, name saved for the profile, links come back here", async () => {
  const sb = fakeSupabase();
  const a = emailAuth(sb, { backHere });
  await a.signInWithPassword(" Titus@Example.com ", "pw");
  assert.deepEqual(sb.calls[0], ["signInWithPassword", { email: "titus@example.com", password: "pw" }]);
  assert.deepEqual(await a.signUp("t@e.co", "popcorn9", " Titus "), { signedIn: false });
  assert.deepEqual(sb.calls[1][1].options, { emailRedirectTo: "https://moviemarkey.com/", data: { name: "Titus" } });
  await a.sendReset("t@e.co");
  assert.equal(sb.calls[2][2].redirectTo, "https://moviemarkey.com/?reset=1");
  assert.equal(await a.method(), "email");
});

test("2FA calls: code asked only when it's on, codes checked against the verified app", async () => {
  assert.equal(await emailAuth(fakeSupabase(), { backHere }).needsCode(), false);
  const on = fakeSupabase({ factors: [{ id: "f1", factor_type: "totp", status: "verified" }], aal: { currentLevel: "aal1", nextLevel: "aal2" } });
  const a = emailAuth(on, { backHere });
  assert.equal(await a.needsCode(), true);
  await a.verifyCode("123 456");
  assert.deepEqual(on.calls.at(-1), ["challengeAndVerify", { factorId: "f1", code: "123456" }]);
  // Off, with no app: a code can't be checked.
  await assert.rejects(emailAuth(fakeSupabase(), { backHere }).verifyCode("123456"), (e) => e.code === "mfa_factor_not_found");
});

test("turning 2FA on clears a half-finished try first, then gives a QR code and key", async () => {
  const sb = fakeSupabase({ factors: [{ id: "old", factor_type: "totp", status: "unverified" }] });
  const setup = await emailAuth(sb, { backHere }).startEnroll();
  assert.deepEqual(sb.calls[0], ["unenroll", { factorId: "old" }]);
  assert.deepEqual(sb.calls[1], ["enroll", { factorType: "totp", friendlyName: "MovieMarkey" }]);
  assert.deepEqual(setup, { id: "new", qr: "data:image/svg+xml;utf-8,<svg/>", secret: "ABC" });
});

test("Settings → Account: 2FA off, setting up, on, and asking before turning it off", () => {
  assert.match(twoStepBlock({ tfa: {} }), /Checking…/);
  const off = twoStepBlock({ tfa: { ready: true, factor: null, method: "email" } });
  assert.match(off, /Recommended/, "pushed harder for email accounts");
  assert.match(off, /data-tfa="start"/);
  assert.doesNotMatch(twoStepBlock({ tfa: { ready: true, factor: null, method: "google" } }), /Recommended/);
  const setup = twoStepBlock({ tfa: { ready: true, setup: { id: "x", qr: "data:image/svg+xml;utf-8,<svg/>", secret: "ABC\"<" } } });
  assert.match(setup, /<img src="data:image\/svg\+xml;utf-8,&lt;svg\/&gt;"/);
  assert.match(setup, /ABC&quot;&lt;/);
  assert.match(setup, /autocomplete="one-time-code"/);
  const on = twoStepBlock({ tfa: { ready: true, factor: { id: "f1" } } });
  assert.match(on, /On\./);
  assert.match(twoStepBlock({ tfa: { ready: true, factor: { id: "f1" }, askOff: true } }), /Turn off 2FA\?/);
});

test("the website wires it up: Settings shows 2FA, connect asks for the code", async () => {
  assert.match(await read("src/ui/settings/settings.js"), /twoStepBlock\(ctx\.ui\)/);
  const connect = await read("src/store/connect.js");
  assert.match(connect, /needsCode\(\)\) throw \{ code: "needs_code" \}/);
  assert.match(await read("src/ui/app/app-start.js"), /needs_code/);
});

test("the privacy policy, What we store and the sign-in small print match what's kept", async () => {
  const policy = await read("site/privacy.html");
  assert.doesNotMatch(policy, /Microsoft/, "Microsoft sign-in is gone, so the policy no longer lists it");
  // A password is described only while email sign-in is switched on (Privacy 6: no sentence
  // about something the site doesn't offer). Flip the switch and both texts need it back.
  assert.equal(/scrambled copy \(a hash\)/.test(policy), SIGN_IN_SWITCHES.email);
  assert.match(policy, /Two-step sign-in \(2FA\)/);
  const panel = await read("src/ui/settings/privacy.js");
  assert.match(panel, /two-step sign-in \(2FA\)/);
  assert.equal(/password, only as a scrambled copy/.test(panel), SIGN_IN_SWITCHES.email);
  assert.match(await read("src/ui/sign-in/signin.js"), /We keep your name, email, photo \(if your sign-in has one\)/);
});
