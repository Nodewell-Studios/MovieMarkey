// Your account's extras in the store (src/store/account.js): the public profile link, your name
// and picture, phone pop-ups on this device, feedback and Contact us. Each one hands the work to
// the database adapter, answers { ok, code } (or a plain value), and never throws at the page.
import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../../src/store/store.js";

// A pretend database. `has` picks which extras it offers; `fail` makes those throw that error.
function fakeAdapter({ has = ALL, fail = null, canWrite = true } = {}) {
  const calls = [];
  const a = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite }; },
    watchPeople(cb) { a.people = cb; },
    watchReviews() {},
    watchSentTo() {},
    watchMovies() {},
    async saveMe() {},
    async saveReview() {},
    async names() { return {}; },
    calls,
  };
  const extra = {
    async readPublic(id) { calls.push(["readPublic", id]); return { handle: "sam" }; },
    async savePublic(id, row) { calls.push(["savePublic", id, row]); },
    async deletePublic(id) { calls.push(["deletePublic", id]); },
    async saveProfile(id, p) { calls.push(["saveProfile", id, p]); },
    async signInPhoto() { calls.push(["signInPhoto"]); return "https://lh3.googleusercontent.com/a/me"; },
    async pushKey() { calls.push(["pushKey"]); return "KEY"; },
    async savePushDevice(id, sub) { calls.push(["savePushDevice", id, sub]); },
    async forgetPushDevice(id, endpoint) { calls.push(["forgetPushDevice", id, endpoint]); },
    async sendFeedback(id, fb) { calls.push(["sendFeedback", id, fb]); },
    async sendContact(id, c) { calls.push(["sendContact", id, c]); },
  };
  for (const name of has) {
    a[name] = fail && name !== "pushKey"
      ? async () => { calls.push([name, "threw"]); throw fail; }
      : extra[name];
  }
  return a;
}
const ALL = ["readPublic", "savePublic", "deletePublic", "saveProfile", "signInPhoto", "pushKey", "savePushDevice", "forgetPushDevice", "sendFeedback", "sendContact"];

async function signedIn(options) {
  const a = fakeAdapter(options);
  const store = createStore(async () => a);
  await store.start();
  a.people([{ id: "u_me", data: { joinedAt: 1, friends: [] } }], { confirmed: true });
  return { store, calls: a.calls };
}

test("account: each extra goes to the database for you, and says it worked", async () => {
  const { store, calls } = await signedIn();
  const row = { handle: "sam", name: "Sam" };
  assert.deepEqual(await store.readPublic(), { handle: "sam" });
  assert.deepEqual(await store.savePublic(row), { ok: true });
  assert.deepEqual(await store.removePublic(), { ok: true });
  assert.deepEqual(await store.saveProfile({ name: "  Sam  Lee ", avatarUrl: "" }), { ok: true, profile: { name: "Sam Lee", avatarUrl: "" } });
  assert.equal(await store.signInPhoto(), "https://lh3.googleusercontent.com/a/me");
  assert.equal(await store.pushKey(), "KEY");
  assert.equal(await store.savePushDevice({ endpoint: "https://push.example/1" }), true);
  await store.forgetPushDevice("https://push.example/1");
  assert.deepEqual(await store.sendFeedback({ stars: 5, text: "  Love it \r\n" }), { ok: true });
  assert.deepEqual(await store.sendContact({ kind: "bug", text: "The bell rings twice" }), { ok: true });
  assert.deepEqual(calls, [
    ["readPublic", "u_me"],
    ["savePublic", "u_me", row],
    ["deletePublic", "u_me"],
    ["saveProfile", "u_me", { name: "Sam Lee", avatarUrl: "" }],
    ["signInPhoto"],
    ["pushKey"],
    ["savePushDevice", "u_me", { endpoint: "https://push.example/1" }],
    ["forgetPushDevice", "u_me", "https://push.example/1"],
    ["sendFeedback", "u_me", { stars: 5, text: "Love it" }],
    ["sendContact", "u_me", { kind: "bug", text: "The bell rings twice" }],
  ]);
});

test("account: what can't be sent never reaches the database", async () => {
  const { store, calls } = await signedIn();
  assert.deepEqual(await store.saveProfile({ name: "   " }), { ok: false, code: "invalid" });
  assert.deepEqual(await store.sendFeedback({ stars: 0, text: "hi" }), { ok: false, code: "invalid" });
  assert.deepEqual(await store.sendFeedback({ stars: 6 }), { ok: false, code: "invalid" });
  assert.deepEqual(await store.sendContact({ kind: "rant", text: "Long enough to send" }), { ok: false, code: "invalid" });
  assert.deepEqual(await store.sendContact({ kind: "bug", text: "hey" }), { ok: false, code: "invalid" });
  assert.deepEqual(calls, []);
});

test("account: a database error comes back as a code, never as a crash", async () => {
  const { store } = await signedIn({ fail: { code: "taken" } });
  assert.deepEqual(await store.savePublic({ handle: "sam" }), { ok: false, code: "taken" });
  assert.deepEqual(await store.removePublic(), { ok: false, code: "taken" });
  assert.deepEqual(await store.saveProfile({ name: "Sam" }), { ok: false, code: "taken" });
  assert.equal(await store.signInPhoto(), "", "no photo: the drawn initial shows instead");
  assert.equal(await store.savePushDevice({ endpoint: "https://push.example/1" }), false);
  assert.equal(await store.forgetPushDevice("https://push.example/1"), undefined, "a device that's gone already is fine");
  assert.deepEqual(await store.sendFeedback({ stars: 3 }), { ok: false, code: "unavailable" }, "only the daily limit has its own words");
  assert.deepEqual(await store.sendContact({ kind: "question", text: "Is it free?" }), { ok: false, code: "unavailable" });

  const limited = (await signedIn({ fail: { code: "limit" } })).store;
  assert.deepEqual(await limited.sendFeedback({ stars: 3 }), { ok: false, code: "limit" });
  assert.deepEqual(await limited.sendContact({ kind: "other", text: "Hello there" }), { ok: false, code: "limit" });

  const plain = (await signedIn({ fail: new Error("offline") })).store;
  assert.deepEqual(await plain.savePublic({ handle: "sam" }), { ok: false, code: "unavailable" }, "an error with no code");
  assert.deepEqual(await plain.removePublic(), { ok: false, code: "unavailable" });
  assert.deepEqual(await plain.saveProfile({ name: "Sam" }), { ok: false, code: "unavailable" });
});

test("account: a connection that can only read changes nothing, but still reads", async () => {
  const { store, calls } = await signedIn({ canWrite: false });
  assert.deepEqual(await store.readPublic(), { handle: "sam" });
  assert.equal(await store.pushKey(), "KEY");
  assert.deepEqual(await store.savePublic({ handle: "sam" }), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.removePublic(), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.saveProfile({ name: "Sam" }), { ok: false, code: "unavailable" });
  assert.equal(await store.savePushDevice({ endpoint: "x" }), false);
  assert.deepEqual(await store.sendFeedback({ stars: 4 }), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.sendContact({ kind: "bug", text: "Something broke" }), { ok: false, code: "unavailable" });
  assert.deepEqual(calls, [["readPublic", "u_me"], ["pushKey"]]);
});

test("account: a database without the extra (or before sign-in) answers unavailable", async () => {
  const { store, calls } = await signedIn({ has: [] });
  assert.equal(await store.readPublic(), null);
  assert.deepEqual(await store.savePublic({ handle: "sam" }), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.removePublic(), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.saveProfile({ name: "Sam" }), { ok: false, code: "unavailable" });
  assert.equal(await store.signInPhoto(), "");
  assert.equal(await store.pushKey(), null);
  assert.equal(await store.savePushDevice({ endpoint: "x" }), false);
  assert.equal(await store.forgetPushDevice("x"), undefined);
  assert.deepEqual(await store.sendFeedback({ stars: 4 }), { ok: false, code: "unavailable" });
  assert.deepEqual(await store.sendContact({ kind: "bug", text: "Something broke" }), { ok: false, code: "unavailable" });
  assert.deepEqual(calls, []);

  const early = createStore(async () => fakeAdapter());
  assert.equal(await early.readPublic(), null, "not started: nobody to read");
  assert.equal(await early.pushKey(), null);
  assert.equal(await early.forgetPushDevice("x"), undefined);
});
