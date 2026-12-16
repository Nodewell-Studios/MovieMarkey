// Movie notes (NOD-420): replies under a movie a friend sent you.
// The database rules are tested in migrations-sql.test.js; this covers which threads show on Home,
// the checkpoint for replies, the store, and how the thread is drawn.
import test from "node:test";
import assert from "node:assert/strict";
import { noteThreads, recOwnId, NOTES_DAYS } from "../../src/logic/friends/notes.js";
import { validateReply } from "../../src/logic/validate.js";
import { createStore } from "../../src/store/store.js";

const DAY = 86400000;
const NOW = 100 * DAY;
const rec = (id, from, to, movieId = "up-2009") => ({ id: `${from}:${id}`, from, to, movieId, note: "", at: 1 });
const reply = (id, recId, from, at, text = "hi") => ({ id, recId, from, text, at });

test("threads: only sent movies that have a reply, newest activity first", () => {
  const recs = [rec("r1", "me", "sam"), rec("r2", "sam", "me"), rec("r3", "me", "sam")];
  const replies = new Map([
    ["r1", [reply("a", "r1", "sam", NOW - 2 * DAY)]],
    ["r2", [reply("b", "r2", "sam", NOW - 3 * DAY), reply("c", "r2", "me", NOW - DAY)]],
  ]);
  const out = noteThreads({ recs, replies, meId: "me", friendIds: new Set(["sam"]), now: NOW });
  assert.deepEqual(out.map((t) => recOwnId(t.rec.id)), ["r2", "r1"]);
  assert.equal(out[0].yourTurn, false, "I wrote last, so no New reply tag");
  assert.equal(out[1].yourTurn, true, "Sam wrote last");
});

test("threads: hidden for ex-friends, unknown movies, old threads and ones already in the inbox", () => {
  const replies = new Map(["r1", "r2", "r3", "r4"].map((id) => [id, [reply(id, id, "sam", NOW - DAY)]]));
  replies.set("r3", [reply("old", "r3", "sam", NOW - (NOTES_DAYS + 1) * DAY)]);
  const recs = [rec("r1", "gone", "me"), rec("r2", "sam", "me", "mystery-1900"), rec("r3", "sam", "me"), rec("r4", "sam", "me")];
  const out = noteThreads({
    recs, replies, meId: "me", friendIds: new Set(["sam"]), now: NOW,
    knows: (id) => id !== "mystery-1900", skip: new Set(["sam:r4"]),
  });
  assert.deepEqual(out, []);
});

test("replies are checked as they arrive: trimmed, capped at 280, empty ones dropped", () => {
  assert.equal(validateReply({ recId: "r1", from: "sam", text: "   ", at: 1 }, "x"), null);
  assert.equal(validateReply({ recId: "r1", text: "no sender", at: 1 }, "x"), null);
  assert.equal(validateReply(null, "x"), null);
  const r = validateReply({ recId: "r1", from: "sam", text: "y".repeat(400), at: 5 }, "x");
  assert.equal(r.text.length, 280);
  assert.equal(r.at, 5);
});

function fakeAdapter(extra = {}) {
  const a = {
    sent: [], deleted: [],
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(cb) { a.push = (rows) => cb(rows, { confirmed: true }); },
    watchReviews() {}, watchSentTo() {}, watchMovies() {},
    watchMySent(id, cb) { a.pushSent = cb; },
    watchReplies(cb) { a.pushReplies = cb; },
    async sendReply(id, r) { a.sent.push({ id, ...r }); },
    async deleteReply(id, replyId) { a.deleted.push(replyId); },
    async saveMe() {}, async names() { return {}; },
    ...extra,
  };
  return a;
}
async function started(a) {
  const store = createStore(async () => a);
  await store.start();
  a.push([{ id: "u_me", data: { joinedAt: 1 } }]);
  return store;
}

test("store: a reply goes to the sent movie's own id, trimmed and capped", async () => {
  const a = fakeAdapter();
  const store = await started(a);
  assert.equal(store.state.canReply, true);
  assert.equal(await store.sendReply("u_sam:rec-1", "  " + "z".repeat(300)), true);
  assert.equal(a.sent[0].recId, "rec-1");
  assert.equal(a.sent[0].text.length, 280);
  assert.equal(await store.sendReply("u_sam:rec-1", "   "), false, "an empty reply is not sent");
  assert.equal(a.sent.length, 1);
});

test("store: replies are grouped per sent movie, oldest first, and you can only delete your own", async () => {
  const a = fakeAdapter();
  const store = await started(a);
  a.pushReplies([
    { id: "b", data: { recId: "rec-1", from: "u_me", text: "second", at: 2 } },
    { id: "a", data: { recId: "rec-1", from: "u_sam", text: "first", at: 1 } },
    { id: "bad", data: { recId: "rec-1", from: "u_sam", text: "", at: 3 } },
  ]);
  assert.deepEqual(store.state.replies.get("rec-1").map((r) => r.text), ["first", "second"]);
  assert.equal(await store.deleteReply("a"), false, "Sam's reply is not mine to delete");
  assert.equal(await store.deleteReply("b"), true);
  assert.deepEqual(a.deleted, ["b"]);
  assert.deepEqual(store.state.replies.get("rec-1").map((r) => r.id), ["a"]);
});

test("store: where movie notes can't be read, nothing is sent", async () => {
  const a = fakeAdapter({ watchReplies: undefined, watchMySent: undefined, sendReply: undefined, deleteReply: undefined });
  const store = await started(a);
  assert.equal(store.state.canReply, false);
  assert.equal(await store.sendReply("u_sam:rec-1", "hello"), false);
});
