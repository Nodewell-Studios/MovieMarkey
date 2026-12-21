// The fast For You math (src/logic/for-you/recommend.js) must give exactly the picks of the plain
// version it replaced (tests/helpers/recommend-plain.js): same movies, same order, same
// stars to the last decimal, same reasons. NOD-516 made it fast; it must not change a pick.
import test from "node:test";
import assert from "node:assert/strict";
import { recommend, warmFacts, measureAsWhole, listStats, WEIGHTS } from "../../src/logic/for-you/recommend.js";
import { wholeMeasures, factsFor } from "../../src/logic/for-you/recommend-facts.js";
import { typicalFor } from "../../src/logic/for-you/quality.js";
import { recommendPlain } from "../helpers/recommend-plain.js";
import { tasteMatch } from "../../src/logic/taste.js";
import { CATALOG, QUICK_START_IDS } from "../../src/data/movies.js";

// A made-up person: `n` rated movies picked by stepping through the catalog, some Marked.
// The same numbers every run, so a failure can be repeated.
function person(seed, n, { want = 0 } = {}) {
  const entries = {};
  let x = seed * 7919 + 13;
  const next = (max) => { x = (x * 1103515245 + 12345) % 2147483648; return x % max; };
  for (let i = 0; i < n; i++) entries[CATALOG[next(Math.min(CATALOG.length, 1500))].id] = { s: "watched", r: (1 + next(9)) / 2, at: 1 + i };
  for (let i = 0; i < want; i++) { const id = CATALOG[next(3000)].id; if (!entries[id]) entries[id] = { s: "want", at: 1 }; }
  for (let i = 0; i < 3; i++) { const id = CATALOG[next(800)].id; if (!entries[id]) entries[id] = { s: "watched", r: null, at: 1 }; } // watched, no stars
  return entries;
}
const friend = (id, mine, seed, n) => { const entries = person(seed, n); return { id, entries, match: tasteMatch(mine, entries) }; };
const quick = Object.fromEntries(QUICK_START_IDS.slice(0, 3).map((id, i) => [id, { s: "watched", r: 5 - i * 0.5, at: 1 }]));

const mine = person(1, 40, { want: 12 });
const big = person(2, 400, { want: 60 });
// A friend who shares movies with you (so there's a real taste match) and one who doesn't.
const close = { id: "f-close", entries: { ...Object.fromEntries(Object.entries(mine).slice(0, 20)), ...person(9, 30) }, match: null };
close.match = tasteMatch(mine, close.entries);
const CASES = {
  "nobody (no ratings at all)": { myEntries: {} },
  "3 quick-start ratings and a taste starter": { myEntries: quick, starter: { love: ["Sci-Fi", "Animation"], skip: ["Musical"], era: "new" } },
  "a taste starter only": { myEntries: {}, starter: { love: ["Horror"], skip: [], era: "classic" } },
  "40 ratings": { myEntries: mine },
  "40 ratings, friends, a sent movie, Not interested, reviews": {
    myEntries: mine,
    friends: [close, friend("f2", mine, 3, 60), friend("f3", mine, 4, 5), { id: "f4", entries: person(5, 25) }],
    inbox: [{ movieId: CATALOG[40].id, from: "f2" }, { movieId: CATALOG[41].id, from: "f-close" }, { movieId: CATALOG[40].id, from: "f3" }],
    hidden: { [CATALOG[10].id]: 5, [CATALOG[300].id]: 6, "not-a-movie": 1 },
    reviews: { [Object.keys(mine)[0]]: { text: "Loved it" }, [Object.keys(mine)[1]]: { text: "  " } },
    starter: { love: ["Thriller"], skip: ["Romance"], era: "any" },
  },
  "400 ratings with friends": { myEntries: big, friends: [friend("f1", big, 6, 300), friend("f2", big, 7, 80)] },
};

for (const [name, input] of Object.entries(CASES)) {
  for (const from of ["unwatched", "want"]) {
    test(`same picks as the plain math: ${name} (${from})`, () => {
      const args = { ...input, movies: CATALOG, from, limit: 1e6 };
      const fast = recommend(args);
      const plain = recommendPlain(args);
      assert.equal(fast.length, plain.length);
      assert.deepEqual(fast.map((r) => r.movie.id), plain.map((r) => r.movie.id), "same movies in the same order");
      for (let i = 0; i < plain.length; i++) {
        assert.ok(Object.is(fast[i].rank, plain[i].rank) && Object.is(fast[i].score, plain[i].score), `${plain[i].movie.id}: the guess differs`);
        assert.deepEqual(fast[i].reasons, plain[i].reasons, `${plain[i].movie.id}: the reasons differ`);
        assert.deepEqual(Object.keys(fast[i]), ["movie", "score", "rank", "reasons"]);
      }
    });
  }
}

test("same picks with a pool, a short limit, and a list people added movies to", () => {
  const added = [...CATALOG.slice(0, 2000), { id: "home-video-2024", title: "Home Video", year: 2024, genres: ["Drama"], director: "Unknown", cast: [], runtime: 80 },
    { id: "no-year", title: "No Year", year: null, genres: [], director: "", rating: "NR" }];
  const pool = new Set(CATALOG.slice(100, 400).map((m) => m.id));
  for (const args of [
    { myEntries: mine, movies: CATALOG, pool, limit: Infinity },
    { myEntries: mine, movies: CATALOG, limit: 12 },
    { myEntries: mine, movies: CATALOG },
    { myEntries: mine, movies: CATALOG, limit: 0 },
    { myEntries: big, movies: added, limit: 1e6, hidden: { "home-video-2024": 1 } },
  ]) assert.deepEqual(recommend(args), recommendPlain(args));
});

// Lists that break the shortcuts the fast math takes (genres as bits, one place per id).
test("same picks for odd movie lists: a genre twice, 9 genres, 40 different genres, an id twice", () => {
  const odd = (id, genres, more = {}) => ({ id, title: id, year: 1990 + (id.length % 30), genres, director: `Dir ${id.length % 4}`, cast: [`Actor ${id.length % 5}`, "Shared Star"], runtime: 100,
    rating: "PG", ...more });
  const many = Array.from({ length: 40 }, (_, i) => `Genre ${i}`);
  const list = [
    odd("twice-a", ["Drama", "Drama"]), odd("once-a", ["Drama"]), odd("mixed-order", ["Comedy", "Drama"]), odd("order-mixed", ["Drama", "Comedy"]),
    odd("nine", many.slice(0, 9)), odd("nine-too", many.slice(0, 9).reverse()),
    ...many.map((g, i) => odd(`g-${i}`, [g, many[(i + 7) % 40]], { tmdbScore: 5 + (i % 5), tmdbVotes: 100 * i })),
    odd("same-id", ["Drama"]), odd("same-id", ["Comedy", "Horror"]), odd("cartoon", ["Animation", "Comedy"]), odd("no-cast", ["Horror"], { cast: undefined, rating: undefined }),
  ];
  const entries = { "twice-a": { s: "watched", r: 5 }, "mixed-order": { s: "watched", r: 4.5 }, "g-3": { s: "watched", r: 1 }, "g-33": { s: "watched", r: 4 }, "g-35": { s: "watched", r: 5 },
    nine: { s: "watched", r: 4 }, "same-id": { s: "want" }, "g-9": { s: "want" } };
  const friends = [{ id: "f", entries: { "same-id": { s: "watched", r: 5 }, "g-12": { s: "watched", r: 4.5 }, "twice-a": { s: "watched", r: 4 }, "mixed-order": { s: "watched", r: 5 },
    "g-3": { s: "watched", r: 1 } }, match: { score: 90, shared: 3 } }];
  for (const from of ["unwatched", "want"]) {
    const args = { myEntries: entries, movies: list, friends, from, limit: 1e6, hidden: { "g-20": 1, "same-id": 1 }, inbox: [{ movieId: "g-21", from: "f" }, { movieId: "g-22", from: "" }],
      starter: { love: ["Genre 5"], skip: ["Genre 6"], era: "new" } };
    assert.deepEqual(recommend(args), recommendPlain(args));
  }
  const pool = new Set(["twice-a", "same-id", "g-3", "cartoon"]);
  assert.deepEqual(recommend({ myEntries: entries, movies: list, pool, limit: 1e6 }), recommendPlain({ myEntries: entries, movies: list, pool, limit: 1e6 }));
});

test("getting a list ready in slices (warmFacts) changes no pick, and a half-ready list still works", () => {
  const list = CATALOG.slice(0, 3000);
  const args = { myEntries: mine, movies: list, limit: 1e6 };
  assert.equal(warmFacts(list, 1000), false, "the first call only sets up");
  assert.equal(warmFacts(list, 1000), false);
  assert.deepEqual(recommend(args), recommendPlain(args), "recommend() finishes a half-ready list itself");
  assert.equal(warmFacts(list, 1000), true);
  const other = CATALOG.slice(0, 2500);
  let steps = 0;
  while (!warmFacts(other, 1000)) steps += 1;
  assert.equal(steps, 3, "set up, then 1,000 + 1,000 + 500");
  assert.deepEqual(recommend({ ...args, movies: other }), recommendPlain({ ...args, movies: other }));
  assert.equal(warmFacts([]), true);
});

// NOD-527: the website draws Home from the first ~2,000 movies while the rest download
// (data/movies-file.js). That first part is measured as the whole list (measureAsWhole), so
// each of its movies gets the guess it gets once every movie is here. The only allowed
// difference: the few hidden gems that get a lift (recommend-tilts.js liftGems) can be other
// gems while the rest aren't here.
const FIRST = 2000;
const WHOLE = JSON.parse(JSON.stringify(wholeMeasures(CATALOG))); // as it travels in the file

test("the first part of the movies, measured as the whole list, gets the whole list's guesses", () => {
  const famous = person(3, 30, { want: 0 }); // every movie in the first 1,500
  const added = [{ id: "added-movie-2024", title: "Added Movie", year: 2024, genres: ["Drama"], director: "Someone", cast: [], rating: "R" }];
  for (const extra of [[], added]) {
    const part = [...CATALOG.slice(0, FIRST), ...extra];
    measureAsWhole(part, WHOLE, FIRST);
    const all = [...CATALOG, ...extra];
    const args = { myEntries: famous, limit: 1e6 };
    const whole = recommend({ ...args, movies: all });
    assert.deepEqual(whole, recommendPlain({ ...args, movies: all }), "the whole list's guesses are the plain math's");
    const full = new Map(whole.map((r) => [r.movie.id, r]));
    const early = recommend({ ...args, movies: part });
    assert.equal(early.length, FIRST + extra.length - Object.keys(famous).length, "a guess for every movie of the first part you haven't seen");
    // A movie people added counts in the whole list's numbers once everything is here, so with
    // one the guesses may move a hair (far under a hundredth of a star), never more.
    const near = extra.length ? 1e-3 : 1e-9;
    const moved = early.filter((r) => Math.abs(full.get(r.movie.id).rank - r.rank) > near);
    assert.ok(moved.length <= WEIGHTS.gemSlots, `${moved.length} guesses moved: ${moved.slice(0, 5).map((r) => r.movie.id).join(", ")}`);
    for (const r of early.slice(0, 40)) assert.deepEqual(r.reasons, full.get(r.movie.id).reasons, r.movie.id);
    // Home's top picks: the same, in the same order.
    const inPart = new Set(part.map((m) => m.id));
    assert.deepEqual(early.slice(0, 10).map((r) => r.movie.id), whole.filter((r) => inPart.has(r.movie.id)).slice(0, 10).map((r) => r.movie.id));
  }
});

test("the first part measured as the whole list has the whole list's numbers, not its own", () => {
  const part = CATALOG.slice(0, FIRST);
  measureAsWhole(part, WHOLE, FIRST);
  const a = listStats(part), b = listStats(CATALOG);
  assert.deepEqual([[...a.share], a.lesser, a.middle], [[...b.share], b.lesser, b.middle], "genre shares, lesser known, middling fame");
  const own = listStats(CATALOG.slice(0, FIRST)); // the same movies, measured on their own
  assert.notEqual(own.lesser, b.lesser, "on their own the best-known movies set a much higher bar");
  const typicalA = typicalFor(part), typicalB = typicalFor(CATALOG);
  const fa = factsFor(part), fb = factsFor(CATALOG);
  for (let i = 0; i < FIRST; i += 7) {
    const m = part[i];
    assert.equal(typicalA(m), typicalB(m), `${m.id}: its genres' usual score`);
    assert.equal(a.gem(m), b.gem(m), `${m.id}: a hidden gem or not`);
    assert.equal(fa.known[i], fb.known[i], `${m.id}: how well known it is`);
  }
  // A movie people added comes after the whole catalog, not after the first part.
  const withAdded = [...part, { id: "added-2", title: "Added 2", year: 2020, genres: ["Drama"], director: "X", cast: [], rating: "R" }];
  measureAsWhole(withAdded, WHOLE, FIRST);
  assert.equal(factsFor(withAdded).known[FIRST], factsFor([...CATALOG, withAdded[FIRST]]).known[CATALOG.length]);
});
