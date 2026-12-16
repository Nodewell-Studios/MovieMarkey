// A rated movie you also wrote a review for counts a little more in For You.
import test from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../../src/data/movies.js";
import { recommend, WEIGHTS } from "../../src/logic/for-you/recommend.js";

const pick = (genre) => CATALOG.filter((m) => m.genres.includes(genre)).slice(0, 3);
const scoreOf = (ranked, genre) => {
  const r = ranked.filter((x) => x.movie.genres.includes(genre) && x.movie.genres.length === 1);
  return r.length ? r[0].score : null;
};

test("a reviewed 5-star pulls its genre up more than an unreviewed 5-star", () => {
  const horror = pick("Horror")[0];
  const comedy = pick("Comedy")[0];
  const entries = { [horror.id]: { s: "watched", r: 5, at: 1 }, [comedy.id]: { s: "watched", r: 3, at: 2 } };
  const run = (reviews) => recommend({ myEntries: entries, movies: CATALOG, limit: Infinity, reviews });
  const plain = run({});
  const reviewed = run({ [horror.id]: { text: "Loved every scary minute", at: 5 } });
  assert.ok(scoreOf(reviewed, "Horror") > scoreOf(plain, "Horror"));
});

test("empty reviews and unrated reviews change nothing", () => {
  const horror = pick("Horror")[0];
  const other = pick("Horror")[1];
  const entries = { [horror.id]: { s: "watched", r: 5, at: 1 }, [other.id]: { s: "want", at: 2 } };
  const base = recommend({ myEntries: entries, movies: CATALOG, limit: 50 });
  const same = recommend({ myEntries: entries, movies: CATALOG, limit: 50, reviews: { [horror.id]: { text: "   " }, [other.id]: { text: "never saw it yet" } } });
  assert.deepEqual(same.map((x) => [x.movie.id, x.score]), base.map((x) => [x.movie.id, x.score]));
  assert.ok(WEIGHTS.reviewedWeight > 1 && WEIGHTS.reviewedWeight <= 2);
});
