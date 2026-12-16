// The Search upgrades: "Under 2 hours" and "Hidden gems" filters (NOD-405), typo-friendly
// "Did you mean" (NOD-403), punctuation-free search, the Shortest sort, the ✕ and Esc in
// the search box, forgetting one recent search, and the Filters panel's live count.
// The logic is tested on its own, then the real built page (dist/site/index.html) is used the
// way a person would.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { searchMovies, didYouMean, oneSlipApart } from "../../src/logic/catalog.js";
import { filterMovies, matches, activeCount, isGem, isShort, runtimeText, closestPerson, peopleIndex, EMPTY_FILTERS, SHORT_UNDER_MIN } from "../../src/logic/filter.js";
import { moreRows, GEM_FROM, GEM_TO } from "../../src/logic/for-you/rows.js";
import { testPage, homeReady, redrawn } from "../built-page.js";
import { pause, timeoutForFakes, until } from "../wait.js";

const f = (over) => ({ ...EMPTY_FILTERS, ...over });
const fame = new Map(CATALOG.map((m, i) => [m.id, i]));
const titles = (list) => list.map((m) => m.title);

// ---- filters (NOD-405) ------------------------------------------------------------------
test("Under 2 hours: only movies with a runtime under 120 minutes, alone and with other filters", () => {
  assert.equal(SHORT_UNDER_MIN, 120);
  const short = filterMovies(CATALOG, { filters: f({ extras: ["short"] }), fame });
  assert.ok(short.length > 100);
  assert.ok(short.every((m) => m.runtime > 0 && m.runtime < 120));
  assert.ok(!isShort({ runtime: 120 }) && !isShort({ runtime: null }) && isShort({ runtime: 119 }), "2 hours exactly, or no runtime on file, is out");
  const both = filterMovies(CATALOG, { filters: f({ extras: ["short"], genres: ["Horror"], decades: ["1980s"] }), fame });
  assert.ok(both.length > 0 && both.length < short.length);
  assert.ok(both.every((m) => m.runtime < 120 && m.genres.includes("Horror") && m.year >= 1980 && m.year < 1990));
  assert.equal(activeCount(f({ extras: ["short", "gems"] })), 2, "each one counts on the Filters button");
});

test("Hidden gems: the same movies Home's row can pick from, alone and combined", () => {
  const gems = filterMovies(CATALOG, { filters: f({ extras: ["gems"] }), fame });
  // Every movie in the gem places, minus the ones TMDB's voters rate below 7 (NOD-414).
  assert.equal(gems.length, CATALOG.filter((m) => isGem(m, fame)).length);
  assert.ok(gems.length > 300 && gems.length <= GEM_TO - GEM_FROM, `${gems.length} gems`);
  assert.ok(gems.every((m) => fame.get(m.id) >= GEM_FROM && fame.get(m.id) < GEM_TO));
  // Home's "Hidden gems for you" row only ever holds movies this filter would show.
  // (It looks at the top of your ranked list, so hand it a list that straddles the gem line.)
  const ranked = CATALOG.slice(GEM_FROM - 50, GEM_FROM + 150).map((movie) => ({ movie }));
  const row = moreRows({ ranked, fame }).find((r) => r.key === "gems");
  assert.ok(row && row.items.every((r) => isGem(r.movie, fame)), "Home and Search agree");
  assert.ok(!isGem({ id: "someone-added-this" }, fame), "a movie a person added has no place in the order");
  const both = filterMovies(CATALOG, { filters: f({ extras: ["gems", "short"] }), fame });
  assert.ok(both.length > 0 && both.every((m) => isGem(m, fame) && isShort(m)));
  assert.ok(matches(CATALOG[0], EMPTY_FILTERS, {}, fame), "no extras picked: everything still fits");
});

// ---- typo-friendly search (NOD-403) -----------------------------------------------------
test("Did you mean: one wrong, missing, extra or swapped letter still finds the movie", () => {
  assert.ok(oneSlipApart("incepton", "inception") && oneSlipApart("inceptoin", "inception"));
  assert.ok(oneSlipApart("inxeption", "inception") && oneSlipApart("innception", "inception"));
  assert.ok(!oneSlipApart("incptn", "inception") && !oneSlipApart("alien", "aliens2"));
  for (const [typo, title] of [["incepton", "Inception"], ["inceptoin", "Inception"], ["intersteller", "Interstellar"],
    ["pulp ficton", "Pulp Fiction"], ["jurasic park", "Jurassic Park"], ["the gdfather", "The Godfather"], ["teh matrix", "The Matrix"]]) {
    assert.deepEqual(titles(searchMovies(CATALOG, typo)), [], `"${typo}" finds nothing exactly`);
    assert.equal(didYouMean(CATALOG, typo)[0].title, title, `"${typo}" suggests ${title}`);
  }
  assert.deepEqual(didYouMean(CATALOG, "xqzvw"), [], "nonsense suggests nothing");
  assert.deepEqual(didYouMean(CATALOG, "cat"), [], "a 3-letter word must be typed right");
});

test("Did you mean: fast enough to run while typing, with every movie", () => {
  searchMovies(CATALOG, "warm up"); // the first search cleans up every movie's text once
  const start = performance.now();
  for (const q of ["incepton", "the gdfather", "jurasic park", "xqzvw", "intersteller"]) { searchMovies(CATALOG, q); didYouMean(CATALOG, q); }
  const each = (performance.now() - start) / 5;
  assert.ok(each < 100, `a tenth of a second per search at most, took ${each.toFixed(1)} ms`);
});

test("Search: punctuation in a title doesn't have to be typed, and exact matches still come first", () => {
  assert.equal(searchMovies(CATALOG, "spiderman")[0].title, "Spider-Man");
  assert.equal(searchMovies(CATALOG, "wall e")[0].title, "WALL·E");
  assert.equal(searchMovies(CATALOG, "Se7en")[0].title, "Se7en");
  assert.equal(searchMovies(CATALOG, "Inception")[0].title, "Inception");
  assert.equal(searchMovies(CATALOG, "Heat")[0].title, "Heat");
});

// ---- sorting and small helpers ----------------------------------------------------------
test("Sorting: Shortest puts unknown runtimes last, and Title files 'The Matrix' under M", () => {
  const short = filterMovies(CATALOG, { sort: "shortest" });
  const known = short.filter((m) => m.runtime > 0);
  assert.ok(short[0].runtime > 0 && short[0].runtime <= short[1].runtime);
  assert.deepEqual(short.slice(0, known.length), known, "every movie with a runtime comes before the ones without");
  const list = [{ title: "The Matrix", genres: [] }, { title: "Alien", genres: [] }, { title: "A Quiet Place", genres: [] }, { title: "Zodiac", genres: [] }, { title: "An Education", genres: [] }];
  assert.deepEqual(titles(filterMovies(list, { sort: "title" })), ["Alien", "An Education", "The Matrix", "A Quiet Place", "Zodiac"]);
  assert.equal(runtimeText(112), "1h 52m");
  assert.equal(runtimeText(120), "2h");
  assert.equal(runtimeText(45), "45m");
  assert.equal(runtimeText(null), "");
});

test("Filters name box: Enter picks the closest name, exact first, and needs 3 letters", () => {
  const people = peopleIndex(CATALOG);
  assert.equal(closestPerson(people, "brad pit").name, "Brad Pitt");
  assert.equal(closestPerson(people, "christopher nolan").name, "Christopher Nolan");
  assert.equal(closestPerson(people, "br"), null);
  assert.equal(closestPerson(people, "zzzzzz"), null);
});

// ---- the real page ----------------------------------------------------------------------
function fakeDb() {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries: {} } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: "Titus" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page({ recent } = {}) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#search", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(); if (recent) w.localStorage.setItem("moviemarkey:recent-searches", JSON.stringify(recent)); } });
  const { window } = dom;
  const doc = window.document;
  await homeReady(doc, "#q");
  const $ = (sel) => doc.querySelector(`#view ${sel}`);
  const type = (text) => redrawn(doc, () => {
    const el = doc.querySelector("#q");
    el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const tap = (sel) => redrawn(doc, () => $(sel).click());
  const key = (sel, k) => redrawn(doc, () => $(sel).dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  return { window, doc, errors, $, type, tap, key };
}

test("Search page: the two new filters work from the panel, show as chips, and come off again", async () => {
  const p = await page();
  await p.tap('[data-action="filters-toggle"]');
  assert.equal(p.$(".fpanel [data-gmode]"), null, "Any/All stays hidden until 2 genres are picked");
  await p.tap('.fpanel [data-s="extra"][data-v="short"]');
  assert.equal(p.$('.fpanel [data-v="short"]').getAttribute("aria-pressed"), "true");
  const shortCount = p.$(".results .count").textContent;
  assert.match(shortCount, /^[\d,]+ movies$/);
  assert.match(shortCount, /,/, "big numbers get a comma");
  assert.equal(p.$('.fpanel .btns [data-action="filters-toggle"]').textContent, `Show ${shortCount}`, "the closing button says how many fit");
  await p.tap('.fpanel [data-s="extra"][data-v="gems"]');
  assert.notEqual(p.$(".results .count").textContent, shortCount, "adding Hidden gems narrows it");
  assert.match(p.$('[data-action="filters-toggle"]').getAttribute("aria-label"), /Filters, 2 on/);
  assert.ok(p.$(".fpanel .btns [data-action='filters-clear']"), "Clear all is in the panel");

  await p.tap('.fpanel .btns [data-action="filters-toggle"]');
  const chips = [...p.doc.querySelectorAll("#view .fchips.active .chip")].map((c) => c.textContent);
  assert.deepEqual(chips, ["Under 2 hours ✕", "Hidden gems ✕"]);
  assert.match(p.$(".grid.cards .card, .grid.cards [data-open]").closest(".grid").textContent, /\d+h( \d+m)?|\d+m/, "cards show the runtime while filtering by length");
  await p.tap('.fchips.active [data-v="gems"]');
  assert.equal(p.$(".results .count").textContent, shortCount, "removing the chip brings the movies back");
  await p.tap('.fchips.active [data-v="short"]');
  assert.equal(p.$(".fchips.active"), null);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: a typo gets 'Did you mean', and filters in the way are one tap from gone", async () => {
  const p = await page();
  await p.type("incepton");
  assert.match(p.$(".results .empty").textContent, /Nothing matches “incepton”/);
  assert.match(p.$("#did-you-mean").textContent, /Inception/);

  await p.type("Inception");
  await p.tap('[data-action="filters-toggle"]');
  await p.tap('.fpanel [data-fdecade="1950s"]');
  await p.tap('.fpanel .btns [data-action="filters-toggle"]');
  assert.match(p.$(".results .empty").textContent, /with your filters, but \d+ movies? do(es)? without them/);
  await p.tap('.results .empty [data-action="filters-clear"]');
  assert.match(p.$(".hero.compact .hero-t, .grid.cards").textContent, /Inception/);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: ✕ and Esc empty the box, and the ✕ on a recent search forgets just that one", async () => {
  const p = await page({ recent: ["heat", "alien"] });
  assert.equal(p.$(".qclear"), null, "no ✕ while the box is empty");
  await p.type("Alien");
  await p.tap(".qclear");
  await pause(60);
  assert.equal(p.doc.querySelector("#q").value, "");
  assert.equal(p.doc.activeElement.id, "q", "the cursor stays in the box");
  assert.ok(p.$(".recent"), "back to the empty box, with recent searches");

  await p.type("Heat");
  await p.key("#q", "Escape");
  assert.equal(p.doc.querySelector("#q").value, "", "Esc empties the box");
  // Esc again only moves the cursor out (nothing to redraw).
  p.doc.querySelector("#q").dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await until(() => p.doc.activeElement.id !== "q", { what: "Esc again to leave the box" });
  assert.notEqual(p.doc.activeElement.id, "q", "Esc again leaves it");

  await p.tap('.recent [data-recent-remove="heat"]');
  assert.deepEqual([...p.doc.querySelectorAll("#view .recent [data-recent]")].map((b) => b.textContent), ["alien"]);
  assert.deepEqual(JSON.parse(p.window.localStorage.getItem("moviemarkey:recent-searches")), ["alien"]);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search page: Enter in the Filters name box picks the closest name", async () => {
  const p = await page();
  await p.tap('[data-action="filters-toggle"]');
  p.$("#person-input").value = "brad pit";
  await p.key("#person-input", "Enter");
  assert.match(p.$('.fpanel [data-fremove="person"]').textContent, /Brad Pitt/);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

// One typed letter (Titus's pick, Dec 14, NOD-517): titles and words that START with it.
test("Search: one letter finds titles and words starting with it, title starts first", () => {
  const word = (m) => m.title.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const found = searchMovies(CATALOG, "d", 500);
  assert.ok(found.length > 50);
  assert.ok(found.every((m) => word(m).some((w) => w[0] === "d")), "every one has a word that starts with d");
  const names = titles(searchMovies(CATALOG, "d", 10000));
  assert.ok(names.includes("Dune") && names.includes("The Dark Knight"), "Dune and The Dark Knight are both there");
  assert.ok(!names.includes("Inception"), "a movie with a d only inside a name (Leonardo) or nowhere in its title isn't");
  // Titles that start with it (not counting The, A, An) come before titles with it later on.
  const starts = (m) => { const w = word(m); return w[/^(the|an|a)$/.test(w[0]) && w.length > 1 ? 1 : 0][0] === "d"; };
  const all = searchMovies(CATALOG, "d", 10000);
  const firstLater = all.findIndex((m) => !starts(m));
  assert.ok(firstLater > 0 && all.slice(firstLater).every((m) => !starts(m)), "title starts first, then later words");
  // A title that IS the letter comes first of all.
  assert.equal(searchMovies(CATALOG, "m", 5)[0].title, "M");
  assert.equal(searchMovies(CATALOG, "M", 5)[0].title, "M", "capital or small");
  // Two letters and more work as before: anywhere, with the word swaps.
  assert.ok(searchMovies(CATALOG, "ms peregrine", 5).some((m) => /Miss Peregrine/.test(m.title)), "ms = miss still works");
  assert.ok(searchMovies(CATALOG, "fast & furious", 5).some((m) => /Fast/.test(m.title)), "& = and still works");
  assert.ok(searchMovies(CATALOG, "da", 500).some((m) => !word(m).some((w) => w.startsWith("da"))), "two letters still match inside a name");
});

test("Search: the first letter is quick, with every movie", () => {
  searchMovies(CATALOG, "zz", 5); // every movie's text is got ready once
  const t0 = performance.now();
  for (const q of ["d", "t", "s", "a"]) searchMovies(CATALOG, q, 500);
  assert.ok(performance.now() - t0 < 200, "four first letters in well under a fifth of a second on this machine");
});
