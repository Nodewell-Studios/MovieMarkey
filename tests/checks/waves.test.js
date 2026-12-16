// The movie-adding process (src/logic/movie-check.js, scripts/add-wave.mjs).
// The whole catalog, starter list and every wave, is held to the same standard.
import test from "node:test";
import assert from "node:assert/strict";
import { checkMovie, checkWave, findDuplicate, titleKey } from "../../src/logic/movie-check.js";
import { CATALOG } from "../../src/data/movies.js";
import { WAVES } from "../../src/data/waves/index.js";

test("every movie in the catalog passes the full check", () => {
  const failures = CATALOG.map((m) => ({ m, r: checkMovie(m) })).filter(({ r }) => r.errors.length);
  assert.deepEqual(failures.map(({ m, r }) => `${m.title}: ${r.errors.join(" ")}`), []);
});

// Every movie against every earlier one, in one pass: a movie can only match an earlier one with
// the same id or the same title key, so only those are handed to findDuplicate(). Same pairs as
// checking each movie against the whole list before it, without 48 million comparisons.
//
// If you do this: go back to findDuplicate(m, everyMovieBefore) for each movie
// Then this happens: this one test takes 50 s on GitHub and holds up a whole test machine.
function duplicatesIn(list) {
  const byId = new Map(), byKey = new Map(), found = [];
  list.forEach((m, i) => {
    const key = titleKey(m.title);
    const earlier = [...new Set([...(byId.get(m.id) ?? []), ...(byKey.get(key) ?? [])])].sort((a, b) => a - b);
    const dupe = findDuplicate(m, earlier.map((j) => list[j]));
    if (dupe) found.push([m, dupe]);
    byId.set(m.id, [...(byId.get(m.id) ?? []), i]);
    byKey.set(key, [...(byKey.get(key) ?? []), i]);
  });
  return found;
}
const slowWay = (list) => list.flatMap((m, i) => { const dupe = findDuplicate(m, list.slice(0, i)); return dupe ? [[m, dupe]] : []; });

test("no movie is in the catalog twice", () => {
  assert.deepEqual(duplicatesIn(CATALOG).map(([m, d]) => `${m.title} (${m.year}) duplicates ${d.title} (${d.year})`), []);
});

test("the one-pass duplicate check finds what the slow way finds, planted duplicates included", () => {
  const [a, b, c] = [CATALOG[10], CATALOG[500], CATALOG[1000]];
  const planted = [
    { ...a, title: "Another title" }, //                                  same id
    { ...b, id: "x-planted-2", title: `The ${b.title}!`, year: b.year + 1 }, // "The", punctuation, a year off
    { ...c, id: "x-planted-3", year: undefined }, //                        no year
    { ...a, id: "x-not-a-copy", year: a.year + 5 }, //                      same title, 5 years later: a different film
  ];
  const list = [...CATALOG.slice(0, 1200), ...planted];
  const quick = duplicatesIn(list).map(([m, d]) => `${m.id} > ${d.id}`);
  assert.deepEqual(quick, slowWay(list).map(([m, d]) => `${m.id} > ${d.id}`));
  assert.deepEqual(quick, [`${a.id} > ${a.id}`, `x-planted-2 > ${b.id}`, `x-planted-3 > ${c.id}`]);
});

test("wave files are well formed", () => {
  for (const w of WAVES) {
    assert.match(w.name, /^\d{3}-[a-z0-9-]+$/);
    assert.match(w.addedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(w.movies) && w.movies.length > 0);
  }
});

test("titles match despite 'The', punctuation and case", () => {
  assert.equal(titleKey("The Dark Knight"), titleKey("dark knight"));
  assert.equal(titleKey("Amélie"), "amelie");
  assert.ok(findDuplicate({ id: "x", title: "the matrix", year: 1999 }, CATALOG));
  assert.equal(findDuplicate({ id: "x", title: "The Matrix", year: 2021 }, CATALOG), null); // a different film
});

test("a wave with mistakes adds nothing and says what's wrong", () => {
  const r = checkWave([
    { title: "Heat", year: 1995, genres: ["Crime"], director: "Michael Mann", runtime: 170, cast: ["Al Pacino"] },
    { title: "New Film", year: 2020, genres: ["SciFi"], director: "X", runtime: 90, cast: ["Y"] },
    { title: "Good Film", year: 2020, genres: ["Drama"], director: "X", runtime: 90, cast: ["Y"] },
  ], CATALOG);
  assert.equal(r.ok.length, 1);
  assert.match(r.problems[0].errors[0], /Already in the list/);
  assert.match(r.problems[1].errors[0], /Unknown genre: SciFi/);
  assert.equal(checkWave({ not: "a list" }, CATALOG).problems.length, 1);
});

test("a wave movie needs every detail, and only a missing age rating is let through", () => {
  const r = checkMovie({ title: "Some Film", genres: ["Comedy"] });
  assert.equal(r.movie, null);
  assert.deepEqual(r.errors, ["Year is missing or not a real release year.", "Director is missing.", "Runtime is missing.", "Add at least 1 main actor."]);
  const ok = checkMovie({ title: "Some Film", year: 2001, genres: ["Comedy"], director: "A Person", runtime: 90, cast: ["B Person"] });
  assert.equal(ok.movie.rating, "NR");
  assert.deepEqual(ok.warnings, ["No age rating: it will count as not rated."]);
});
