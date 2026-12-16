// STANDARDS 7.5: no silent limits. When a cap is hit, the person is told in plain words.
//
// If you do this: let the store accept movie 5,001 (it used to)
// Then this happens: it shows on this device, then vanishes on the next visit, because
// validateEntries() cuts a Library at 5,000 when it's read back. Nobody is told why.
import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../../src/store/store.js";
import { MAX_ENTRIES } from "../../src/logic/validate.js";
import { MAX_PEOPLE } from "../../src/logic/friends/friends.js";
import { refused } from "../../src/ui/refused.js";

function adapter(entries) {
  let cb = null;
  return {
    kind: "shared",
    push(rows) { cb(rows, { confirmed: true }); },
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(fn) { cb = fn; }, watchReviews() {}, watchSentTo() {}, watchMovies(fn) { fn([]); },
    async saveMe() {}, async saveReview() {}, async names() { return {}; },
    entries,
  };
}
const full = () => Object.fromEntries(Array.from({ length: MAX_ENTRIES }, (_, i) => [`film-${i}`, { s: "watched", r: null, at: 1 }]));

test("a full Library refuses a new movie, and the toast says why", async () => {
  const a = adapter(full());
  const store = createStore(async () => a);
  await store.start();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: a.entries } }]);
  assert.equal(Object.keys(store.state.me.entries).length, MAX_ENTRIES);
  assert.equal(store.setStatus("one-more-2020", "want"), false, "movie 5,001 is refused");
  assert.equal(store.setRating("one-more-2020", 4), false, "rating a new movie is refused too");
  assert.match(refused(store.state), /Library is full: it holds 5,000 movies\. Remove one to make room\./);
  assert.equal(store.setRating("film-3", 4), true, "movies already in it can still change");
  assert.equal(store.setStatus("film-3", null), true, "and can be removed");
  assert.equal(store.setStatus("one-more-2020", "want"), true, "which makes room again");
});

test("other refusals keep their own words", () => {
  assert.equal(refused({ mode: "loading", me: { entries: {} } }), "Still loading, try again in a second");
  assert.equal(refused({ mode: "shared", me: { entries: {} } }), "This page is read-only for you");
});

test("the Friends tab says when there are more friends than one page reads reviews for", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../../src/ui/views/friends.js", import.meta.url), "utf8");
  assert.match(src, /ctx\.friends\.length >= MAX_PEOPLE \?/);
  assert.match(src, /LIMITS\.friendsRead\.says/, "its words come from src/logic/limits.js");
  assert.equal(MAX_PEOPLE, 30, "store.js and the note read the same number");
});
