// The data checkpoint (src/logic/validate.js).
// These feed it the kind of junk a broken or malicious record could hold.
import test from "node:test";
import assert from "node:assert/strict";
import { isSafeId, validateMovie, validateEntries, validatePerson, validateDetails, validateRec, validateReview, youtubeId } from "../../src/logic/validate.js";
import { computeTaste } from "../../src/logic/taste.js";
import { CATALOG } from "../../src/data/movies.js";

test("ids: normal ids pass, object-breaking ids are refused", () => {
  assert.ok(isSafeId("the-dark-knight-2008"));
  for (const bad of ["__proto__", "constructor", "prototype", "", "a/b", "<img>", "x".repeat(200), 42, null]) {
    assert.equal(isSafeId(bad), false, String(bad));
  }
});

test("movie: wrong types are fixed or refused, never passed through", () => {
  assert.equal(validateMovie({ title: 123 }, "abc"), null);
  assert.equal(validateMovie({ title: "Ok" }, "__proto__"), null);
  const m = validateMovie({ title: "X".repeat(500), year: "2001", genres: ["Horror", { evil: 1 }, "Nope"], director: ["a"], runtime: -5 }, "x-1");
  assert.equal(m.title.length, 120);
  assert.equal(m.year, null);
  assert.deepEqual(m.genres, ["Horror"]);
  assert.equal(m.director, "Unknown");
  assert.equal(m.runtime, null);
});

test("entries: bad statuses, ratings and ids are dropped", () => {
  const e = validateEntries({
    "heat-1995": { s: "watched", r: 4.5, at: 1 },
    "up-2009": { s: "watched", r: 99 },       // impossible rating -> no rating
    "alien-1979": { s: "watched", r: 3.3 },   // not a half step -> no rating
    "dune-2021": { s: "deleted" },            // unknown status -> dropped
    "__proto__": { s: "want" },               // unsafe id -> dropped
    "nope-2022": "watched",                   // wrong type -> dropped
  });
  assert.deepEqual(Object.keys(e).sort(), ["alien-1979", "heat-1995", "up-2009"]);
  assert.equal(e["up-2009"].r, null);
  assert.equal(e["alien-1979"].r, null);
  assert.equal(Object.getPrototypeOf(e), null);
});

test("a junk person record becomes a safe empty one, and taste math survives it", () => {
  for (const junk of [null, "x", 5, [], { entries: "lol", seen: [1], starter: { love: ["<b>"], era: "1990" }, ai: { used: "9" } }]) {
    const p = validatePerson(junk);
    assert.deepEqual(p.entries, Object.create(null));
    assert.equal(p.starter === null || Array.isArray(p.starter.love), true);
    const t = computeTaste(p.entries, new Map(CATALOG.map((m) => [m.id, m])));
    assert.equal(t.histogram.length, 10);
  }
});

test("histogram can't be stretched by a fake rating", () => {
  const p = validatePerson({ entries: { "heat-1995": { s: "watched", r: 500 } } });
  const t = computeTaste(p.entries, new Map(CATALOG.map((m) => [m.id, m])));
  assert.equal(t.histogram.length, 10);
});

test("details, reviews and recs: odd shapes don't crash and are trimmed", () => {
  const d = validateDetails({ overview: { a: 1 }, cast: "Keanu", tags: ["a".repeat(100), 7, "Dark"] });
  assert.equal(d.overview, "");
  assert.deepEqual(d.cast, []);
  assert.deepEqual(d.tags, ["a".repeat(24), "Dark"]);
  assert.equal(validateReview({ text: "   " }), null);
  assert.equal(validateReview({ text: "y".repeat(9000) }).text.length, 4000);
  assert.equal(validateRec({ to: "me", movieId: "__proto__" }, "r1", "f"), null);
  assert.equal(validateRec({ to: "me", movieId: "heat-1995", note: 5 }, "r1", "f").note, "");
});

test("details: a trailer is kept only when it's a YouTube video id", () => {
  assert.equal(validateDetails({ overview: "x", trailer: "dQw4w9WgXcQ" }).trailer, "dQw4w9WgXcQ");
  for (const bad of ["", "javascript:alert(1)", "dQw4w9WgXcQQ", "dQw4w9WgXc", 'dQw4w9"gXcQ', 12345678901, null, { key: "dQw4w9WgXcQ" }]) {
    assert.equal(youtubeId(bad), "");
    assert.ok(!("trailer" in validateDetails({ overview: "x", trailer: bad })), `kept ${JSON.stringify(bad)}`);
  }
});
