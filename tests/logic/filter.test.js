// The Search tab's filters (src/logic/filter.js).
import test from "node:test";
import assert from "node:assert/strict";
import { filterMovies, matches, hasPerson, peopleIndex, activeCount, EMPTY_FILTERS } from "../../src/logic/filter.js";
import { CATALOG } from "../../src/data/movies.js";

const f = (over) => ({ ...EMPTY_FILTERS, ...over });

test("genres: any matches one of them, all needs every one", () => {
  const any = filterMovies(CATALOG, { filters: f({ genres: ["Sci-Fi", "Horror"] }) });
  const all = filterMovies(CATALOG, { filters: f({ genres: ["Sci-Fi", "Horror"], genreMode: "all" }) });
  assert.ok(any.length > all.length);
  assert.ok(all.every((m) => m.genres.includes("Sci-Fi") && m.genres.includes("Horror")));
  assert.ok(all.some((m) => m.title === "Alien"));
});

test("actors and directors, alone and together", () => {
  assert.ok(filterMovies(CATALOG, { filters: f({ people: ["Brad Pitt"] }) }).every((m) => m.cast.includes("Brad Pitt")));
  const both = filterMovies(CATALOG, { filters: f({ people: ["Leonardo DiCaprio", "Martin Scorsese"] }) }).map((m) => m.title);
  assert.ok(both.includes("The Departed") && both.includes("Shutter Island"));
  assert.ok(!both.includes("Inception"));
  assert.ok(hasPerson({ cast: [], director: "Daniel Kwan & Daniel Scheinert" }, "Daniel Scheinert"));
});

test("decades and status combine with search text", () => {
  const entries = { "arrival-2016": { s: "watched" }, "dune-2021": { s: "want" } };
  const unseen = filterMovies(CATALOG, { q: "villeneuve", filters: f({ decades: ["2010s"], status: "unseen" }), entries }).map((m) => m.title);
  assert.ok(unseen.includes("Prisoners") && !unseen.includes("Arrival") && !unseen.includes("Dune"));
  const marked = filterMovies(CATALOG, { filters: f({ status: "want" }), entries });
  assert.deepEqual(marked.map((m) => m.id), ["dune-2021"]);
});

test("sorting, and no filters means everything", () => {
  assert.equal(filterMovies(CATALOG).length, CATALOG.length);
  const oldest = Math.min(...CATALOG.map((m) => m.year || 9999));
  assert.equal(filterMovies(CATALOG, { sort: "oldest" })[0].year, oldest);
  const guess = filterMovies(CATALOG, { sort: "guess", guessFor: (id) => (id === "up-2009" ? 5 : 3) });
  assert.equal(guess[0].id, "up-2009");
  assert.equal(activeCount(f({ genres: ["War"], status: "want" })), 2);
  assert.ok(matches(CATALOG[0], EMPTY_FILTERS, {}));
});

test("people list puts the most frequent names first", () => {
  const people = peopleIndex(CATALOG);
  assert.ok(people.length > 300);
  // Count by hand and compare: the busiest actor comes first and counts never go up.
  const counts = {};
  for (const m of CATALOG) for (const name of m.cast) counts[name] = (counts[name] || 0) + 1;
  const most = Math.max(...Object.values(counts));
  assert.ok(most >= 6);
  assert.equal(people[0].n, most);
  assert.equal(counts[people[0].name], most);
  for (let i = 1; i < people.length; i++) assert.ok(people[i].n <= people[i - 1].n, `${people[i].name} is out of order`);
});
