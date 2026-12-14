// The extra numbers on your own Taste page (logic/taste-extras.js), and the shortcuts
// from Taste into the Library, checked in the real built page.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../src/data/movies.js";
import { GENRES } from "../src/data/genres.js";
import { nextMilestone, yearCompare, records, blindSpots } from "../src/logic/taste-extras.js";
import { testPage } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await wait(50); return ok(); }; // poll: GitHub's machines are slow

test("taste extras: the next milestone", () => {
  assert.deepEqual(nextMilestone(0), { goal: 5, left: 5 });
  assert.deepEqual(nextMilestone(47), { goal: 50, left: 3 });
  assert.deepEqual(nextMilestone(50), { goal: 75, left: 25 }, "reaching a goal moves on to the next");
  assert.deepEqual(nextMilestone(1000), { goal: 2000, left: 1000 });
  assert.deepEqual(nextMilestone(2345), { goal: 3000, left: 655 });
});

test("taste extras: this year against last year counts Watched only", () => {
  const now = new Date(2026, 11, 11).getTime();
  const at = (y) => new Date(y, 5, 1).getTime();
  const entries = { a: { s: "watched", at: at(2026) }, b: { s: "watched", at: at(2026) }, c: { s: "watched", at: at(2025) },
    d: { s: "want", at: at(2026) }, e: { s: "watched", at: at(2020) }, f: { s: "watched" } };
  assert.deepEqual(yearCompare(entries, now), { year: 2026, thisYear: 2, lastYear: 1 });
});

test("taste extras: records skip movies with no length or year", () => {
  const byId = new Map([
    ["long", { id: "long", title: "Long", runtime: 200, year: 1999 }],
    ["short", { id: "short", title: "Short", runtime: 80, year: 2024 }],
    ["old", { id: "old", title: "Old", runtime: 100, year: 1941 }],
    ["blank", { id: "blank", title: "Blank", runtime: null, year: null }],
    ["marked", { id: "marked", title: "Marked", runtime: 500, year: 1900 }],
  ]);
  const entries = { long: { s: "watched", at: 30 }, short: { s: "watched", at: 10 }, old: { s: "watched", at: 20 }, blank: { s: "watched", at: 5 }, marked: { s: "want", at: 1 }, gone: { s: "watched", at: 1 } };
  const r = records(entries, byId);
  assert.equal(r.longest.movie.id, "long");
  assert.equal(r.shortest.movie.id, "short", "a movie with no length can't be the shortest");
  assert.equal(r.oldest.movie.id, "old");
  assert.equal(r.newest.movie.id, "short");
  assert.equal(r.first.movie.id, "blank");
  assert.equal(r.days, 0.3, "380 minutes is about 0.3 days");
  const one = records({ long: { s: "watched", at: 30 } }, byId);
  assert.equal(one.shortest, null, "with one movie, longest and shortest would be the same one");
  assert.equal(records({}, byId).longest, null);
});

test("taste extras: genres not tried yet", () => {
  const spots = blindSpots([{ name: "Drama", count: 4 }, { name: "Crime", count: 1 }], GENRES);
  assert.equal(spots.length, GENRES.length - 2);
  assert.ok(!spots.includes("Drama") && spots.includes("Western"));
});

// The real page: a pretend database with 30 watched movies.
function fakeDb(entries, hidden = {}) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries, hidden } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}
async function page(hash, entries, hidden) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries, hidden); } });
  await wait(500);
  return { window: dom.window, doc: dom.window.document, errors };
}
const WATCHED = CATALOG.slice(0, 30);
function entries() {
  const out = {};
  const now = Date.now();
  // The last 4 are left unrated.
  WATCHED.forEach((m, i) => { out[m.id] = { s: "watched", r: i < 26 ? [4, 5, 3.5][i % 3] : null, at: now - (40 - i) * 86400000 }; });
  return out;
}

test("Taste page: progress line, records, and shortcuts into the Library", async () => {
  const { window, doc, errors } = await page("#taste", entries(), { [CATALOG[100].id]: 1 });
  await until(() => doc.querySelector(".taste-progress"));
  assert.match(doc.querySelector(".taste-progress").textContent, /20 movies to go until 50 watched/);
  const recs = [...doc.querySelectorAll(".recs li")];
  assert.ok(recs.length >= 4, "the records panel lists longest, shortest, oldest, newest");
  assert.ok(recs[0].querySelector("[data-open]"), "a record opens its movie");
  assert.match(doc.querySelector(".rate-rest").textContent, /rated 26 of 30/);
  assert.equal(doc.querySelector(".hid-row"), null, "no Not interested panel on Taste any more");

  // Tap the top genre: the Library opens on Watched with only that genre.
  const go = doc.querySelector(".bl-go[data-genre]");
  const genre = go.dataset.genre;
  go.click();
  await until(() => doc.querySelector("#lib-genre")?.value === genre);
  assert.equal(window.location.hash, "#library");
  assert.equal(doc.querySelector("#lib-genre").value, genre);
  const shown = [...doc.querySelectorAll("#lib-panel .grid.cards .poster")].map((p) => p.dataset.open);
  assert.ok(shown.length > 0 && shown.every((id) => CATALOG.find((m) => m.id === id).genres.includes(genre)));
  assert.match(doc.querySelector(".lib-count").textContent, new RegExp(`^${shown.length} of 30 movies`));

  // Clear puts everything back.
  doc.querySelector(".lib-clear").click();
  await until(() => doc.querySelectorAll("#lib-panel .grid.cards .card").length === 30);
  assert.equal(doc.querySelectorAll("#lib-panel .grid.cards .card").length, 30);
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: Give these some stars, Surprise me, and the caption follows the sort", async () => {
  const { window, doc, errors } = await page("#library", entries());
  assert.equal(doc.querySelector(".ci-h").textContent, "Give these some stars");
  assert.equal(doc.querySelectorAll(".ci-card").length, 3);
  const lucky = doc.querySelector(".lib-lucky");
  assert.ok(WATCHED.some((m) => m.id === lucky.dataset.open), "Surprise me opens a movie from the list");
  assert.match(doc.querySelector("#lib-panel .cap").textContent, /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d+/, "sorted by date, the caption shows the date");
  const sel = doc.querySelector("#lib-sort");
  sel.value = "long";
  sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  await wait(100);
  assert.match(doc.querySelector("#lib-panel .cap").textContent, /^\d+h/, "sorted by length, the caption shows the length");
  // A filter hides the ask, so it never sits above a list it doesn't belong to.
  doc.querySelector('[data-libf="loved"]').click();
  await wait(100);
  assert.equal(doc.querySelector(".ci"), null);
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: an empty Marked list shows no errors and Marked has its own filters", async () => {
  const e = entries();
  CATALOG.slice(200, 215).forEach((m, i) => { e[m.id] = { s: "want", at: Date.now() - i * 1000 }; });
  const { window, doc, errors } = await page("#library", e);
  doc.querySelector('[data-lib="want"]').click();
  await wait(150);
  const chips = [...doc.querySelectorAll(".lib-chips .chip")].map((c) => c.dataset.libf);
  assert.ok(chips.includes("fresh") && !chips.includes("loved"), "Marked offers its own filters, not Watched's");
  assert.deepEqual(errors, []);
  window.close();
});

test("Taste page: with one movie, no placeholder cards and no one-bar charts, and the rating bar is not the header", async () => {
  const { window, doc, errors } = await page("#taste", { [WATCHED[0].id]: { s: "watched", r: 4, at: Date.now() } });
  const text = doc.querySelector(".taste-page").textContent;
  assert.doesNotMatch(text, /Shows up once|Favourite decades|Go-to directors|Favourite actors|Hours by genre|Your records|Most given|Earn a badge|Your lists/);
  assert.equal(doc.querySelectorAll(".taste-thin").length, 1, "one short line stands in for all of it");
  assert.equal(doc.querySelectorAll(".top").length, 1, "only the header is .top");
  window.close();
  assert.deepEqual(errors, []);
});

test("Taste page: with 30 movies the charts are back", async () => {
  const { window, doc } = await page("#taste", entries());
  const heads = [...doc.querySelectorAll(".panel h3")].map((h) => h.textContent);
  for (const h of ["Top genres", "How you rate", "Favourite decades"]) assert.ok(heads.includes(h), h);
  assert.equal(doc.querySelectorAll(".top").length, 1);
  window.close();
});
