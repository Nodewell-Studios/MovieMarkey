// Search, round 2 (NOD-425): new quick picks (New releases, Under 90 minutes, Over 2½ hours),
// the Longest sort, sequel numbers and "&" typed either way, the typed-a-genre shortcut,
// ways out of a filter dead end, Surprise me, Browse by decade, and the new keys.
// The logic is tested on its own, then the real built page (dist/index.html) is used the
// way a person would.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../src/data/movies.js";
import { searchMovies, otherSpelling, GENRES } from "../src/logic/catalog.js";
import { filterMovies, activeCount, isQuick, isLong, isFresh, typedFilter, waysOut, decadesIn, EMPTY_FILTERS, EXTRAS, SORTS } from "../src/logic/filter.js";

const f = (over) => ({ ...EMPTY_FILTERS, ...over });
const fame = new Map(CATALOG.map((m, i) => [m.id, i]));
const titles = (list) => list.map((m) => m.title);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Asks again every 20 ms until ok() is true (up to 5 seconds), instead of one fixed wait:
// GitHub's 2-core test machine is sometimes slower than a fixed wait, and the test failed at random.
const until = async (ok) => { for (const end = Date.now() + 5000; Date.now() < end && !ok(); await wait(20)); return ok(); };
const DECADES = decadesIn(CATALOG);

// ---- quick picks and sort ---------------------------------------------------------------
test("Quick picks: Under 90 minutes, Over 2½ hours and New releases, alone and combined", () => {
  const quick = filterMovies(CATALOG, { filters: f({ extras: ["quick"] }), fame });
  assert.ok(quick.length > 50 && quick.every((m) => m.runtime > 0 && m.runtime < 90));
  const long = filterMovies(CATALOG, { filters: f({ extras: ["long"] }), fame });
  assert.ok(long.length > 50 && long.every((m) => m.runtime >= 150));
  assert.ok(!isQuick({ runtime: 90 }) && !isQuick({ runtime: null }) && isQuick({ runtime: 89 }));
  assert.ok(isLong({ runtime: 150 }) && !isLong({ runtime: 149 }) && !isLong({ runtime: null }), "no runtime on file is never 'long'");
  assert.equal(filterMovies(CATALOG, { filters: f({ extras: ["quick", "long"] }), fame }).length, 0, "nothing is both");
  assert.ok(isFresh({ year: 2026 }, 2026) && isFresh({ year: 2025 }, 2026) && !isFresh({ year: 2024 }, 2026) && !isFresh({ year: null }, 2026));
  const year = new Date().getFullYear();
  const fresh = filterMovies(CATALOG, { filters: f({ extras: ["fresh"], genres: ["Horror"] }), fame });
  assert.ok(fresh.every((m) => m.year >= year - 1 && m.genres.includes("Horror")));
  assert.equal(activeCount(f({ extras: ["quick", "fresh"] })), 2);
  for (const k of ["fresh", "quick", "short", "long", "gems"]) assert.ok(EXTRAS[k], `${k} has a name`);
});

test("Sorting: Longest puts the longest first and unknown runtimes last", () => {
  assert.equal(SORTS.longest, "Longest");
  const movies = [{ id: "a", title: "A", runtime: 90, genres: [] }, { id: "b", title: "B", runtime: null, genres: [] }, { id: "c", title: "C", runtime: 200, genres: [] }];
  assert.deepEqual(titles(filterMovies(movies, { sort: "longest" })), ["C", "A", "B"]);
});

// ---- typing -----------------------------------------------------------------------------
test("Search: sequel numbers and '&' can be typed either way", () => {
  assert.equal(otherSpelling("rocky ii"), "rocky 2");
  assert.equal(otherSpelling("rocky v"), "rocky 5");
  assert.equal(otherSpelling("fast & furious"), "fast and furious");
  assert.equal(otherSpelling("v for vendetta"), "v for vendetta", "a V that starts the title is a letter");
  assert.equal(otherSpelling("x-men"), "x-men");
  assert.equal(searchMovies(CATALOG, "rocky 2")[0].title, "Rocky II");
  assert.equal(searchMovies(CATALOG, "rocky ii")[0].title, "Rocky II", "the poster's spelling still wins");
  assert.equal(searchMovies(CATALOG, "godfather part 2")[0].title, "The Godfather Part II");
  assert.equal(searchMovies(CATALOG, "mission impossible 3")[0].title, "Mission: Impossible III");
  assert.equal(searchMovies(CATALOG, "fast and furious")[0].title, "Fast & Furious");
  assert.equal(searchMovies(CATALOG, "fast & furious")[0].title, "Fast & Furious");
  assert.equal(searchMovies(CATALOG, "toy story 2")[0].title, "Toy Story 2");
});

test("Search: a match that starts a word beats one buried inside a word", () => {
  const movies = [
    { id: "1", title: "Party Down", year: 2020, genres: [], director: "", cast: [] },
    { id: "2", title: "The Art of Racing", year: 2000, genres: [], director: "", cast: [] },
  ];
  assert.deepEqual(titles(searchMovies(movies, "art")), ["The Art of Racing", "Party Down"]);
});

test("Typed a genre or a decade: the filter is offered, and only real ones", () => {
  assert.deepEqual(typedFilter("horror", GENRES, DECADES), { kind: "genre", value: "Horror" });
  assert.deepEqual(typedFilter(" Sci Fi ", GENRES, DECADES), { kind: "genre", value: "Sci-Fi" });
  assert.deepEqual(typedFilter("westerns", GENRES, DECADES), { kind: "genre", value: "Western" });
  assert.deepEqual(typedFilter("90s", GENRES, DECADES), { kind: "decade", value: "1990s" });
  assert.deepEqual(typedFilter("the 1980s", GENRES, DECADES), { kind: "decade", value: "1980s" });
  assert.deepEqual(typedFilter("10s", GENRES, DECADES), { kind: "decade", value: "2010s" });
  assert.equal(typedFilter("1990", GENRES, DECADES), null, "a year is a search, not a decade");
  assert.equal(typedFilter("1790s", GENRES, DECADES), null, "no movies from then");
  assert.equal(typedFilter("horror movies", GENRES, DECADES), null);
  assert.equal(typedFilter("", GENRES, DECADES), null);
});

test("Ways out: says which single filter to take off, most movies first", () => {
  // 1990s + New releases can never both fit, whatever movies the catalog gains (the movie bot adds new ones).
  const filters = f({ genres: ["Western"], decades: ["1990s"], extras: ["fresh"] });
  assert.equal(filterMovies(CATALOG, { filters, fame }).length, 0, "this mix fits nothing");
  const out = waysOut(CATALOG, { filters, fame });
  assert.ok(out.length >= 1 && out.length <= 3);
  for (const w of out) assert.ok(w.n > 0 && w.label);
  assert.deepEqual(out.map((w) => w.n), out.map((w) => w.n).sort((a, b) => b - a));
  const without = { ...filters, extras: [] };
  assert.equal(out.find((w) => w.value === "fresh").n, filterMovies(CATALOG, { filters: without, fame }).length, "the number is true");
  assert.deepEqual(waysOut(CATALOG, { filters: f({ genres: ["Western"] }), fame }), [], "1 filter: nothing to choose between");
});

// ---- the real page ----------------------------------------------------------------------
function fakeClaude() {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries: {} } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: "Titus" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page({ recent } = {}) {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#search", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.claude = fakeClaude(); if (recent) w.localStorage.setItem("moviemarkey:recent-searches", JSON.stringify(recent)); } });
  const { window } = dom;
  const doc = window.document;
  await until(() => doc.querySelector("#q") && doc.querySelector("#view .results, #view .bydecade, #view section"));
  const $ = (sel) => doc.querySelector(`#view ${sel}`);
  const type = async (text) => {
    const el = doc.querySelector("#q");
    el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true }));
    await wait(160);
  };
  const tap = async (sel) => { $(sel).click(); await wait(60); };
  const key = async (sel, k) => { $(sel).dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); await wait(160); };
  return { window, doc, errors, $, type, tap, key };
}


test("Search page: typing a genre offers the filter, and one tap swaps the word for it", async () => {
  const p = await page();
  await p.type("horror");
  assert.match(p.$(".shint").textContent, /Looking for the genre\?\s*Show all Horror movies/);
  await p.tap('.shint [data-s="typed-genre"]');
  await wait(120);
  assert.equal(p.doc.querySelector("#q").value, "", "the box is emptied");
  assert.deepEqual([...p.doc.querySelectorAll("#view .fchips.active .chip")].map((c) => c.textContent), ["Horror ✕"]);
  assert.equal(p.$(".shint"), null);

  await p.type("90s");
  assert.match(p.$(".shint").textContent, /Show movies from the 1990s/);
  await p.tap('.shint [data-s="typed-decade"]');
  await wait(120);
  assert.deepEqual([...p.doc.querySelectorAll("#view .fchips.active .chip")].map((c) => c.textContent), ["Horror ✕", "1990s ✕"]);
  assert.match(p.$(".results .count").textContent, /^[\d,]+ movies$/);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: browse has See all on Newest and Browse by decade", async () => {
  const p = await page();
  assert.ok(p.$('.bydecade [data-s="decade"][data-v="1990s"]'));
  await p.tap('.bydecade [data-s="decade"][data-v="1990s"]');
  assert.deepEqual([...p.doc.querySelectorAll("#view .fchips.active .chip")].map((c) => c.textContent), ["1990s ✕"]);
  assert.equal(p.$(".bydecade"), null, "results take the place of the browse rows");
  await p.tap('.fchips.active [data-v="1990s"]');
  await p.tap('[data-s="see-newest"]');
  assert.deepEqual([...p.doc.querySelectorAll("#view .fchips.active .chip")].map((c) => c.textContent), ["Not seen ✕"]);
  assert.equal(p.$("#search-sort").value, "newest");
  assert.match(p.$(".results .showing").textContent, /^Showing 48 of [\d,]+$/);
  assert.equal(p.$('#search-sort option[value="guess"]'), null, "Markey's guess isn't offered before Markey has guesses");
  assert.ok(p.$('#search-sort option[value="longest"]'));
  assert.equal(p.$(".ftools .sortl").textContent, "Sort by");
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: Surprise me opens one of the results, and a filter dead end names the way out", async () => {
  const p = await page();
  await p.type("batman");
  await until(() => p.$(".results .lucky"));
  const lucky = p.$(".results .lucky");
  assert.ok(lucky, "Surprise me shows with 5 or more results");
  const all = searchMovies(CATALOG, "batman", 500).map((m) => m.id);
  assert.ok(all.includes(lucky.dataset.open), "it opens one of these results");
  await p.type("zzzzqqq");
  await until(() => p.$('.results .empty [data-s="q-clear"]'));
  assert.equal(p.$(".results .lucky"), null);
  assert.ok(p.$('.results .empty [data-s="q-clear"]'), "nothing found: Clear search is offered");
  await p.tap('.results .empty [data-s="q-clear"]');
  await until(() => p.doc.querySelector("#q").value === "");
  assert.equal(p.doc.querySelector("#q").value, "");

  await p.tap('[data-action="filters-toggle"]');
  await until(() => p.$(".fpanel"));
  assert.equal(p.$(".fpanel h3 .fcount"), null, "no counts in the headings while nothing is picked");
  await p.tap('.fpanel [data-fgenre="Western"]');
  await p.tap('.fpanel [data-s="extra"][data-v="quick"]');
  await p.tap('.fpanel [data-s="extra"][data-v="long"]');
  assert.equal([...p.doc.querySelectorAll("#view .fpanel h3 .fcount")].map((b) => b.textContent).join(), "1,2", "Genres 1, Quick picks 2");
  await p.key(".fpanel", "Escape");
  await until(() => !p.$(".fpanel") && p.doc.querySelector("#view .wayout .btn"));
  assert.equal(p.$(".fpanel"), null, "Esc closes Filters");
  const outs = [...p.doc.querySelectorAll("#view .wayout .btn")];
  assert.ok(outs.length >= 1, "ways out are offered");
  assert.match(outs[0].textContent, /^Without .+: [\d,]+ movies?$/);
  outs[0].click();
  await until(() => p.$(".grid.cards"));
  assert.match(p.$(".results .count").textContent, /^[\d,]+ movies?$/);
  assert.ok(p.$(".grid.cards"), "taking that one off brings movies back");
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: Down arrow jumps from the box into the results, and the box doesn't autocorrect", async () => {
  const p = await page();
  const q = p.doc.querySelector("#q");
  assert.equal(q.getAttribute("autocorrect"), "off");
  assert.equal(q.getAttribute("autocapitalize"), "off");
  assert.equal(q.getAttribute("maxlength"), "80");
  await p.type("alien");
  await p.key("#q", "ArrowDown");
  assert.notEqual(p.doc.activeElement.id, "q");
  assert.ok(p.doc.activeElement.closest("[data-open]"), "the cursor is on a result");
  assert.deepEqual(p.errors, []);
  p.window.close();
});
