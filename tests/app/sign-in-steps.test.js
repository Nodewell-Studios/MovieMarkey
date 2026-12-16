// The email sign-in boxes and the 2FA code step on the page (src/ui/sign-in/signin-events.js): what
// typing keeps, what each step checks before asking Supabase, and the words when it says no.
// Supabase's calls are swapped for pretend ones (auth.email), so nothing reaches the internet.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause } from "../wait.js";

// The real Supabase client keeps a BroadcastChannel open, which keeps Node running: close it.
after(async () => {
  const { supabase } = await import("../../src/store/auth.js");
  await supabase.auth.stopAutoRefresh();
  supabase.auth.broadcastChannel?.close();
});

const FORMS = ["signin", "signup", "forgot", "code", "new-password"].map((f) => `<form data-auth-form="${f}" class="si-form">
  <input data-auth-key="name"><input data-auth-key="email"><input data-auth-key="password"><input data-auth-key="code"></form>`).join("");

async function signInScreen(t, { fails = null, signedIn = false } = {}) {
  const frames = [];
  const { window, document } = useBrowser(t, { html: `${FORMS}<button data-auth="forgot">Forgot?</button><button data-auth="cancel-code">Cancel</button>`,
    extra: { requestAnimationFrame: (f) => frames.push(f) } });
  t.mock.method(globalThis, "fetch", async (url) => { throw new Error(`a test tried the internet: ${url}`); });
  const { auth } = await import("../../src/store/auth.js");
  const calls = [];
  const work = (name) => async (...args) => { calls.push([name, ...args]); if (fails) throw fails; return name === "signUp" ? { signedIn } : undefined; };
  const was = { email: auth.email, remember: auth.remember, signOut: auth.signOut };
  t.after(() => Object.assign(auth, was));
  auth.email = { signInWithPassword: work("signIn"), signUp: work("signUp"), sendReset: work("sendReset"), verifyCode: work("verifyCode"), setPassword: work("setPassword") };
  auth.remember = () => calls.push(["remember"]);
  auth.signOut = async () => calls.push(["signOut"]);
  const { bindSignIn } = await import("../../src/ui/sign-in/signin-events.js");
  const ui = {};
  let draws = 0;
  bindSignIn({ ui, render: () => draws++ });
  const form = (name) => document.querySelector(`[data-auth-form="${name}"]`);
  const fill = (name, values) => { for (const [k, v] of Object.entries(values)) type(form(name).querySelector(`[data-auth-key="${k}"]`), v); };
  const send = async (name) => { form(name).dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); await pause(0); };
  return { window, document, auth, ui, calls, fill, send, frames, draws: () => draws };
}

test("sign-in: each box is checked first, in plain words, before anything is sent", async (t) => {
  const { ui, calls, fill, send } = await signInScreen(t);
  assert.equal(ui.authStep, "choose");
  await send("signin");
  assert.equal(ui.signInError, "Type your email address.");
  fill("signin", { email: "sam@" });
  await send("signin");
  assert.equal(ui.signInError, "That doesn't look like an email address.");
  fill("signin", { email: "sam@example.com" });
  await send("signin");
  assert.equal(ui.signInError, "Type your password.");
  assert.deepEqual(calls, [], "nothing sent yet");
});

test("sign-in: a good email and password are sent, and the password is wiped from the page", async (t) => {
  const { ui, calls, fill, send } = await signInScreen(t);
  fill("signin", { email: "sam@example.com", password: "popcorn42" });
  assert.equal(ui.authDraft.password, "popcorn42", "typing is kept without a redraw");
  await send("signin");
  assert.deepEqual(calls, [["remember"], ["signIn", "sam@example.com", "popcorn42"]]);
  assert.equal(ui.authDraft.password, "", "not kept in memory once sent");
  assert.equal(ui.signingIn, true, "the page reloads from here");
});

test("sign-in: Supabase's no comes back as plain words, and a second tap mid-send is ignored", async (t) => {
  const { ui, calls, fill, send } = await signInScreen(t, { fails: { message: "Invalid login credentials" } });
  fill("signin", { email: "sam@example.com", password: "popcorn42" });
  const first = send("signin");
  await send("signin");
  await first;
  assert.equal(calls.filter(([w]) => w === "signIn").length, 1);
  assert.match(ui.signInError, /email and password don't match/);
  assert.equal(ui.signingIn, false);
  assert.equal(ui.authDraft.password, "");
});

test("making an account: name, email and a mixed password; then 'check your email' or straight in", async (t) => {
  const { ui, calls, fill, send } = await signInScreen(t);
  await send("signup");
  assert.equal(ui.signInError, "Type your first name, so friends know it's you.");
  fill("signup", { name: "Sam", email: "sam@example.com", password: "letmein" });
  await send("signup");
  assert.equal(ui.signInError, "Use at least 8 characters.");
  fill("signup", { password: "popcorn42" });
  await send("signup");
  assert.deepEqual(calls.at(-1), ["signUp", "sam@example.com", "popcorn42", "Sam"]);
  assert.equal(ui.authStep, "sent");
  assert.equal(ui.authSent, "signup");

  const straight = await signInScreen(t, { signedIn: true });
  straight.fill("signup", { name: "Sam", email: "sam@example.com", password: "popcorn42" });
  await straight.send("signup");
  assert.notEqual(straight.ui.authStep, "sent", "no email to check: the page reloads signed in");
});

test("forgot password sends the reset link; the 2FA code and new password steps check their boxes", async (t) => {
  const { ui, calls, fill, send } = await signInScreen(t);
  fill("forgot", { email: "sam@example.com" });
  await send("forgot");
  assert.deepEqual(calls.at(-1), ["sendReset", "sam@example.com"]);
  assert.equal(ui.authSent, "reset");
  fill("code", { code: "12" });
  await send("code");
  assert.equal(ui.signInError, "Type the 6-digit code from your authenticator app.");
  fill("code", { code: "123456" });
  await send("code");
  assert.deepEqual(calls.at(-1), ["verifyCode", "123456"]);
  assert.equal(ui.authDraft.code, "", "the code is wiped once sent");
  assert.equal(ui.signingIn, true, "the page reloads from here, so nothing else can be sent");

  const reset = await signInScreen(t); // back from a reset link: a fresh page
  reset.fill("new-password", { password: "12345678" });
  await reset.send("new-password");
  assert.match(reset.ui.signInError, /Mix in a number or a symbol/);
  reset.fill("new-password", { password: "popcorn42!" });
  await reset.send("new-password");
  assert.deepEqual(reset.calls.at(-1), ["setPassword", "popcorn42!"]);
  assert.equal(reset.ui.authDraft.password, "");
});

test("moving between steps forgets the typed password and puts the cursor in the first box", async (t) => {
  const { document, ui, fill, frames, calls, draws } = await signInScreen(t);
  fill("signin", { password: "half-typed" });
  tap(document, '[data-auth="forgot"]');
  assert.equal(ui.authStep, "forgot");
  assert.equal(ui.authDraft.password, "");
  assert.equal(draws(), 1);
  frames.shift()();
  assert.equal(document.activeElement, document.querySelector(".si-form input"));
  tap(document, '[data-auth="cancel-code"]');
  await pause(0);
  assert.deepEqual(calls, [["signOut"]], "cancelling the code step signs you out");
});

test("with email sign-in switched off on the server, the forms do nothing", async (t) => {
  const { auth, ui, calls, fill, send } = await signInScreen(t);
  auth.email = null;
  fill("signin", { email: "sam@example.com", password: "popcorn42" });
  await send("signin");
  assert.deepEqual(calls, []);
  assert.equal(ui.signingIn, undefined);
});
