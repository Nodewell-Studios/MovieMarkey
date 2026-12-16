// Exclude lists and age ratings (src/logic/for-you/exclude.js, src/data/ratings.js).
import test from "node:test";
import assert from "node:assert/strict";
import { excludedBecause, isExcluded, DEFAULT_SETTINGS } from "../../src/logic/for-you/exclude.js";
import { validatePerson } from "../../src/logic/validate.js";
import { recommend } from "../../src/logic/for-you/recommend.js";
import { CATALOG } from "../../src/data/movies.js";
import { RATINGS } from "../../src/data/ratings.js";

const s = (over) => ({ ...DEFAULT_SETTINGS, ...over, exclude: { ...DEFAULT_SETTINGS.exclude, ...(over.exclude || {}) } });
const byId = (id) => CATALOG.find((m) => m.id === id);

test("every starter movie has an age rating", () => {
  for (const m of CATALOG.slice(0, 157)) {
    assert.ok(["G", "PG", "PG-13", "R", "NC-17", "NR"].includes(m.rating), m.id);
    assert.ok(m.id in RATINGS, `${m.id} has no rating`);
  }
});

test("excluding Brad Pitt removes his movies, with the reason", () => {
  const settings = s({ exclude: { people: ["Brad Pitt"] } });
  assert.equal(excludedBecause(byId("fight-club-1999"), settings), "You excluded Brad Pitt");
  assert.equal(isExcluded(byId("heat-1995"), settings), false);
  assert.ok(isExcluded(byId("se7en-1995"), s({ exclude: { people: ["David Fincher"] } }))); // directors too
});

test("genre and single-movie excludes", () => {
  assert.ok(isExcluded(byId("hereditary-2018"), s({ exclude: { genres: ["Horror"] } })));
  assert.ok(isExcluded(byId("up-2009"), s({ exclude: { movies: ["up-2009"] } })));
});

test("age limit: PG-13 hides R, keeps PG-13; unrated only hidden when asked", () => {
  const pg13 = s({ maxRating: "PG-13" });
  assert.match(excludedBecause(byId("heat-1995"), pg13), /Rated R/);
  assert.equal(isExcluded(byId("inception-2010"), pg13), false);
  assert.equal(isExcluded(byId("seven-samurai-1954"), pg13), false);
  assert.ok(isExcluded(byId("seven-samurai-1954"), s({ maxRating: "PG-13", hideUnrated: true })));
});

test("settings from storage are checked like everything else", () => {
  const p = validatePerson({ settings: { exclude: { people: ["Brad Pitt", 5], genres: ["Horror", "Nope"], movies: ["__proto__", "up-2009"] }, maxRating: "X", profileVisibility: "all" } });
  assert.deepEqual(p.settings.exclude, { people: ["Brad Pitt"], genres: ["Horror"], movies: ["up-2009"] });
  assert.equal(p.settings.maxRating, "any");
  assert.equal(p.settings.profileVisibility, "friends");
});

test("excluded movies never reach For You", () => {
  const settings = s({ exclude: { people: ["Brad Pitt"], genres: ["Horror"] }, maxRating: "PG-13" });
  const mine = { "heat-1995": { s: "watched", r: 5 }, "the-dark-knight-2008": { s: "watched", r: 5 } };
  const recs = recommend({ myEntries: mine, movies: CATALOG.filter((m) => !isExcluded(m, settings)), limit: 50 });
  assert.ok(recs.length > 10);
  assert.ok(recs.every((r) => !r.movie.cast.includes("Brad Pitt") && !r.movie.genres.includes("Horror") && r.movie.rating !== "R"));
});
