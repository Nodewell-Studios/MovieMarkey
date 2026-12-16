// The small math behind the Friends and Taste polish: a taste match in words, movies
// you've both watched, a friend's Marked list, the recap's biggest month and the rating
// you give most often.
import test from "node:test";
import assert from "node:assert/strict";
import { matchWord, bothWatched, onTheirList } from "../../src/logic/friends/friends.js";
import { yearRecap } from "../../src/logic/recap.js";
import { mostGiven } from "../../src/ui/views/profile.js";

test("taste match in words: 90 and up is the top one, and no score means no words", () => {
  assert.equal(matchWord(100), "Movie soulmates");
  assert.equal(matchWord(90), "Movie soulmates");
  assert.equal(matchWord(89), "Close taste");
  assert.equal(matchWord(60), "Plenty in common");
  assert.equal(matchWord(40), "Some overlap");
  assert.equal(matchWord(0), "Opposites attract");
  assert.equal(matchWord(null), "");
});

test("both watched counts Watched on both sides only", () => {
  const mine = { a: { s: "watched", r: 4 }, b: { s: "watched" }, c: { s: "want" } };
  const theirs = { a: { s: "watched" }, b: { s: "want" }, c: { s: "watched" } };
  assert.equal(bothWatched(mine, theirs), 1);
  assert.equal(bothWatched(undefined, theirs), 0);
});

test("their list: only what they Marked that you have no entry for, newest first, never hidden ones", () => {
  const mine = { seen: { s: "watched", r: 3 }, mineToo: { s: "want" } };
  const theirs = {
    seen: { s: "want", at: 9 }, mineToo: { s: "want", at: 8 }, old: { s: "want", at: 1 }, fresh: { s: "want", at: 5 },
    nope: { s: "want", at: 7 }, watched: { s: "watched", r: 5, at: 9 },
  };
  assert.deepEqual(onTheirList(mine, theirs, { hidden: { nope: 1 } }), ["fresh", "old"]);
  assert.deepEqual(onTheirList(mine, theirs, { limit: 1 }), ["nope"]);
});

test("recap: the biggest month, and a tie goes to the later month", () => {
  const movie = (id) => [id, { id, title: id, year: 2000, genres: ["Drama"], runtime: 100 }];
  const moviesById = new Map(["a", "b", "c", "d", "e"].map(movie));
  const at = (month) => new Date(2026, month - 1, 10).getTime();
  const w = (month) => ({ s: "watched", r: 4, at: at(month) });
  const r = yearRecap({ entries: { a: w(3), b: w(3), c: w(7), d: w(7), e: w(1) }, moviesById, year: 2026 });
  assert.deepEqual(r.busiest, { month: 6, count: 2 }); // July (months count from 0)
  assert.equal(yearRecap({ entries: {}, moviesById, year: 2026 }).busiest, null);
});

test("most given rating: the tallest bar, a tie goes to the higher rating", () => {
  assert.deepEqual(mostGiven([0, 0, 0, 0, 0, 2, 0, 5, 0, 5]), { rating: 5, count: 5 });
  assert.deepEqual(mostGiven([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]), { rating: 0.5, count: 1 });
  assert.equal(mostGiven(Array(10).fill(0)), null);
});
