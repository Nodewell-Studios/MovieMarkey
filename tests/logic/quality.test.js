// TMDB scores (NOD-414): famous-but-bad movies sink in For You, and Hidden gems are good.
// If one of these fails, the quality signal stopped working or got too strong.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { quality, pulledScore, typicalFor, packScore, unpackScore, TYPICAL } from "../../src/logic/for-you/quality.js";
import { recommend, WEIGHTS } from "../../src/logic/for-you/recommend.js";
import { isGem, GEM_FROM } from "../../src/logic/for-you/rows.js";
import { SCORES } from "../../src/data/scores.js";
import { CATALOG } from "../../src/data/movies.js";

test("quality: only sinks, trusts big vote counts, and no score counts as typical", () => {
  assert.equal(quality({}), 0);
  assert.equal(quality({ tmdbScore: 9, tmdbVotes: 0 }), 0);
  assert.equal(quality({ tmdbScore: TYPICAL, tmdbVotes: 5000 }), 0);
  assert.equal(quality({ tmdbScore: 8.7, tmdbVotes: 20000 }), 0, "acclaimed movies get no bonus, only bad ones sink");
  const beeMovie = quality({ tmdbScore: 6.0, tmdbVotes: 5000 });
  assert.ok(beeMovie < -0.4 && beeMovie > -0.5);
  assert.ok(quality({ tmdbScore: 4.0, tmdbVotes: 12 }) > -0.2, "12 votes can't sink a movie far");
  assert.equal(quality({ tmdbScore: 1, tmdbVotes: 99999 }), -2, "capped at -2");
  assert.ok(pulledScore({ tmdbScore: 9.5, tmdbVotes: 12 }) < 6.7, "12 votes can't make a movie great");
});

test("quality: a movie is compared with its own genres (TMDB voters score horror lower)", () => {
  const typical = typicalFor(CATALOG);
  const horror = typical({ genres: ["Horror"] });
  const animation = typical({ genres: ["Animation"] });
  if (Object.keys(SCORES).length > 1000) assert.ok(horror < animation, `horror ${horror} vs animation ${animation}`);
  assert.equal(typical({ genres: ["Not a genre"] }), TYPICAL);
  // A 6.3 horror film isn't bad for horror, so it barely sinks; a 6.3 drama sinks more.
  const list = [
    ...Array.from({ length: 30 }, (_, i) => ({ id: `h${i}`, genres: ["Horror"], tmdbScore: 6.2, tmdbVotes: 1000 })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, genres: ["Drama"], tmdbScore: 7.0, tmdbVotes: 1000 })),
  ];
  const t = typicalFor(list);
  const h = { genres: ["Horror"], tmdbScore: 6.3, tmdbVotes: 5000 };
  const d = { genres: ["Drama"], tmdbScore: 6.3, tmdbVotes: 5000 };
  assert.equal(quality(h, t(h)), 0);
  assert.ok(quality(d, t(d)) < -0.5);
});

test("packScore and unpackScore round trip, small and sensible", () => {
  assert.deepEqual(packScore(7.834, 2149), [78, 2100]);
  assert.deepEqual(packScore(8.7, 21456), [87, 21000]);
  assert.deepEqual(packScore(6.1, 7), [61, 7]);
  assert.equal(packScore(0, 0), null);
  assert.equal(packScore(7, 0), null);
  assert.deepEqual(unpackScore([78, 2100]), { tmdbScore: 7.8, tmdbVotes: 2100 });
  assert.deepEqual(unpackScore([780, 2100]), {});
  assert.deepEqual(unpackScore("78"), {});
});

test("src/data/scores.js only holds catalog movies, in the packed shape", () => {
  const ids = new Set(CATALOG.map((m) => m.id));
  for (const [id, packed] of Object.entries(SCORES)) {
    assert.ok(ids.has(id), `${id} is not in the catalog`);
    assert.ok(unpackScore(packed).tmdbScore, `${id} has a broken score`);
  }
  for (const m of CATALOG) if (SCORES[m.id]) assert.equal(m.tmdbScore, SCORES[m.id][0] / 10);
});

test("For You: of two equally famous, equally fitting movies, the badly rated one sinks", () => {
  const base = { genres: ["Comedy", "Animation"], director: "X", runtime: 90, year: 2007, cast: [], rating: "PG" };
  const movies = [
    { ...base, id: "bad-but-famous", title: "Bad", tmdbScore: 5.4, tmdbVotes: 6000 },
    { ...base, id: "good-and-famous", title: "Good", tmdbScore: 7.9, tmdbVotes: 6000 },
    { ...base, id: "no-score", title: "Unknown" },
  ];
  // 997 other movies after them, so their three places in the order count almost the same.
  const filler = Array.from({ length: 997 }, (_, i) => ({ ...base, id: `filler-${i}`, title: `F${i}`, genres: ["Western"] }));
  const all = recommend({ myEntries: {}, movies: [movies[0], movies[2], movies[1], ...filler], limit: Infinity });
  const at = (id) => all.findIndex((r) => r.movie.id === id);
  assert.ok(at("good-and-famous") < at("bad-but-famous"), "the badly rated one sinks, though it's first in the order");
  assert.ok(at("no-score") < at("bad-but-famous"), "below one with no score too");
  // Modest, not a ban: it loses at most 2 points x the quality weight.
  assert.ok(all[0].rank - all[at("bad-but-famous")].rank <= 2 * WEIGHTS.quality + 0.1);
  assert.ok(WEIGHTS.quality > 0 && WEIGHTS.quality <= 1);
});

test("For You with the real scores: Bee Movie and weak sequels fall out of a Pixar fan's view", () => {
  if (Object.keys(SCORES).length < 1000) return; // scores not fetched yet
  const w = (r) => ({ s: "watched", r, at: 1 });
  const all = recommend({ myEntries: { "toy-story-1995": w(5), "shrek-2001": w(5), "finding-nemo-2003": w(4.5) }, movies: CATALOG, limit: Infinity });
  const at = (id) => all.findIndex((r) => r.movie.id === id);
  assert.ok(at("bee-movie-2007") > 200, `Bee Movie is at ${at("bee-movie-2007")}`);
  assert.ok(at("cars-2-2011") > 40, `Cars 2 is at ${at("cars-2-2011")}`);
  assert.ok(at("toy-story-2-1999") < 3);
});

test("Hidden gems: less famous AND well rated; a movie with no score keeps the old rule", () => {
  const place = new Map([["a", GEM_FROM + 10], ["b", GEM_FROM + 11], ["c", GEM_FROM + 12], ["d", GEM_FROM + 13]]);
  assert.ok(isGem({ id: "a", tmdbScore: 7.6, tmdbVotes: 3000 }, place));
  assert.ok(!isGem({ id: "b", tmdbScore: 6.2, tmdbVotes: 3000 }, place), "less famous because it's bad is no gem");
  assert.ok(!isGem({ id: "c", tmdbScore: 7.2, tmdbVotes: 40 }, place), "too few votes to trust");
  assert.ok(isGem({ id: "d" }, place));
  assert.ok(isGem({ id: "a", tmdbScore: 7.6, tmdbVotes: 3000 }, (id) => place.get(id)), "a function works too (Swipe)");
  assert.ok(!isGem({ id: "zzz", tmdbScore: 9, tmdbVotes: 9000 }, place), "no place in the order, no gem");
});

test("the TMDB key stays out of the repo: the script and workflow only read a secret", async () => {
  const script = await readFile("scripts/tmdb-scores.mjs", "utf8");
  const flow = await readFile(".github/workflows/tmdb-scores.yml", "utf8");
  assert.match(script, /process\.env\.TMDB_TOKEN/);
  assert.match(flow, /secrets\.TMDB_TOKEN/);
  assert.doesNotMatch(script + flow, /eyJ[A-Za-z0-9_-]{20,}/, "no token pasted in");
});
