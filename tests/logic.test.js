// Run with: npm test
// Each test says what should happen. If a test fails, the logic it names is broken.
import test from "node:test";
import assert from "node:assert/strict";
import { makeMovieId, searchMovies, cleanMovie } from "../src/logic/catalog.js";
import { computeTaste, tasteMatch } from "../src/logic/taste.js";
import { friendView } from "../src/logic/privacy.js";
import { recommend, diversify, friendWeight } from "../src/logic/recommend.js";
import { CATALOG } from "../src/data/movies.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const w = (r) => ({ s: "watched", r, at: 1 });

test("movie ids are lowercase slugs with the year", () => {
  assert.equal(makeMovieId("Spider-Man: Into the Spider-Verse", 2018), "spider-man-into-the-spider-verse-2018");
  assert.equal(makeMovieId("Amélie", 2001), "amelie-2001");
});

test("every catalog movie has a unique id", () => {
  assert.equal(new Set(CATALOG.map((m) => m.id)).size, CATALOG.length);
});

test("search finds by title, director and genre, title matches first", () => {
  assert.equal(searchMovies(CATALOG, "dune")[0].title, "Dune");
  assert.ok(searchMovies(CATALOG, "villeneuve").length >= 5);
  assert.ok(searchMovies(CATALOG, "horror").every((m) => m.genres.includes("Horror")));
});

test("cleanMovie drops bad genres and needs a title", () => {
  const m = cleanMovie({ title: "Test", year: 2020, genres: ["Sci-fi", "Nonsense"], director: "X", runtime: 90 });
  assert.deepEqual(m.genres, ["Sci-Fi"]);
  assert.equal(cleanMovie({ title: "" }), null);
});

test("taste profile ranks a loved genre first", () => {
  const entries = {
    "heat-1995": w(5), "the-departed-2006": w(4.5), "goodfellas-1990": w(5),
    "toy-story-1995": w(2), "shrek-2001": w(2.5), "dune-2021": { s: "want", r: null, at: 1 },
  };
  const t = computeTaste(entries, byId);
  assert.equal(t.watchedCount, 5);
  assert.equal(t.wantCount, 1);
  assert.equal(t.genres[0].name, "Crime");
  assert.equal(t.histogram[9], 2); // two 5-star ratings
});

test("taste match: same ratings = 100%, needs 3 shared movies", () => {
  const a = { "heat-1995": w(5), "up-2009": w(3), "alien-1979": w(4) };
  assert.equal(tasteMatch(a, a).score, 100);
  assert.equal(tasteMatch(a, { "heat-1995": w(5) }).score, null);
  const b = { "heat-1995": w(4), "up-2009": w(2), "alien-1979": w(3) };
  assert.equal(tasteMatch(a, b).score, 75); // one star apart on each
});

test("privacy gate: a friend's review is locked until I've watched the movie", () => {
  const friend = { "heat-1995": w(5), "up-2009": w(4) };
  const reviews = { "heat-1995": { text: "The ending!" }, "up-2009": { text: "Cried." } };
  const locked = friendView(friend, reviews, {});
  assert.equal(locked.locked, 2);
  assert.ok(locked.rows.every((r) => r.review === null));

  const unlocked = friendView(friend, reviews, { "heat-1995": w(4) });
  assert.equal(unlocked.rows.find((r) => r.movieId === "heat-1995").review, "The ending!");
  assert.equal(unlocked.locked, 1);

  // Only on the want list doesn't count as watched
  const want = friendView(friend, reviews, { "up-2009": { s: "want", r: null } });
  assert.equal(want.locked, 2);
});

test("recommendations skip watched movies and favour a loved director", () => {
  const mine = { "dune-2021": w(5), "arrival-2016": w(5), "toy-story-1995": w(2) };
  const recs = recommend({ myEntries: mine, movies: CATALOG, limit: 10 });
  assert.ok(recs.every((r) => !mine[r.movie.id]));
  assert.equal(recs[0].movie.director, "Denis Villeneuve");
  assert.equal(recs[0].reasons[0].type, "director");
});

test("recommendations use a similar friend's ratings", () => {
  const mine = { "heat-1995": w(5), "up-2009": w(2), "alien-1979": w(4) };
  const friend = { id: "f1", entries: { ...mine, "napoleon-dynamite-2004": w(5) }, match: { score: 100, shared: 20 } }; // a well-trusted friend
  // What For You shows: the top 12 after the variety step (no director more than twice).
  // Checked on what the person sees, so it holds however big the catalog gets.
  const shown = diversify(recommend({ myEntries: mine, friends: [friend], movies: CATALOG, limit: Infinity }), 12);
  const pick = shown.find((r) => r.movie.id === "napoleon-dynamite-2004");
  assert.ok(pick, "a trusted friend's 5-star movie should be on the For You screen");
  const without = recommend({ myEntries: mine, movies: CATALOG, limit: Infinity });
  assert.ok(without.findIndex((r) => r.movie.id === "napoleon-dynamite-2004") > 50, "and it's the friend that put it there");
  assert.ok(pick.reasons.some((r) => r.type === "friend"));
});

test("a movie a friend sent gets a boost and says who sent it", () => {
  const recs = recommend({ myEntries: {}, movies: CATALOG, inbox: [{ from: "f1", movieId: "nope-2022" }], limit: 1 });
  assert.equal(recs[0].movie.id, "nope-2022");
  assert.deepEqual(recs[0].reasons[0], { type: "sent", who: "f1" });
});

import { canUseAi, recordAi, AI_LIMITS } from "../src/logic/limits.js";

test("AI limits: one Ask Markey per day, a daily cap, summary once a week", () => {
  const now = new Date(2026, 11, 7, 12);
  let u = {};
  assert.ok(canUseAi(u, "picks", now).ok);
  u = recordAi(u, "picks", now);
  assert.equal(canUseAi(u, "picks", now).ok, false);
  assert.ok(canUseAi(u, "picks", new Date(2026, 11, 8, 9)).ok); // next day is fine

  for (let i = 1; i < AI_LIMITS.perDay; i++) u = recordAi(u, "details", now);
  assert.equal(canUseAi(u, "details", now).ok, false); // daily cap hit

  const s = recordAi({}, "summary", now);
  assert.equal(canUseAi(s, "summary", new Date(2026, 11, 10)).ok, false);
  assert.ok(canUseAi(s, "summary", new Date(2026, 11, 15)).ok);
});

test("taste starter: loved genres rise, skipped genres sink, for a brand new user", () => {
  const starter = { love: ["Horror"], skip: ["Animation"], era: "new" };
  const recs = recommend({ myEntries: {}, movies: CATALOG, starter, limit: 10 });
  assert.ok(recs.every((r) => !r.movie.genres.includes("Animation")));
  assert.ok(recs[0].movie.genres.includes("Horror"));
  assert.ok(recs[0].movie.year >= 2010);
  assert.equal(recs[0].reasons[0].type, "starter");
});

test("taste starter fades: real ratings outweigh it", () => {
  const starter = { love: ["Horror"] };
  const mine = {};
  for (const id of ["hereditary-2018", "us-2019", "nope-2022", "it-follows-2014", "the-babadook-2014", "halloween-1978"]) mine[id] = w(1);
  for (const id of ["dune-2021", "arrival-2016", "blade-runner-2049-2017"]) mine[id] = w(5);
  const recs = recommend({ myEntries: mine, movies: CATALOG, starter, limit: 5 });
  assert.ok(recs.every((r) => !(r.movie.genres[0] === "Horror")));
});

test("every catalog movie has 1 to 3 cast members, and search finds actors", async () => {
  for (const m of CATALOG) assert.ok(m.cast.length >= 1 && m.cast.length <= 3, m.id);
  const keanu = searchMovies(CATALOG, "keanu").map((m) => m.title);
  assert.ok(keanu.includes("John Wick") && keanu.includes("The Matrix"));
});

test("actors: loving two Keanu movies boosts his others, with the reason", () => {
  const mine = { "the-matrix-1999": w(5), "john-wick-2014": w(5), "up-2009": w(2) };
  // Someone who loved two Keanu movies, against someone who loved two other action movies
  // as much: every other Keanu movie should rank higher for the first person.
  const otherAction = { "die-hard-1988": w(5), "terminator-2-judgment-day-1991": w(5), "up-2009": w(2) };
  const all = recommend({ myEntries: mine, movies: CATALOG, limit: Infinity });
  const base = recommend({ myEntries: otherAction, movies: CATALOG, limit: Infinity });
  const pos = (list, id) => list.findIndex((r) => r.movie.id === id);
  // Animated movies are left out: a voice role doesn't count as an actor you like.
  const withKeanu = CATALOG.filter((m) => m.cast.includes("Keanu Reeves") && !m.genres.includes("Animation") && !mine[m.id] && !otherAction[m.id]);
  assert.ok(withKeanu.length >= 3);
  for (const m of withKeanu) assert.ok(pos(all, m.id) < pos(base, m.id), `${m.title} should rank higher for a Keanu fan`);
  // and they fill most of the top 10 (or half of them do, if he has fewer than 10)
  const inTop = withKeanu.filter((m) => pos(all, m.id) < 10).length;
  assert.ok(inTop >= Math.min(6, withKeanu.length / 2), `only ${inTop} Keanu movies in the top 10`);
  const fake = { id: "keanu-test-2030", title: "Keanu Test", year: 2030, genres: ["Drama"], director: "Nobody", cast: ["Keanu Reeves"] };
  const r = recommend({ myEntries: mine, movies: [...CATALOG, fake], limit: Infinity }).find((x) => x.movie.id === fake.id);
  assert.deepEqual(r.reasons[0], { type: "actor", actor: "Keanu Reeves" });
});

test("Not interested: hidden movies sink far down (not gone) and similar ones sink a little", () => {
  const mine = { "heat-1995": w(4), "up-2009": w(4), "alien-1979": w(4) };
  const before = recommend({ myEntries: mine, movies: CATALOG, limit: Infinity });
  const hidden = { "the-babadook-2014": 1, "it-follows-2014": 1, "hereditary-2018": 1 };
  const after = recommend({ myEntries: mine, movies: CATALOG, limit: Infinity, hidden });
  const rank = (list, id) => list.findIndex((r) => r.movie.id === id);
  for (const id of Object.keys(hidden)) {
    assert.ok(rank(after, id) >= 0, `${id} is still a candidate`);
    assert.ok(rank(after, id) > after.length - 60, `${id} sank to the bottom`);
  }
  assert.ok(rank(before, "halloween-1978") >= 0);
  assert.ok(rank(after, "halloween-1978") > rank(before, "halloween-1978")); // another horror movie sinks
});

test("variety: the top picks don't repeat one director", () => {
  const mine = { "dune-2021": w(5), "arrival-2016": w(5), "blade-runner-2049-2017": w(5), "toy-story-1995": w(2) };
  const ranked = recommend({ myEntries: mine, movies: CATALOG, limit: 300 });
  const top = diversify(ranked, 6).map((r) => r.movie.director);
  assert.ok(top.filter((d) => d === "Denis Villeneuve").length <= 2);
  assert.equal(diversify(ranked, 6).length, 6);
});

test("trust: a match from many shared movies counts more than from a few", () => {
  assert.ok(friendWeight({ score: 100, shared: 20 }) > friendWeight({ score: 100, shared: 3 }));
  assert.ok(friendWeight({ score: 100, shared: 3 }) > friendWeight({ score: 60, shared: 3 }));
  assert.ok(friendWeight({ score: null, shared: 1 }) < friendWeight({ score: 80, shared: 10 }));
});

test("taste: recent ratings count more than old ones, and what you keep watching counts too", async () => {
  const { computeTaste, recencyWeight } = await import("../src/logic/taste.js");
  const NOW = Date.parse("2026-12-09T12:00:00Z");
  const YEAR = 365 * 864e5;
  assert.equal(recencyWeight(NOW, NOW), 1);
  assert.ok(Math.abs(recencyWeight(NOW - YEAR, NOW) - 0.5) < 1e-9);
  assert.equal(recencyWeight(NOW - 10 * YEAR, NOW), 0.35, "never below the floor");

  // A tiny catalog where every genre is equally common, so only ratings and watching matter.
  const mk = (id, genre, extra = {}) => ({ id, title: id, year: 2000, genres: [genre], director: `Dir ${id}`, runtime: 100, cast: [`Actor ${id}`], ...extra });
  const movies = [];
  for (const g of ["Comedy", "Horror", "Drama", "Western"]) for (let i = 0; i < 10; i++) movies.push(mk(`${g.toLowerCase()}-${i}`, g));
  const byId = new Map(movies.map((m) => [m.id, m]));
  const e = (r, at) => ({ s: "watched", r, at });

  // Same 5-star ratings, but Horror's are recent and Comedy's are 3 years old.
  // (Without recency they'd tie, and the tie goes to Comedy alphabetically.)
  const recency = {
    "horror-0": e(5, NOW), "horror-1": e(5, NOW), "horror-2": e(5, NOW),
    "comedy-0": e(5, NOW - 3 * YEAR), "comedy-1": e(5, NOW - 3 * YEAR), "comedy-2": e(5, NOW - 3 * YEAR),
    "drama-0": e(1, NOW), "drama-1": e(1, NOW), "drama-2": e(1, NOW),
  };
  const t = computeTaste(recency, byId, NOW);
  assert.deepEqual(t.genres.map((g) => g.name), ["Horror", "Comedy", "Drama"]);

  // Westerns watched again and again without rating beat a single well-rated Drama.
  const volume = { "drama-0": e(4, NOW) };
  for (let i = 0; i < 6; i++) volume[`western-${i}`] = e(null, NOW);
  assert.equal(computeTaste(volume, byId, NOW).genres[0].name, "Western");
  assert.equal(computeTaste(volume, byId, NOW).genres[0].avg, null, "no ratings: no average shown");
});

test("taste: actors, hours by genre, this year's hours and taste words", async () => {
  const { computeTaste } = await import("../src/logic/taste.js");
  const NOW = Date.parse("2026-12-09T12:00:00Z");
  const lastYear = Date.parse("2025-06-01T00:00:00Z");
  const t = computeTaste({
    "hereditary-2018": w(5), "us-2019": w(4), "nope-2022": w(4.5), "it-follows-2014": w(4),
    "the-babadook-2014": w(4), "john-wick-2014": { s: "watched", r: 4, at: lastYear }, "the-matrix-1999": { s: "watched", r: 5, at: lastYear },
  }, byId, NOW);
  assert.ok(t.actors.some((a) => a.name === "Keanu Reeves" && a.count === 2));
  assert.equal(t.hoursByGenre[0].name, "Horror");
  assert.ok(t.hoursByGenre[0].hours > 8 && t.hoursByGenre[0].hours < 11);
  assert.ok(t.hoursThisYear < t.hours, "last year's watches don't count toward this year");
  assert.ok(t.tags.includes("Horror hound"), t.tags.join(", "));
  assert.deepEqual(computeTaste({ "heat-1995": w(5) }, byId, NOW).tags, [], "too few movies for taste words");
});

// NOD-472: a movie added by hand with no year has no decade.
test("taste: movies with no year never form an 'Unknown' decade", () => {
  const mine = new Map([
    ...["a", "b", "c"].map((id) => [id, { id, title: id, genres: ["Drama"], director: "Unknown", year: null }]),
    ["heat-1995", byId.get("heat-1995")],
  ]);
  const t = computeTaste({ a: w(5), b: w(5), c: w(5), "heat-1995": w(4) }, mine);
  assert.deepEqual(t.decades.map((d) => d.name), ["1990s"]);
  assert.equal(t.watchedCount, 4, "they still count as watched");
});
