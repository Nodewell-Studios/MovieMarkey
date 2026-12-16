// Signing in and opening your movies: src/store/auth.js (Google, the TV link, deleting your
// account) and src/store/connect.js (which database the page opens, and what stops it).
// Supabase's own calls are swapped for pretend ones, so nothing here goes over the internet.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { useBrowser } from "../helpers/browser.js";

const FRIEND = "0f8fad5b-d9cb-469f-a165-70867728950e";

// The real Supabase client talks to other tabs over a BroadcastChannel, which keeps Node
// running after the last test. Close it at the end.
after(async () => {
  const { supabase } = await import("../../src/store/auth.js");
  await supabase.auth.stopAutoRefresh();
  supabase.auth.broadcastChannel?.close();
});

// The page at `url`, with auth.js and connect.js loaded and Supabase's calls recorded.
async function signInPage(t, url = "https://moviemarkey.com/") {
  const { window } = useBrowser(t, { url });
  const authFile = await import("../../src/store/auth.js");
  const { supabase } = authFile;
  const calls = [];
  // Nothing may reach the real Supabase from a test.
  t.mock.method(globalThis, "fetch", async (address) => { throw new Error(`a test tried the internet: ${address}`); });
  const was = { auth: { ...supabase.auth }, mfa: supabase.auth.mfa.getAuthenticatorAssuranceLevel };
  t.after(() => { Object.assign(supabase.auth, was.auth); delete supabase.functions; supabase.auth.mfa.getAuthenticatorAssuranceLevel = was.mfa; });
  const answers = { invoke: { data: { ok: true }, error: null }, session: null, level: { currentLevel: "aal1", nextLevel: "aal1" } };
  supabase.auth.signInWithOAuth = async (args) => { calls.push(["oauth", args]); return { error: answers.oauthError ?? null }; };
  supabase.auth.signOut = async () => { calls.push(["signOut"]); return { error: null }; };
  supabase.auth.getSession = async () => ({ data: { session: answers.session } });
  supabase.auth.mfa.getAuthenticatorAssuranceLevel = async () => ({ data: answers.level, error: null });
  supabase.auth.resetPasswordForEmail = async (email, options) => { calls.push(["reset", email, options]); return { error: null }; };
  // supabase.functions makes a new client each time it's read, so the pretend one replaces it whole.
  Object.defineProperty(supabase, "functions", { configurable: true, value: { invoke: async (name, { body }) => { calls.push(["invoke", name, body]); return answers.invoke; } } });
  return { window, ...authFile, calls, answers };
}

// A Supabase error the way functions.invoke gives one: the server's JSON answer in error.context.
const httpError = (json) => Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: { json: async () => json } });

test("Google sign-in comes back to this page, keeping a friend link and dropping the old sign-in bits", async (t) => {
  const { auth, calls, window } = await signInPage(t, `https://moviemarkey.com/?friend=${FRIEND}&code=old&reset=1#friends`);
  await auth.signIn();
  assert.deepEqual(calls, [["oauth", { provider: "google", options: { redirectTo: `https://moviemarkey.com/?friend=${FRIEND}` } }]]);
  assert.equal(window.sessionStorage.getItem("mm.friendLink"), FRIEND, "who invited you survives the trip to Google");
  await auth.signIn("not-a-provider");
  assert.equal(calls[1][1].provider, "google", "an unknown provider falls back to Google");
});

test("a failed Google sign-in throws, and an email reset link comes back with ?reset=1", async (t) => {
  const { auth, answers, calls } = await signInPage(t, "https://moviemarkey.com/#home");
  answers.oauthError = new Error("provider is not enabled");
  await assert.rejects(auth.signIn(), /provider is not enabled/);
  await auth.email.sendReset(" Sam@Example.com ");
  assert.deepEqual(calls.at(-1), ["reset", "sam@example.com", { redirectTo: "https://moviemarkey.com/?reset=1" }]);
});

test("leaving for an email link remembers the friend link too", async (t) => {
  const { auth, window } = await signInPage(t, `https://moviemarkey.com/?friend=${FRIEND}`);
  auth.remember();
  assert.equal(window.sessionStorage.getItem("mm.friendLink"), FRIEND);
});

test("signing out signs out of Supabase, then starts the page over", async (t) => {
  const { auth, calls } = await signInPage(t);
  await auth.signOut();
  assert.deepEqual(calls, [["signOut"]]);
});

test("linking a TV sends the code to the tv function and shows the server's own words when it says no", async (t) => {
  const { auth, answers, calls } = await signInPage(t);
  answers.invoke = { data: { linked: 1 }, error: null };
  assert.deepEqual(await auth.tv("claim", { code: "ABC123" }), { linked: 1 });
  assert.deepEqual(calls, [["invoke", "tv", { action: "claim", code: "ABC123" }]]);
  answers.invoke = { data: null, error: httpError({ error: "That code didn't work. Check the TV and try again." }) };
  await assert.rejects(auth.tv("claim", { code: "NOPE" }), /That code didn't work/);
  answers.invoke = { data: null, error: Object.assign(new Error("network"), { context: { json: async () => { throw new SyntaxError("not JSON"); } } }) };
  await assert.rejects(auth.tv("devices"), /Couldn't reach MovieMarkey\. Try again in a minute\./);
});

test("deleting your account asks the server, then signs out", async (t) => {
  const { auth, calls } = await signInPage(t);
  await auth.deleteAccount();
  assert.deepEqual(calls, [["invoke", "movies", { deleteAccount: true }], ["signOut"]]);
});

test("the server only deletes right after a real sign-in: otherwise 'sign in again', and other errors pass through", async (t) => {
  const { auth, answers, calls } = await signInPage(t);
  answers.invoke = { data: null, error: httpError({ again: true }) };
  await assert.rejects(auth.deleteAccount(), (e) => e.code === "sign_in_again");
  const down = httpError({ error: "boom" });
  answers.invoke = { data: null, error: down };
  await assert.rejects(auth.deleteAccount(), (e) => e === down);
  answers.invoke = { data: null, error: Object.assign(new Error("x"), { context: {} }) };
  await assert.rejects(auth.deleteAccount(), /x/);
  assert.ok(!calls.some(([what]) => what === "signOut"), "still signed in when nothing was deleted");
});

test("'sign in again to delete' is remembered in this tab for 15 minutes, and read once", async (t) => {
  const { auth, window } = await signInPage(t);
  assert.equal(auth.takeDeleteAgain(), false, "nothing asked");
  auth.deleteAgain();
  assert.equal(auth.takeDeleteAgain(), true);
  assert.equal(auth.takeDeleteAgain(), false, "read once");
  window.sessionStorage.setItem("moviemarkey:delete-again", String(Date.now() - 16 * 60_000));
  assert.equal(auth.takeDeleteAgain(), false, "an old, abandoned try doesn't count");
});

test("opening the page: tests hand in their own database, and a phone offline opens its saved copy", async (t) => {
  const { window } = await signInPage(t);
  const { chooseAdapter } = await import("../../src/store/connect.js");
  const pretend = { kind: "shared" };
  window.mmTestDb = () => pretend;
  assert.equal(await chooseAdapter(), pretend);
  delete window.mmTestDb;
  window.localStorage.setItem("moviemarkey:offline", JSON.stringify({ v: 1, meId: "me", me: { name: "Titus" }, reviews: {} }));
  Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
  const offline = await chooseAdapter();
  assert.equal(offline.kind, "offline");
});

test("opening the page signed out shows sign-in, and a reset link is tidied out of the address", async (t) => {
  const { window } = await signInPage(t, "https://moviemarkey.com/?code=abc&reset=1#home");
  const { chooseAdapter } = await import("../../src/store/connect.js");
  await assert.rejects(chooseAdapter(), (e) => e.code === "not_signed_in");
  assert.equal(window.location.href, "https://moviemarkey.com/#home", "no ?code or ?reset left behind");
  assert.equal(window.sessionStorage.getItem("moviemarkey:reset"), "1", "kept for after the 2FA step");
});

test("signed in: 2FA still to type stops it, then a reset asks for the new password, then your movies open", async (t) => {
  const { window, answers } = await signInPage(t, `https://moviemarkey.com/?friend=${FRIEND}`);
  const { chooseAdapter } = await import("../../src/store/connect.js");
  answers.session = { user: { id: "me" } };
  answers.level = { currentLevel: "aal1", nextLevel: "aal2" };
  await assert.rejects(chooseAdapter(), (e) => e.code === "needs_code");
  answers.level = { currentLevel: "aal2", nextLevel: "aal2" };
  window.sessionStorage.setItem("moviemarkey:reset", "1");
  await assert.rejects(chooseAdapter(), (e) => e.code === "new_password");
  assert.equal(window.sessionStorage.getItem("moviemarkey:reset"), null, "asked once");
  const adapter = await chooseAdapter();
  assert.equal(adapter.kind, "shared");
  assert.equal(typeof adapter.keepCopy, "function", "it keeps a copy for offline");
  const { invitedBy } = await import("../../src/shared/friend-link.js");
  assert.equal(invitedBy(), FRIEND, "the friend link is read, so Friends can say who invited you");
});
