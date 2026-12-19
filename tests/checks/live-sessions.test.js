// scripts/live-sessions.mjs, the live check's sign-in step (NOD-553), against a made-up Supabase:
// it makes each test account, trades a one-time link for a sign-in, and hides the sign-ins.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCOUNTS, signIn, signInBoth } from "../../scripts/live-sessions.mjs";
import { SUPABASE_PUBLISHABLE_KEY } from "../../src/shared/config.js";

const SECRET = "sb_secret_made_up";
// A made-up Supabase Auth: `made` is what making the account answers.
function fakeAuth(made = { status: 200, json: {} }) {
  const calls = [];
  const fetchFn = async (url, opts) => {
    const path = url.split("/auth/v1/")[1];
    calls.push({ path, key: opts.headers.apikey, redirect: opts.redirect, body: JSON.parse(opts.body) });
    const answer = path === "admin/users" ? made
      : path === "admin/generate_link" ? { status: 200, json: { hashed_token: `hash-${calls.length}` } }
        : { status: 200, json: { access_token: "acc-token", refresh_token: "ref-token", user: { id: "user-id" } } };
    return { ok: answer.status < 300, status: answer.status, json: async () => answer.json };
  };
  return { calls, fetchFn };
}

test("signs in: makes the account, makes a link, trades it with the PUBLIC key", async () => {
  const { calls, fetchFn } = fakeAuth();
  const s = await signIn(ACCOUNTS[0], SECRET, fetchFn);
  assert.deepEqual(s, { id: "user-id", access_token: "acc-token", refresh_token: "ref-token" });
  assert.deepEqual(calls.map((c) => c.path), ["admin/users", "admin/generate_link", "verify"]);
  assert.equal(calls[0].body.email_confirm, true, "made already confirmed, so no mail is sent");
  assert.deepEqual(calls.map((c) => c.key), [SECRET, SECRET, SUPABASE_PUBLISHABLE_KEY], "the secret key only for the two admin asks");
  assert.equal(calls[2].body.token_hash, "hash-2");
  assert.ok(calls.every((c) => c.redirect === "error"), "never follows a redirect elsewhere");
});

test("an account that's already there is fine; any other refusal stops it without showing the key", async () => {
  const there = fakeAuth({ status: 422, json: { error_code: "email_exists" } });
  assert.equal((await signIn(ACCOUNTS[1], SECRET, there.fetchFn)).id, "user-id");
  const down = fakeAuth({ status: 500, json: {} });
  await assert.rejects(signIn(ACCOUNTS[1], SECRET, down.fetchFn), (e) => /500 when making Live test B/.test(e.message) && !e.message.includes(SECRET));
});

test("both accounts are signed in, and every sign-in is masked in the log", async () => {
  const said = [];
  const out = await signInBoth(SECRET, fakeAuth().fetchFn, (line) => said.push(line));
  assert.deepEqual(Object.keys(out), ["a", "b"]);
  assert.deepEqual(said, ["::add-mask::acc-token", "::add-mask::ref-token", "::add-mask::acc-token", "::add-mask::ref-token"]);
});

test("the test accounts can't be reached: no real mailbox, and the file imports nothing from npm", () => {
  assert.deepEqual(ACCOUNTS.map((a) => a.email), ["live-test-a@moviemarkey.com", "live-test-b@moviemarkey.com"]);
  const code = readFileSync(new URL("../../scripts/live-sessions.mjs", import.meta.url), "utf8");
  const imports = [...code.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
  assert.deepEqual(imports.filter((p) => !p.startsWith("node:") && !p.startsWith("../src/shared/")), [], "only Node's own modules");
});
