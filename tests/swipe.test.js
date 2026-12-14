// Swipe mode (NOD-429): the deck and drag math (logic/swipe.js), then the real built page
// driven with the keyboard.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../src/data/movies.js";
import { recommend } from "../src/logic/recommend.js";
import { buildDeck, swipeDirection, stampStrength, tally, tallyText, decidedElsewhere, ROUND, KNOWN_TOP, KNOWN_EVERY, ACTIONS } from "../src/logic/swipe.js";
import { GEM_FROM, GEM_TO } from "../src/logic/rows.js";

const places = new Map(CATALOG.map((m, i) => [m.id, i]));
const place = (id) => places.get(id);
const someEntries = () => {
  const entries = {};
  CATALOG.slice(0, 40).forEach((m, i) => { if (i % 2 === 0) entries[m.id] = { s: "watched", r: [5, 4, 4.5, 3, 2][i % 5], at: 1000 + i }; });
  return entries;
};
const rankedFor = (entries, hidden = {}) => recommend({ myEntries: entries, movies: CATALOG, limit: Infinity, hidden });

test("swipe deck: one round of cards, no repeats, never a movie you've already decided on", () => {
  const entries = someEntries();
  const hidden = { [CATALOG[1].id]: 1 };
  const deck = buildDeck({ ranked: rankedFor(entries, hidden), place, hidden });
  assert.equal(deck.length, ROUND);
  assert.equal(new Set(deck.map((c) => c.movie.id)).size, ROUND, "no movie twice");
  for (const c of deck) {
    assert.equal(entries[c.movie.id], undefined, `${c.movie.id} isn't watched or Marked`);
    assert.equal(hidden[c.movie.id], undefined);
  }
});

test("swipe deck: For you mixes Markey's picks with well-known movies to rate", () => {
  const deck = buildDeck({ ranked: rankedFor(someEntries()), place });
  const known = deck.filter((c) => c.kind === "known");
  assert.equal(known.length, Math.floor(ROUND / KNOWN_EVERY));
  for (const c of known) assert.ok(place(c.movie.id) < KNOWN_TOP, `${c.movie.title} is a famous one`);
  deck.forEach((c, i) => assert.equal(c.kind, (i + 1) % KNOWN_EVERY === 0 ? "known" : "pick", `card ${i + 1}`));
  assert.ok(deck[0].score >= deck.filter((c) => c.kind === "pick").at(-1).score, "the best guesses come first");
});

test("swipe deck: with no ratings yet every card is a well-known one, since there are no real guesses", () => {
  const deck = buildDeck({ ranked: rankedFor({}), place, personal: false });
  assert.equal(deck.length, ROUND);
  for (const c of deck) { assert.equal(c.kind, "known"); assert.ok(place(c.movie.id) < KNOWN_TOP); }
});

test("swipe deck: Well known, Hidden gems and one genre each keep their promise", () => {
  const ranked = rankedFor(someEntries());
  for (const c of buildDeck({ ranked, place, deck: "famous" })) assert.ok(place(c.movie.id) < KNOWN_TOP);
  const gems = buildDeck({ ranked, place, deck: "gems" });
  assert.equal(gems.length, ROUND);
  for (const c of gems) { assert.equal(c.kind, "gem"); assert.ok(place(c.movie.id) >= GEM_FROM && place(c.movie.id) < GEM_TO); }
  for (const kind of ["mix", "famous", "gems"]) {
    const horror = buildDeck({ ranked, place, deck: kind, genre: "Horror" });
    assert.ok(horror.length > 0);
    for (const c of horror) assert.ok(c.movie.genres.includes("Horror"), `${kind}: ${c.movie.title} is Horror`);
  }
  assert.deepEqual(buildDeck({ ranked, place, genre: "No such genre" }), []);
  assert.deepEqual(buildDeck({ ranked: [], place }), []);
});

test("swipe deck: skipped movies stay away until nothing else is left", () => {
  const ranked = rankedFor(someEntries());
  const first = buildDeck({ ranked, place });
  const skipped = new Set(first.map((c) => c.movie.id));
  const second = buildDeck({ ranked, place, skipped });
  for (const c of second) assert.ok(!skipped.has(c.movie.id), "a new round is all new movies");
  const few = ranked.slice(0, 5);
  const again = buildDeck({ ranked: few, place, skipped: new Set(few.map((r) => r.movie.id)) });
  assert.equal(again.length, 5, "everything was skipped, so they come back round");
});

test("swipe: a drag counts when it goes far enough or is flicked fast, and says which way", () => {
  const card = { w: 320, h: 480 };
  assert.equal(swipeDirection({ ...card, dx: 120 }), "right");
  assert.equal(swipeDirection({ ...card, dx: -120 }), "left");
  assert.equal(swipeDirection({ ...card, dy: -120 }), "up");
  assert.equal(swipeDirection({ ...card, dy: 120 }), "down");
  assert.equal(swipeDirection({ ...card, dx: 40, dy: 10 }), "", "a small slow drag springs back");
  assert.equal(swipeDirection({ ...card, dx: 40, vx: 0.9 }), "right", "a quick flick needs less distance");
  assert.equal(swipeDirection({ ...card, dx: 40, vx: -0.9 }), "", "flicking back the other way cancels");
  assert.equal(swipeDirection({ ...card, dx: 10, vx: 2 }), "", "a twitch isn't a swipe");
  assert.equal(swipeDirection({ ...card, dx: 100, dy: -130 }), "up", "the bigger direction wins");
  assert.equal(swipeDirection(), "");
  assert.deepEqual(Object.keys(ACTIONS).sort(), ["down", "left", "right", "up"]);
});

test("swipe: only the stamp for the way you're dragging shows, stronger the further you go", () => {
  const card = { w: 320, h: 480 };
  assert.deepEqual(stampStrength({ ...card }), { right: 0, left: 0, up: 0, down: 0 });
  const a = stampStrength({ ...card, dx: 30 });
  const b = stampStrength({ ...card, dx: 60 });
  assert.ok(a.right > 0 && b.right > a.right && a.left === 0 && a.up === 0);
  assert.equal(stampStrength({ ...card, dx: 500 }).right, 1);
  assert.equal(stampStrength({ ...card, dx: -500 }).left, 1);
  assert.equal(stampStrength({ ...card, dy: -500 }).up, 1);
  assert.equal(stampStrength({ ...card, dy: 500 }).down, 1);
});

test("swipe: the round-up counts each decision, and knows what was decided on a movie's own page", () => {
  const t = tally([{ action: "want" }, { action: "want" }, { action: "hide" }, { action: "watched", rating: 4 }, { action: "watched", rating: null }, { action: "skip" }]);
  assert.deepEqual(t, { want: 2, watched: 2, rated: 1, hide: 1, skip: 1, total: 6 });
  assert.equal(tallyText(t), "2 Marked, 2 watched, 1 passed");
  assert.equal(tallyText(tally([{ action: "skip" }])), "", "skips alone are nothing to report");
  assert.deepEqual(decidedElsewhere("a", { a: { s: "watched", r: 4.5 } }), { id: "a", action: "watched", rating: 4.5 });
  assert.deepEqual(decidedElsewhere("a", { a: { s: "want" } }), { id: "a", action: "want", rating: null });
  assert.deepEqual(decidedElsewhere("a", {}, { a: 1 }), { id: "a", action: "hide", rating: null });
  assert.equal(decidedElsewhere("a", { b: { s: "want" } }, {}), null);
});

// ---- the real page ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeClaude(entries, saved) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async (data) => { saved.push(data); }, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(hash = "#home") {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const saved = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.claude = fakeClaude(someEntries(), saved); } });
  await wait(600);
  const { window } = dom;
  const doc = window.document;
  const key = async (k, ms = 400) => {
    (doc.activeElement || doc.body).dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    await wait(ms);
  };
  const top = () => doc.querySelector("#swipe .sw-card.top")?.dataset.swCard;
  const open = () => !doc.getElementById("swipe").hidden;
  const live = () => doc.getElementById("sw-live")?.textContent || "";
  return { window, doc, errors, saved, key, top, open, live };
}

test("Swipe mode: Home has the way in, and it opens over the page with a full deck", async () => {
  const { window, doc, errors, top, open, key } = await page();
  const entry = doc.querySelector("a.sw-entry");
  assert.ok(entry, "the Swipe mode banner is on Home");
  assert.equal(entry.getAttribute("href"), "#swipe");
  assert.equal(open(), false, "closed until you ask for it");
  window.location.hash = "#swipe";
  await wait(300);
  assert.equal(open(), true);
  assert.ok(top(), "a card is on top");
  assert.match(doc.querySelector(".sw-count").textContent, new RegExp(`1\\s*/ ${ROUND}`));
  assert.equal(doc.querySelectorAll("#swipe .sw-card").length, 3, "the next two cards wait underneath");
  assert.ok(doc.getElementById("view").hasAttribute("inert"), "the page behind can't be tabbed into");
  assert.equal(doc.querySelector('nav [data-tab="home"]').getAttribute("aria-current"), "page", "Home stays the tab underneath");
  await key("Escape");
  assert.equal(open(), false);
  assert.equal(doc.getElementById("view").hasAttribute("inert"), false);
  assert.deepEqual(errors, []);
  window.close();
});

test("Swipe mode: right Marks, left hides, up asks for stars, down saves nothing, and Undo takes each back", async () => {
  const { window, doc, errors, saved, key, top, open, live } = await page("#swipe");
  assert.equal(open(), true, "the #swipe address opens it straight away");
  // Saves go out half a second after the last change (a burst of taps is one save).
  // A slow test machine can take longer than 750ms, and another save can land first, so
  // `last(check)` keeps looking (up to 3 more seconds) until the newest save passes the check.
  const last = async (check = () => true) => {
    await wait(750);
    for (let t = 0; t < 60 && !(saved.at(-1) && check(saved.at(-1))); t++) await wait(50);
    return saved.at(-1);
  };

  const a = top();
  await key("ArrowRight");
  assert.equal((await last((x) => x.entries?.[a])).entries[a].s, "want", "right = Marked");
  assert.notEqual(top(), a, "the next card is up");
  assert.match(live(), /^Marked /, "screen readers hear what happened");

  const b = top();
  await key("ArrowLeft");
  assert.ok((await last((x) => x.hidden?.[b])).hidden[b], "left = Not interested");
  assert.equal((await last()).entries[b], undefined);

  const c = top();
  await key("ArrowUp");
  assert.equal(top(), c, "up doesn't move on yet");
  assert.ok(doc.querySelector("#swipe .sw-rate"), "it asks for the stars first");
  assert.equal((await last()).entries[c], undefined, "nothing saved until you answer");
  await key("ArrowRight");
  assert.equal(top(), c, "arrows wait while the stars are up");
  await key("5");
  assert.deepEqual([(await last((x) => x.entries?.[c])).entries[c].s, (await last()).entries[c].r], ["watched", 5], "5 = watched with 5 stars");
  assert.equal(doc.querySelector('nav [data-tab="home"]').getAttribute("aria-current"), "page", "the number never switched tabs");
  assert.equal(window.location.hash, "#swipe");

  const d = top();
  await key("ArrowUp");
  await key("Escape");
  assert.equal(open(), true, "Esc only puts the stars away");
  assert.equal(doc.querySelector("#swipe .sw-rate"), null);
  assert.equal(top(), d);
  await key("ArrowUp");
  doc.querySelector('[data-sw="rate"][data-r="3.5"]').click();
  await wait(400);
  assert.equal((await last((x) => x.entries?.[d]?.r === 3.5)).entries[d].r, 3.5, "half stars work by tap");
  const e = top();
  await key("ArrowUp");
  doc.querySelector('[data-sw="rate-none"]').click();
  await wait(400);
  assert.deepEqual([(await last()).entries[e].s, (await last()).entries[e].r], ["watched", null], "No stars = watched, unrated");

  await wait(750);
  const writes = saved.length;
  const f = top();
  await key("ArrowDown");
  assert.notEqual(top(), f);
  await wait(750);
  assert.equal(saved.length, writes, "Skip saves nothing");
  assert.match(doc.querySelector(".sw-count").textContent, /7\s*\/ 20/);

  await key("z"); // the skip
  assert.equal(top(), f);
  await key("z"); // watched, no stars
  assert.equal(top(), e);
  assert.equal((await last()).entries[e], undefined, "Undo takes it off Watched");
  await key("z");
  await key("z");
  await key("z"); // Not interested
  assert.equal(top(), b);
  assert.equal((await last()).hidden[b], undefined, "Undo un-hides");
  await key("z");
  assert.equal(top(), a);
  assert.equal((await last()).entries[a], undefined, "Undo un-Marks");
  assert.equal(doc.querySelector('[data-sw="undo"]').disabled, true, "nothing left to undo");
  assert.deepEqual(errors, []);
  window.close();
});

test("Swipe mode: a round ends with the round-up, and Keep swiping deals new movies", async () => {
  const { window, doc, errors, key, top } = await page("#swipe");
  const first = top();
  await key("ArrowRight");
  const seen = new Set([first]);
  for (let i = 1; i < ROUND; i++) { seen.add(top()); await key("ArrowDown", 320); }
  assert.equal(seen.size, ROUND);
  assert.equal(top(), undefined);
  const end = doc.querySelector("#swipe .sw-roundup");
  assert.ok(end, "the round-up shows");
  assert.match(end.textContent, /1 on your list/);
  assert.deepEqual([...end.querySelectorAll(".sw-tile b")].map((b) => b.textContent), ["1", "0", "0", String(ROUND - 1)]);
  assert.equal(end.querySelector(".sw-marked .poster").dataset.open, first, "the movie you Marked is shown");
  doc.querySelector('[data-sw="again"]').click();
  await wait(200);
  assert.match(doc.querySelector(".sw-count").textContent, /1\s*\/ 20/);
  for (const c of doc.querySelectorAll("#swipe .sw-card")) assert.ok(!seen.has(c.dataset.swCard), "round 2 is all new");
  assert.deepEqual(errors, []);
  window.close();
});

test("Swipe mode: tapping the poster opens the movie on top, and Marking it there moves the deck on", async () => {
  const { window, doc, errors, saved, key, top, open } = await page("#swipe");
  const a = top();
  doc.querySelector("#swipe .sw-card.top .poster").click();
  await wait(300);
  assert.ok(doc.querySelector("#sheet .sheet"), "the movie page opened");
  await key("ArrowRight");
  assert.equal(top(), a, "arrow keys leave the deck alone while a movie is open");
  doc.querySelector(`#sheet [data-status="want"][data-id="${a}"]`).click();
  // The same slow-machine wait as `last` in the test above: a fixed wait failed on GitHub
  // when an earlier save was still the newest one.
  const newest = async (check) => { await wait(750); for (let t = 0; t < 60 && !(saved.at(-1) && check(saved.at(-1))); t++) await wait(50); return saved.at(-1); };
  assert.equal((await newest((d) => d.entries?.[a]?.s === "want")).entries[a].s, "want");
  await key("Escape");
  assert.equal(doc.querySelector("#sheet .sheet"), null, "Esc closed the movie");
  assert.equal(open(), true, "and swipe mode is still there");
  assert.notEqual(top(), a, "the Marked movie left the deck");
  assert.match(doc.querySelector(".sw-count").textContent, /2\s*\/ 20/);
  await key("z");
  assert.equal(top(), a, "Undo brings it back");
  assert.equal((await newest((d) => !d.entries?.[a])).entries[a], undefined);
  assert.deepEqual(errors, []);
  window.close();
});

test("Swipe mode: the decks and the genre menu change the cards, and S opens it from another tab", async () => {
  const { window, doc, errors, key, top, open } = await page("#library");
  const byId = new Map(CATALOG.map((m) => [m.id, m]));
  assert.equal(open(), false);
  await key("s");
  assert.equal(open(), true, "S opens swipe mode");
  doc.querySelector('[data-sw="deck"][data-deck="gems"]').click();
  await wait(150);
  assert.ok(place(top()) >= GEM_FROM, "Hidden gems deals less famous movies");
  assert.equal(doc.querySelector('[data-deck="gems"]').getAttribute("aria-pressed"), "true");
  const menu = doc.getElementById("sw-genre");
  menu.value = "Horror";
  menu.dispatchEvent(new window.Event("change", { bubbles: true }));
  await wait(150);
  assert.ok(byId.get(top()).genres.includes("Horror"));
  doc.querySelector('[data-sw="close"]').click();
  await wait(300);
  assert.equal(open(), false);
  assert.deepEqual(errors, []);
  window.close();
});

test("Swipe mode: its styles are in the built page, below an open movie", async () => {
  const css = await readFile(new URL("../src/styles/swipe.css", import.meta.url), "utf8");
  // Layers are named in themes.css (--z-pop, --z-sheet...); read the number behind the name.
  const themes = await readFile(new URL("../src/styles/themes.css", import.meta.url), "utf8");
  const layer = (v) => /^\d+$/.test(v) ? Number(v) : Number(themes.match(new RegExp(`${v.slice(4, -1)}:(\\d+)`))[1]);
  const z = (sel, text) => layer(text.match(new RegExp(`${sel}\\{[^}]*z-index:([^;}]+)`))[1]);
  const components = await readFile(new URL("../src/styles/components.css", import.meta.url), "utf8");
  assert.ok(z("\\.swipe", css) < z("\\.sheet-bg", components), "a movie opened from a card shows on top of swipe mode");
  for (const file of ["../dist/index.html", "../dist/v2/index.html"]) {
    assert.ok((await readFile(new URL(file, import.meta.url), "utf8")).includes(".sw-card.top"), `${file} carries swipe.css`);
  }
});
