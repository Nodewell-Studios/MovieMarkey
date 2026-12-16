// NOD-474: Home posters show the movie's rating (TMDB, stars out of 5) instead of "ⓘ Why?".
import test from "node:test";
import assert from "node:assert/strict";
import { outOfFive, publicStars, RATING_MIN_VOTES } from "../../src/ui/shelves.js";
import { CATALOG } from "../../src/data/movies.js";

test("TMDB's score out of 10 becomes stars out of 5, one decimal", () => {
  assert.equal(outOfFive({ tmdbScore: 7.8, tmdbVotes: 2100 }), 3.9);
  assert.equal(outOfFive({ tmdbScore: 8.7, tmdbVotes: 24000 }), 4.4); // 4.35 rounds up
  assert.equal(outOfFive({ tmdbScore: 10, tmdbVotes: 500 }), 5);
  assert.match(publicStars({ tmdbScore: 7.8, tmdbVotes: 2100 }), /★ 3\.9/);
  assert.match(publicStars({ tmdbScore: 7.8, tmdbVotes: 2100 }), /out of 5 on TMDB/);
  assert.match(publicStars({ tmdbScore: 8, tmdbVotes: 2100 }), /★ 4\.0/); // always one decimal
});

test("no rating when too few people voted, or there's no score", () => {
  assert.equal(outOfFive({ tmdbScore: 9.5, tmdbVotes: RATING_MIN_VOTES - 1 }), null);
  assert.equal(outOfFive({ title: "Added by a user" }), null);
  assert.equal(outOfFive({ tmdbScore: 0, tmdbVotes: 900 }), null);
  assert.equal(publicStars({ tmdbScore: 9.5, tmdbVotes: 3 }), "");
});

test("most built-in movies have a rating to show", () => {
  const shown = CATALOG.filter((m) => outOfFive(m) !== null).length;
  assert.ok(shown / CATALOG.length > 0.8, `${shown} of ${CATALOG.length}`);
});

test("Home has no 'Why?' captions left", async () => {
  const { readFile } = await import("node:fs/promises");
  const home = await readFile(new URL("../../src/ui/views/home.js", import.meta.url), "utf8");
  assert.doesNotMatch(home, /class="why"/);
});
