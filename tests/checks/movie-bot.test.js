// The movie bot (scripts/movie-bot.mjs, NOD-499): its rules for which TMDB movies get in,
// and that the TMDB key stays a secret.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CATALOG } from "../../src/data/movies.js";
import { checkMovie } from "../../src/logic/movie-check.js";
import { waveEntry, usRating, sameFilmByDirector, floorFor, OLD_FLOOR, NEW_FLOOR, MAX_CATALOG } from "../../src/logic/tmdb-wave.js";

const TODAY = new Date("2026-12-14");
const us = (certification) => ({ results: [{ iso_3166_1: "US", release_dates: [{ type: 3, certification }] }] });
const raw = (over = {}) => ({
  id: 42, title: "A New Film", release_date: "2026-05-01", runtime: 104, adult: false, vote_average: 7.1, vote_count: 640,
  genres: [{ name: "Science Fiction" }, { name: "Music" }, { name: "TV Movie" }],
  credits: { crew: [{ job: "Director", name: "Ann Maker" }], cast: [{ name: "Third", order: 2 }, { name: "Lead", order: 0 }, { name: "Second", order: 1 }, { name: "Fourth", order: 3 }] },
  release_dates: us("PG-13"),
  ...over,
});

test("a TMDB movie becomes a wave entry that passes the full check", () => {
  const e = waveEntry(raw(), TODAY);
  assert.deepEqual(e.genres, ["Sci-Fi", "Musical"], "TMDB's genre names become ours; TV Movie is dropped");
  assert.deepEqual(e.cast, ["Lead", "Second", "Third"], "top 3 billed actors, in billing order");
  assert.equal(e.rating, "PG-13");
  assert.equal(checkMovie(e).errors.length, 0);
});

test("the bot skips adult, NC-17, shorts, unreleased and incomplete movies", () => {
  assert.equal(waveEntry(raw({ adult: true }), TODAY), null);
  assert.equal(waveEntry(raw({ release_dates: us("NC-17") }), TODAY), null);
  assert.equal(waveEntry(raw({ runtime: 22 }), TODAY), null);
  assert.equal(waveEntry(raw({ release_date: "2027-02-01" }), TODAY), null, "not out yet");
  assert.equal(waveEntry(raw({ credits: { crew: [], cast: [{ name: "Lead" }] } }), TODAY), null, "no director");
  assert.equal(waveEntry(raw({ genres: [{ name: "TV Movie" }] }), TODAY), null, "no genre we use");
  assert.equal(usRating({ results: [] }), "NR");
});

test("the bot skips a movie whose title or names the word check would refuse (NOD-561)", () => {
  assert.equal(waveEntry(raw({ title: "Shitty Movie" }), TODAY), null, "a title");
  assert.equal(waveEntry(raw({ credits: { crew: [{ job: "Director", name: "Ann Coon" }], cast: [{ name: "Lead" }] } }), TODAY), null, "a director");
  const real = waveEntry(raw({ credits: { crew: [{ job: "Director", name: "Ann Maker" }], cast: [{ name: "Carrie Coon" }] } }), TODAY);
  assert.deepEqual(real, {
    title: "A New Film", year: 2026, genres: ["Sci-Fi", "Musical"], director: "Ann Maker", runtime: 104, cast: ["Carrie Coon"],
    rating: "PG-13", tmdbId: 42, score: 7.1, votes: 640, posterPath: null,
  }, "a real name on the allowed list gets in, everything else as usual");
});

test("only well-known movies: a vote floor, lower for new releases", () => {
  assert.equal(floorFor(2026, 2026), NEW_FLOOR);
  assert.equal(floorFor(2025, 2026), NEW_FLOOR);
  assert.equal(floorFor(2010, 2026), OLD_FLOOR);
  assert.ok(OLD_FLOOR >= 500 && NEW_FLOOR >= 100);
});

test("a longer official title is still caught as a movie we have", () => {
  const borat = CATALOG.find((m) => m.title === "Borat");
  if (!borat) return;
  const e = { title: "Borat: Cultural Learnings of America for Make Benefit Glorious Nation of Kazakhstan", year: borat.year, director: borat.director };
  assert.equal(sameFilmByDirector(e, CATALOG), borat);
  assert.equal(sameFilmByDirector({ ...e, title: "Something Else", year: 2011 }, CATALOG), null, "a different Larry Charles film");
  assert.equal(sameFilmByDirector({ ...e, title: "七人の侍", year: 2011 }, CATALOG), null, "a title in another alphabet isn't matched on an empty word");
});

test("a movie we have under another title is caught: same director, same year", () => {
  const monkeys = CATALOG.find((m) => m.title === "12 Monkeys");
  if (!monkeys) return;
  assert.equal(sameFilmByDirector({ title: "Twelve Monkeys", year: monkeys.year, director: monkeys.director }, CATALOG), monkeys);
});

test("explicit and extreme films stay out, like the big TMDB waves", () => {
  assert.equal(waveEntry(raw({ title: "365 Days", release_date: "2020-02-07" }), TODAY), null, "on the skip list");
  assert.equal(waveEntry(raw({ keywords: { keywords: [{ name: "Erotic Movie" }] } }), TODAY), null, "TMDB keyword");
  assert.ok(waveEntry(raw({ keywords: { keywords: [{ name: "time travel" }] } }), TODAY), "other keywords are fine");
});

test("the catalog stays under the bot's size limit", () => {
  assert.ok(CATALOG.length <= MAX_CATALOG, `${CATALOG.length} movies, limit ${MAX_CATALOG}`);
});

test("the TMDB key stays out of the repo: the bot and its Action only read a secret", async () => {
  const script = await readFile("scripts/movie-bot.mjs", "utf8");
  const flow = await readFile(".github/workflows/movie-bot.yml", "utf8");
  assert.match(script, /process\.env\.TMDB_TOKEN/);
  assert.match(flow, /secrets\.TMDB_TOKEN/);
  assert.doesNotMatch(script + flow, /eyJ[A-Za-z0-9_-]{20,}/, "no token pasted in");
  assert.ok(flow.indexOf("npm test") > 0 && flow.indexOf("npm test") < flow.indexOf("git push"), "the Action runs every test before saving the new movies");
  assert.match(flow, /persist-credentials: false/, "the write token isn't on disk while packages install and tests run");
});
