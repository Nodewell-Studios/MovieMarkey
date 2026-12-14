// For You made-up people (NOD-513, from the design panel NOD-512).
//
// Each test is one made-up person and what a good For You row would show them. They judge every
// change to the picking math, next to the lab (scripts/for-you-lab.mjs), which can't see these
// cases: MovieLens people have no starter answers, and few rate like a harsh horror watcher.
//
// Some checks fail with TODAY's picker. They are marked { todo } on purpose: a todo that fails
// doesn't fail the run, it just shows up as a known failure.
// If you do this: fix one of them in recommend.js
// Then this happens: the todo starts passing. Remove its `todo` so it can never break again.
// If you do this: delete a todo because it's failing
// Then this happens: nobody notices when a later change makes that person's row worse.
import test from "node:test";
import assert from "node:assert/strict";
import { recommend, diversify } from "../src/logic/recommend.js";
import { CATALOG } from "../src/data/movies.js";

const w = (r) => ({ s: "watched", r, at: 1 });
const idOf = (title) => {
  const m = CATALOG.find((x) => x.title === title);
  assert.ok(m, `${title} isn't in the catalog`);
  return m.id;
};
// What Home shows: the top 12 after the variety step.
const row = (entries, starter = null) =>
  diversify(recommend({ myEntries: entries, movies: CATALOG, limit: Infinity, starter }), 12).map((r) => r.movie);
const votes = (m) => m.tmdbVotes || 0;
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const isKidsAnimation = (m) => m.genres.includes("Animation") || m.genres.includes("Family");
const list = (ms) => ms.map((m) => `${m.title} (${m.year}, ${m.rating})`).join("; ");

// The catalog's vote counts, to say what "well known" and "lesser known" mean.
const sortedVotes = CATALOG.map(votes).sort((a, b) => a - b);
const P75 = sortedVotes[Math.floor(sortedVotes.length * 0.75)];
const P90 = sortedVotes[Math.floor(sortedVotes.length * 0.9)];
// Famous but mediocre: in the top 10% by votes, rated under 6.5 by TMDB's voters (incident 1).
const famousMeh = (m) => votes(m) >= P90 && typeof m.tmdbScore === "number" && m.tmdbScore < 6.5;

// ---------- The people ----------
const pixarStarter = { love: ["Animation", "Family"], era: "new" };
const threeRatings = { [idOf("Toy Story")]: w(5), [idOf("Finding Nemo")]: w(5), [idOf("Up")]: w(4.5) };
const newerFan = { love: ["Action", "Sci-Fi"], era: "new" };
// Watches lots of horror but rates everything low: 40 horror films at 2.5, 3 dramas at 3.
const harshHorror = Object.fromEntries([
  ...CATALOG.filter((m) => m.genres[0] === "Horror" && votes(m) > 500).slice(0, 40).map((m) => [m.id, w(2.5)]),
  ...CATALOG.filter((m) => m.genres[0] === "Drama" && votes(m) > 500).slice(0, 3).map((m) => [m.id, w(3)]),
]);
// Loves small dramas (30-400 votes each).
const arthouseFilms = CATALOG.filter((m) => m.genres.includes("Drama") && votes(m) > 30 && votes(m) < 400).slice(0, 40);
const arthouse = Object.fromEntries(arthouseFilms.map((m, i) => [m.id, w(i % 2 ? 4.5 : 5)]));
const potterFan = { [idOf("Harry Potter and the Sorcerer's Stone")]: w(5), [idOf("Harry Potter and the Chamber of Secrets")]: w(5) };

// ---------- Checks that pass today (they must keep passing) ----------
test("Pixar starter: kids' animation and family, nothing R-rated", () => {
  const picks = row({}, pixarStarter);
  assert.equal(picks.filter((m) => m.rating === "R").length, 0, list(picks));
  assert.ok(picks.filter(isKidsAnimation).length >= 9, list(picks));
});

test("3 ratings (Toy Story 5, Finding Nemo 5, Up 4.5): kids' animation and family, nothing R-rated", () => {
  const picks = row(threeRatings);
  assert.equal(picks.filter((m) => m.rating === "R").length, 0, list(picks));
  assert.ok(picks.filter(isKidsAnimation).length >= 9, list(picks));
});

test("newer-movies fan: at most 1 pick from before 1990, middle pick from 2005 or later", () => {
  const picks = row({}, newerFan);
  assert.ok(picks.filter((m) => m.year < 1990).length <= 1, list(picks));
  assert.ok(median(picks.map((m) => m.year)) >= 2005, list(picks));
});

test("no famous-but-mediocre movie in anyone's row", () => {
  for (const [name, picks] of [
    ["Pixar starter", row({}, pixarStarter)], ["3 ratings", row(threeRatings)], ["newer fan", row({}, newerFan)],
    ["horror watcher", row(harshHorror)], ["arthouse fan", row(arthouse)], ["Potter fan", row(potterFan)],
  ]) assert.equal(picks.filter(famousMeh).length, 0, `${name}: ${list(picks.filter(famousMeh))}`);
});

test("speed: a full recompute for someone with 500 ratings stays under 250 ms", () => {
  const entries = {};
  CATALOG.filter((m, i) => i % 19 === 0).slice(0, 500).forEach((m, i) => { entries[m.id] = w(1 + (i % 9) / 2); });
  row(entries); // warm up
  const start = performance.now();
  for (let k = 0; k < 3; k++) row(entries);
  const ms = (performance.now() - start) / 3;
  // About 45 ms on a fast computer (Dec 2026). An iPhone 8 Plus is several times slower, so this
  // limit is loose on purpose: it catches a change that makes the math many times slower.
  assert.ok(ms < 250, `${ms.toFixed(0)} ms`);
});

// ---------- Known failures of today's picker (todo) ----------
test("Pixar starter: mixes in hidden gems (at least 2 lesser-known picks)", {
  todo: "Titus chose 'mix in hidden gems' for new people (Dec 14); today's row is all very famous films",
}, () => {
  const picks = row({}, pixarStarter);
  assert.ok(picks.filter((m) => votes(m) < P75).length >= 2, list(picks));
});

test("newer-movies fan: at most 1 pick from before 2000", {
  todo: "today's row has The Matrix, Terminator 2 and Akira",
}, () => {
  const picks = row({}, newerFan);
  assert.ok(picks.filter((m) => m.year < 2000).length <= 1, list(picks));
});

test("harsh horror watcher: at least 2 horror films in the row", {
  todo: "today's row has no horror: watching lots of a genre doesn't count as liking it",
}, () => {
  const picks = row(harshHorror);
  assert.ok(picks.filter((m) => m.genres.includes("Horror")).length >= 2, list(picks));
});

test("arthouse fan: not dragged to blockbusters (middle pick under 3,000 votes)", {
  todo: "today's middle pick has about 17,000 votes, for someone whose films have under 400",
}, () => {
  const picks = row(arthouse);
  assert.ok(median(picks.map(votes)) < 3000, list(picks));
});

test("Potter fan: at most 1 Harry Potter film in the row", {
  todo: "today's row has two (no numbers in the titles, so the series isn't spotted)",
}, () => {
  const picks = row(potterFan);
  assert.ok(picks.filter((m) => m.title.startsWith("Harry Potter")).length <= 1, list(picks));
});
