// The Library tab, laid out like Home and Search: the same poster cards, 48 at a time.
// Tested in the real built page (dist/site/index.html) with a pretend database holding a
// library of 500 watched movies and 60 Marked ones.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { titleKey } from "../../src/logic/library.js";
import { testPage, homeReady, redrawn } from "../built-page.js";
import { pause, until, shown, timeoutForFakes } from "../wait.js";

const WATCHED = CATALOG.slice(0, 500);
const MARKED = CATALOG.slice(500, 560);
const RATINGS = [4, 3.5, 5, 2.5, 4.5, 3];
const REVIEWED = WATCHED[499].id; // the newest watched movie, so it's on the first page

function library() {
  const entries = {};
  WATCHED.forEach((m, i) => { entries[m.id] = { s: "watched", r: RATINGS[i % RATINGS.length], at: 1000 + i }; });
  MARKED.forEach((m, i) => { entries[m.id] = { s: "want", at: 5000 + i }; });
  return entries;
}

function fakeDb(entries) {
  const rows = {
    people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }],
    "people/u_me/reviews": [{ id: REVIEWED, data: { text: "Loved it.", at: 9 } }],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(entries = library()) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#library", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries); } });
  await homeReady(dom.window.document, "#view .lbar, #view .lib-empty");
  return { window: dom.window, doc: dom.window.document, errors };
}
const cards = (doc) => [...doc.querySelectorAll("#view .grid.cards .card")];
const firstId = (doc) => cards(doc)[0].querySelector(".poster").dataset.open;
const sortBy = async (window, value) => {
  const sel = window.document.querySelector("#lib-sort");
  sel.value = value;
  sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  await pause(80);
};

test("Library: a library of 500 movies draws 48 Home-style cards, then Show more", async () => {
  const { window, doc, errors } = await page();
  assert.equal(cards(doc).length, 48, "the first page is 48 cards, not all 500");
  assert.equal(doc.querySelectorAll("#view .poster").length, 48, "nothing else draws posters");
  assert.match(doc.querySelector('[data-lib="watched"]').textContent, /500/);
  assert.match(doc.querySelector('[data-lib="want"]').textContent, /60/);

  // Your rating is on every Watched card, and each has a caption like Home and Search.
  for (const c of cards(doc)) {
    assert.match(c.querySelector(".pb")?.textContent || "", /★/, "your stars show on the poster");
    assert.ok(c.querySelector(".cap"), "a caption under the poster");
  }
  // The movie you reviewed carries the pen. Reviews arrive in their own load, which a slow
  // test machine (GitHub) can finish after page()'s fixed half second: give it up to 3 more.
  for (let t = 0; t < 60 && !doc.querySelector("#view .cap .rvd"); t++) await pause(50);
  assert.equal(firstId(doc), REVIEWED, "newest first");
  assert.ok(cards(doc)[0].querySelector(".cap .rvd"), "a reviewed movie shows the pen");
  assert.equal(doc.querySelectorAll("#view .cap .rvd").length, 1, "only reviewed movies show it");

  const more = doc.querySelector('[data-action="lib-more"]');
  assert.match(more.textContent, /452 left/);
  more.click();
  await pause(80);
  assert.equal(cards(doc).length, 96, "Show more adds 48");
  assert.match(doc.querySelector('[data-action="lib-more"]').textContent, /404 left/);
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: sorting still works, and a new order starts back at one page", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector('[data-action="lib-more"]').click();
  await pause(80);
  assert.equal(cards(doc).length, 96);

  await sortBy(window, "rating");
  assert.equal(cards(doc).length, 48, "a new order starts over at 48");
  assert.equal(cards(doc)[0].querySelector(".pb").textContent, "★★★★★", "best rated first");
  assert.ok(cards(doc).every((c) => c.querySelector(".pb").textContent === "★★★★★"), "500 movies hold more than 48 five-star ones");

  await sortBy(window, "title");
  const az = WATCHED.slice().sort((a, b) => titleKey(a.title).localeCompare(titleKey(b.title)) || a.title.localeCompare(b.title));
  assert.equal(cards(doc)[0].querySelector(".poster .pt").textContent, az[0].title, "A to Z");

  await sortBy(window, "year");
  const newest = Math.max(...WATCHED.map((m) => m.year || 0));
  assert.equal(WATCHED.find((m) => m.id === firstId(doc)).year, newest, "newest year first");

  await sortBy(window, "recent");
  assert.equal(firstId(doc), WATCHED[499].id, "most recently added first");

  // Each list keeps its own order: a trip to Marked and back doesn't lose Watched's.
  await sortBy(window, "rating-low");
  // A half star is drawn by the style sheet (ui/dom.js badgeShown), so read the spoken name.
  assert.match(cards(doc)[0].querySelector(".poster").getAttribute("aria-label"), /, 2\.5 stars$/, "lowest rated first");
  doc.querySelector('[data-lib="want"]').click();
  await pause(80);
  assert.equal(doc.querySelector("#lib-sort").value, "recent", "Marked starts on its own order");
  doc.querySelector('[data-lib="watched"]').click();
  await pause(80);
  assert.equal(doc.querySelector("#lib-sort").value, "rating-low", "Watched remembered its order");
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: Marked uses the same cards, with no rating sort and no badge", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector('[data-action="lib-more"]').click();
  await pause(80);
  doc.querySelector('[data-lib="want"]').click();
  await pause(80);
  assert.equal(cards(doc).length, 48, "switching lists starts back at one page");
  assert.equal(firstId(doc), MARKED[59].id, "most recently Marked first");
  assert.equal(doc.querySelectorAll("#view .pb").length, 0, "every card here is Marked, so no badge says so");
  assert.equal(doc.querySelector('#lib-sort option[value="rating"]'), null, "you can't sort unwatched movies by your rating");
  assert.match(doc.querySelector('[data-action="lib-more"]').textContent, /12 left/);
  doc.querySelector('[data-action="lib-more"]').click();
  await pause(80);
  assert.equal(cards(doc).length, 60);
  assert.equal(doc.querySelector('[data-action="lib-more"]'), null, "no button once everything shows");
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: an empty list has Markey pointing you to Search", async () => {
  const { window, doc, errors } = await page({});
  assert.equal(cards(doc).length, 0);
  assert.ok(doc.querySelector("#view .lib-empty .markey"), "Markey says it's empty");
  assert.match(doc.querySelector("#view .lib-empty").textContent, /Nothing here yet/);
  assert.equal(doc.querySelector("#view .lib-empty a.btn").getAttribute("href"), "#search");
  assert.equal(doc.querySelector("#lib-sort"), null, "nothing to sort");
  assert.deepEqual(errors, []);
  window.close();
});

const type = (window, text) => redrawn(window.document, () => {
  const box = window.document.querySelector("#lib-q");
  box.value = text;
  box.dispatchEvent(new window.Event("input", { bubbles: true }));
});

test("Library: the find box and quick filters narrow the list, and Show all brings it back", async () => {
  const { window, doc, errors } = await page();
  const target = WATCHED[10];
  await type(window, target.title);
  assert.ok(cards(doc).length >= 1 && cards(doc).length < 48, "only matches show");
  assert.ok(cards(doc).some((c) => c.querySelector(".poster").dataset.open === target.id));
  assert.match(doc.querySelector(".lib-count").textContent, /of 500 movies/);

  await type(window, "zzzz no such movie");
  assert.equal(cards(doc).length, 0);
  assert.match(doc.querySelector(".lib-empty").textContent, /No movie in your Watched list matches/);
  doc.querySelector("[data-lib-reset]").click();
  await pause(80);
  assert.equal(cards(doc).length, 48, "Show all clears the find box");
  assert.equal(doc.querySelector("#lib-q").value, "");

  // Loved = 4.5 stars and up. Reviewed = the one movie with a review.
  doc.querySelector('[data-libf="loved"]').click();
  await pause(80);
  assert.ok(cards(doc).every((c) => /, (4\.5|5) stars$/.test(c.querySelector(".poster").getAttribute("aria-label"))), "only 4.5 and 5 star movies");
  doc.querySelector('[data-libf="reviewed"]').click();
  await pause(80);
  assert.equal(cards(doc).length, 1);
  assert.equal(firstId(doc), REVIEWED);
  assert.equal(doc.querySelector('[data-libf="unrated"]'), null, "a filter with nothing in it isn't offered");
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: Did you watch it? asks about old Marked movies, and a star moves one to Watched", async () => {
  const entries = library();
  const now = Date.now();
  // Three Marked long ago, the rest Marked just now.
  MARKED.forEach((m, i) => { entries[m.id].at = i < 3 ? now - (30 + i) * 86400000 : now - i; });
  const { window, doc, errors } = await page(entries);
  assert.equal(doc.querySelector(".ci"), null, "nothing is asked on Watched");
  doc.querySelector('[data-lib="want"]').click();
  await pause(80);
  const asked = () => [...doc.querySelectorAll(".ci-card .poster")].map((p) => p.dataset.open);
  assert.deepEqual(asked(), [MARKED[2].id, MARKED[1].id, MARKED[0].id], "the longest-waiting first");
  assert.match(doc.querySelector(".ci-card").textContent, /Marked 4 weeks ago/);

  doc.querySelector(`[data-ci-skip="${MARKED[2].id}"]`).click();
  await pause(80);
  assert.deepEqual(asked(), [MARKED[1].id, MARKED[0].id], "Not yet takes it out of the row");
  assert.match(doc.querySelector('[data-lib="want"]').textContent, /60/, "and it stays Marked");

  doc.querySelector(`.ci-card [data-rate="4"][data-id="${MARKED[1].id}"]`).click();
  await pause(80);
  assert.deepEqual(asked(), [MARKED[0].id]);
  assert.match(doc.querySelector('[data-lib="want"]').textContent, /59/, "rated, so it left Marked");
  assert.match(doc.querySelector('[data-lib="watched"]').textContent, /501/);
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: arrow keys switch lists, Show more moves the cursor to the new cards, Esc closes Pick for tonight", async () => {
  const { window, doc, errors } = await page();
  const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  assert.equal(doc.querySelector("#lib-panel").getAttribute("aria-labelledby"), "lib-tab-watched");
  doc.querySelector("#lib-tab-watched").focus();
  key(doc.querySelector("#lib-tab-watched"), "ArrowRight");
  await until(() => doc.querySelector("#lib-tab-want").getAttribute("aria-selected") === "true" && doc.activeElement.id === "lib-tab-want", { what: "the Marked tab picked, with the cursor" });
  assert.equal(doc.querySelector("#lib-tab-want").getAttribute("aria-selected"), "true");
  assert.equal(doc.activeElement.id, "lib-tab-want", "the cursor follows the tab");
  key(doc.activeElement, "ArrowLeft");
  await until(() => doc.querySelector("#lib-tab-watched").getAttribute("aria-selected") === "true" && doc.activeElement.id === "lib-tab-watched", { what: "the Watched tab picked, with the cursor" });
  assert.equal(doc.querySelector("#lib-tab-watched").getAttribute("aria-selected"), "true");

  doc.querySelector("#lib-more").click();
  await until(() => cards(doc).length > 48 && doc.activeElement === cards(doc)[48].querySelector(".poster"), { what: "the next posters, the cursor on the first" });
  assert.equal(doc.activeElement, cards(doc)[48].querySelector(".poster"), "the first new poster has the cursor");
  assert.match(doc.querySelector(".lib-count").textContent, /Showing 96 of 500/);
  assert.ok(doc.querySelector("[data-lib-top]"), "Back to top shows once the list is long");

  doc.querySelector("#tn-open").click();
  await shown(doc, ".tn");
  key(doc.body, "Escape");
  await until(() => !doc.querySelector(".tn") && doc.activeElement.id === "tn-open", { what: "Pick for tonight to close and the cursor to go back" });
  assert.equal(doc.querySelector(".tn"), null, "Esc closes it");
  assert.equal(doc.activeElement.id, "tn-open", "and the cursor goes back to the button");
  assert.deepEqual(errors, []);
  window.close();
});
