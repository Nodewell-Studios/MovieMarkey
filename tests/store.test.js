// The store (src/store/store.js) with a fake adapter, so it runs without a database.
import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store/store.js";
import { fakeClock } from "./wait.js";


// A pretend database. Tests push rows in and read what got saved.
function fakeAdapter({ me = null, people = [], kind = "shared", canWrite = true, failSaves = 0 } = {}) {
  const saved = [];
  let peopleCb = null;
  let fails = failSaves;
  return {
    saved,
    push(rows, confirmed = true) { peopleCb(rows, { confirmed }); },
    kind,
    async connect() { return { meId: "u_me", canWrite }; },
    watchPeople(cb) { peopleCb = cb; },
    watchReviews() {},
    watchSentTo() {},
    watchMovies(cb) { cb([{ id: "__proto__", data: { title: "x" } }, { id: "my-film-2020", data: { title: "My Film", year: 2020, genres: ["Drama"] } }]); },
    async saveMe(id, doc) {
      if (fails > 0) { fails -= 1; throw { code: "network" }; }
      saved.push({ id, doc });
    },
    async saveReview() {},
    async sendRec() {},
    async saveMovie() {},
    async getDetails() { return null; },
    async saveDetails() {},
    async names() { return {}; },
    async deleteAllMine(id) { saved.push({ id, deleted: true }); },
    me, people,
  };
}

async function started(opts) {
  const a = fakeAdapter(opts);
  const store = createStore(async () => a);
  await store.start();
  return { a, store };
}

test("changes are refused while loading, so the saved copy can't overwrite them", async () => {
  const { store } = await started();
  assert.equal(store.state.mode, "loading");
  assert.equal(store.setStatus("heat-1995", "watched"), false);
});

test("after loading, your saved record is used and a burst of taps becomes one save", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "up-2009": { s: "want", r: null, at: 1 } } } }]);
  assert.equal(store.state.mode, "shared");
  assert.equal(store.state.me.entries["up-2009"].s, "want");
  store.setStatus("heat-1995", "watched");
  store.setRating("heat-1995", 4.5);
  store.setRating("heat-1995", 5);
  await clock.advance(700);
  assert.equal(a.saved.length, 1);
  assert.equal(a.saved[0].doc.entries["heat-1995"].r, 5);
  assert.equal(a.saved[0].doc.entries["up-2009"].s, "want");
});

test("a new person joins once so friends can see them", async (t) => {
  const clock = fakeClock(t);
  const { a } = await started();
  a.push([]);
  await clock.advance(700);
  assert.equal(a.saved.length, 1);
  assert.ok(a.saved[0].doc.joinedAt > 0);
});

test("bad ratings, statuses and ids are refused", async () => {
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1 } }]);
  assert.equal(store.setRating("heat-1995", 7), false);
  assert.equal(store.setRating("heat-1995", 2.2), false);
  assert.equal(store.setStatus("heat-1995", "deleted"), false);
  assert.equal(store.setStatus("__proto__", "want"), false);
  assert.equal(store.setRating("heat-1995", null), true);
});

test("friends' junk records and unsafe movie ids are cleaned on the way in", async () => {
  const { a, store } = await started();
  a.push([
    { id: "u_me", data: { joinedAt: 1 } },
    { id: "u_friend", data: { joinedAt: 2, entries: { "heat-1995": { s: "watched", r: 1e9 } }, tasteSummary: { x: 1 } } },
    { id: "__proto__", data: { joinedAt: 3 } },
  ]);
  const f = store.state.people.get("u_friend").doc;
  assert.equal(f.entries["heat-1995"].r, null);
  assert.equal(f.tasteSummary, "");
  assert.equal(store.state.people.has("__proto__"), false);
  assert.ok(store.state.added.has("my-film-2020"));
  assert.equal(store.state.added.has("__proto__"), false);
});

test("read-only viewers can't change anything", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started({ canWrite: false });
  a.push([]);
  assert.equal(store.setStatus("heat-1995", "want"), false);
  await clock.advance(700);
  assert.equal(a.saved.length, 0);
});

test("a failed save shows a note and retries with the next change", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started({ failSaves: 1 });
  a.push([{ id: "u_me", data: { joinedAt: 1 } }]);
  store.setStatus("heat-1995", "want");
  await clock.advance(700);
  assert.equal(a.saved.length, 0);
  assert.match(store.state.note, /didn't save/);
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  assert.equal(a.saved.length, 1);
  assert.equal(a.saved[0].doc.entries["heat-1995"].s, "want"); // the first change wasn't lost
  assert.equal(store.state.note, "");
});

test("export holds only your own data", async () => {
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1 } }, { id: "u_friend", data: { joinedAt: 2, tasteSummary: "theirs" } }]);
  const out = JSON.stringify(await store.exportMine());
  assert.ok(!out.includes("theirs"));
});

test("export adds what the adapter holds about you, and still works if that fails", async () => {
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1 } }]);
  a.exportExtras = async (id) => ({ account: { id, email: "me@example.com" } });
  const out = await store.exportMine();
  assert.equal(out.account.email, "me@example.com");
  assert.equal(out.me.joinedAt, 1);
  a.exportExtras = async () => { throw new Error("offline"); };
  const partial = await store.exportMine();
  assert.equal(partial.me.joinedAt, 1);
  assert.equal(partial.couldNotRead.length, 1);
});

test("delete my data erases everything of mine and stops pending saves", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "up-2009": { s: "want", r: null, at: 1 } } } }]);
  store.setStatus("heat-1995", "watched");
  assert.equal(await store.deleteMine(), true);
  await clock.advance(700);
  assert.deepEqual(a.saved, [{ id: "u_me", deleted: true }]); // the pending save never ran
  assert.deepEqual(Object.keys(store.state.me.entries), []);
});

test("watching or rating a marked movie remembers it came from your list", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": { s: "want", r: null, at: 1 }, "up-2009": { s: "want", r: null, at: 1 } } } }]);
  store.setStatus("heat-1995", "watched");
  store.setRating("up-2009", 4);
  store.setStatus("alien-1979", "watched");
  assert.equal(store.state.me.entries["heat-1995"].l, true);
  assert.equal(store.state.me.entries["up-2009"].l, true);
  assert.equal(store.state.me.entries["alien-1979"].l, undefined, "never marked: not from the list");
  store.setRating("heat-1995", 5);
  assert.equal(store.state.me.entries["heat-1995"].l, true, "rating it later keeps the flag");
  await clock.advance(700);
  assert.equal(a.saved.at(-1).doc.entries["heat-1995"].l, true);
});

// ---- NOD-472: the logic audit ---------------------------------------------------------
test("someone who vanishes from the people list is emptied out, not left as a ghost request", async () => {
  const { relationships } = await import("../src/logic/friends.js");
  const { a, store } = await started();
  const sam = { joinedAt: 1, friends: ["u_me"], entries: { "heat-1995": { s: "watched", r: 5, at: 1 } } };
  a.push([{ id: "u_me", data: { joinedAt: 1, friends: ["u_sam"] } }, { id: "u_sam", data: sam }]);
  assert.deepEqual(relationships("u_me", store.state.me, store.state.people).friends, ["u_sam"]);
  // Sam removed you (or blocked you, or deleted their account): the next read has no Sam.
  a.push([{ id: "u_me", data: { joinedAt: 1, friends: [] } }]);
  const rel = relationships("u_me", store.state.me, store.state.people);
  assert.deepEqual([rel.friends, rel.incoming, rel.outgoing, rel.others], [[], [], [], []]);
  assert.deepEqual(Object.keys(store.state.people.get("u_sam").doc.entries), [], "their movies are gone from the page too");
  // Sam comes back: shown again.
  a.push([{ id: "u_me", data: { joinedAt: 1, friends: ["u_sam"] } }, { id: "u_sam", data: sam }]);
  assert.deepEqual(relationships("u_me", store.state.me, store.state.people).friends, ["u_sam"]);
});

test("an unconfirmed (cached, maybe partial) read never empties anyone out", async () => {
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1, friends: ["u_sam"] } }, { id: "u_sam", data: { joinedAt: 1, friends: ["u_me"] } }]);
  a.push([{ id: "u_me", data: { joinedAt: 1, friends: ["u_sam"] } }], false);
  assert.equal(store.state.people.get("u_sam").doc.joinedAt, 1);
});

test("your own reviews are read even when the page is full of other people", async () => {
  const a = fakeAdapter();
  const asked = [];
  a.watchReviews = (id) => asked.push(id);
  const store = createStore(async () => a);
  await store.start();
  const crowd = Array.from({ length: 40 }, (_, i) => ({ id: `u_p${i}`, data: { joinedAt: 1 } }));
  a.push([...crowd, { id: "u_me", data: { joinedAt: 1 } }]);
  assert.equal(asked[0], "u_me");
  assert.equal(asked.length, 30, "still at most 30 people watched");
});

test("marking a movie that's already Marked (or Watched) keeps its date, stars and all", async (t) => {
  const clock = fakeClock(t);
  const { a, store } = await started();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "up-2009": { s: "want", r: null, at: 5 }, "heat-1995": { s: "watched", r: 4, at: 7 } } } }]);
  const before = store.state.me;
  assert.equal(store.setStatus("up-2009", "want"), true);
  assert.equal(store.setStatus("heat-1995", "watched"), true);
  assert.equal(store.state.me, before, "nothing changed, so nothing is saved");
  await clock.advance(700);
  assert.equal(a.saved.length, 0);
  // A real change still works.
  store.setStatus("up-2009", "watched");
  assert.equal(store.state.me.entries["up-2009"].s, "watched");
  assert.ok(store.state.me.entries["up-2009"].at > 5);
});

test("taking a movie off Watched deletes its review too, as the confirm box promises", async (t) => {
  const clock = fakeClock(t);
  const a = fakeAdapter();
  const reviewSaves = [];
  let reviewsCb = null;
  a.watchReviews = (id, cb) => { if (id === "u_me") reviewsCb = cb; };
  a.saveReview = async (id, movieId, review) => { reviewSaves.push({ movieId, review }); };
  const store = createStore(async () => a);
  await store.start();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": { s: "watched", r: 5, at: 1 }, "up-2009": { s: "watched", r: 4, at: 2 }, "jaws-1975": { s: "want", r: null, at: 3 } } } }]);
  reviewsCb([{ id: "heat-1995", data: { text: "Loved it", at: 2 } }, { id: "up-2009", data: { text: "Cried", at: 3 } }]);
  assert.equal(store.setStatus("heat-1995", null), true);
  assert.equal(store.state.myReviews["heat-1995"], undefined, "gone from the page at once");
  await clock.advance(20);
  assert.deepEqual(reviewSaves, [{ movieId: "heat-1995", review: null }], "and deleted from the database");
  // Watched -> Marked loses it as well; unmarking a Marked movie has no review to delete.
  store.setStatus("up-2009", "want");
  store.setStatus("jaws-1975", null);
  await clock.advance(20);
  assert.deepEqual(reviewSaves.map((r) => r.movieId), ["heat-1995", "up-2009"]);
});
