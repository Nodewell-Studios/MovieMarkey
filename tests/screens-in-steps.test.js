// Every screen under 200 ms (NOD-517): Search is drawn a part at a time like Home (NOD-516),
// and the poster shimmer only runs near the screen. As with Home, the rule is that drawing in
// steps must end with exactly what drawing in one go gives. These tests check that, and the
// traps found on the way: a loaded poster being swapped again, the search box being swapped
// under your fingers, parts written for an older letter, one tab's slip switching parts off
// for every tab.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { testPage } from "./built-page.js";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";
import { match } from "../src/ui/parts.js";
import { RULES, createTabParts } from "../src/ui/tab-parts.js";
import { createPosterWatcher } from "../src/ui/near-posters.js";
import { usePosters } from "../src/ui/dom.js";

const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const doc = new RealJSDOM("<!doctype html><body></body>").window.document;
const el = (html) => { const t = doc.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };

// ---- a poster whose picture has arrived is left alone ---------------------------------------
// ui/dom.js writes a poster's classes with gaps ("poster p0   img"); the browser tidies them
// to single spaces when "ploaded" is added, and ui/near-posters.js adds data-near.
const posterCard = (id, mark = false) => `<div class="card"><button class="poster p0   img" data-open="${id}"><img src="${id}.jpg" alt=""></button><button class="mark${mark ? " on" : ""}">Mark it</button></div>`;
const grid = (cards) => `<section class="sec results"><div class="grid cards">${cards.join("")}</div></section>`;

test("match: a poster whose picture arrived (ploaded, data-near) is not swapped for a new one", () => {
  const old = el(grid([posterCard("a"), posterCard("b")]));
  for (const p of old.querySelectorAll(".poster")) { p.classList.add("ploaded"); p.setAttribute("data-near", ""); }
  assert.equal(old.querySelector(".poster").getAttribute("class"), "poster p0 img ploaded", "the browser tidied the gaps");
  const [pa, pb] = old.querySelectorAll(".poster");
  const imgs = [...old.querySelectorAll("img")];
  // The new drawing was written before the pictures landed: no "ploaded", gaps as written.
  assert.equal(match(old, el(grid([posterCard("a"), posterCard("b", true)])), { spent: 0, most: Infinity }, RULES), true);
  assert.deepEqual([...old.querySelectorAll(".poster")], [pa, pb], "both posters are the very same elements");
  assert.deepEqual([...old.querySelectorAll("img")], imgs, "so no picture loads twice");
  assert.ok(pa.classList.contains("ploaded") && pa.hasAttribute("data-near"), "and they keep their marks");
  assert.equal(old.querySelectorAll(".mark.on").length, 1, "while the change itself went in");
});

test("match: a different class is still a change (only ploaded and the gaps are let through)", () => {
  const old = el(`<section><button class="poster p0 img ploaded" data-open="a"></button></section>`);
  const was = old.firstElementChild;
  match(old, el(`<section><button class="poster p1   img" data-open="a"></button></section>`), { spent: 0, most: Infinity }, RULES);
  assert.notEqual(old.firstElementChild, was);
  assert.equal(old.firstElementChild.getAttribute("class"), "poster p1   img");
});

// ---- the search box while you type -------------------------------------------------------
const bar = (q) => `<section class="sbar"><label class="search"><input id="q" type="search" value="${q}">${q ? `<button class="qclear">✕</button>` : ""}</label></section>`;

test("the search box that already shows the typed text is not swapped; one that shows something else is", () => {
  const old = el(bar(""));
  const box = old.querySelector("#q");
  box.value = "dar"; // typed: the live text changes, the HTML's value="" doesn't
  assert.equal(match(old, el(bar("dar")), { spent: 0, most: Infinity }, RULES), true);
  assert.equal(old.querySelector("#q"), box, "same box: the keyboard stays, no letter is lost");
  assert.ok(old.querySelector(".qclear"), "and the clear button arrived beside it");
  // "Clear" was pressed: the drawing wants an empty box, this one still says "dar".
  assert.equal(match(old, el(bar("")), { spent: 0, most: Infinity }, RULES), true);
  assert.notEqual(old.querySelector("#q"), box, "a box showing the wrong text is replaced");
  assert.equal(old.querySelector("#q").value, "");
});

// ---- ui/tab-parts.js: writing a tab's parts ahead of the draw -----------------------------
function tabParts(over = {}) {
  const ui = { tab: "search", q: "", billboard: { at: 0 }, bbPaused: false };
  const ctx = {};
  let asks = 1;
  const wrote = [];
  const tp = createTabParts({
    parts: { search: () => { wrote.push(ui.q); return [{ key: "bar", html: bar(ui.q) }]; }, home: () => [{ key: "a", html: "<section>home</section>" }], ...over },
    ui, getCtx: () => ctx, viewKey: () => `${ui.tab}::`, asks: () => asks, skip: () => false, fresh: () => {},
    dress: (html) => html, wired: () => {}, broke: () => {},
  });
  return { tp, ui, ctx, wrote, ask: () => { asks += 1; } };
}

test("tab parts: a tab's parts are asked for ahead of the draw, and used when nothing changed since", () => {
  const { tp, ui, ctx, wrote } = tabParts();
  assert.equal(tp.stale(), true, "nothing written yet: the app writes them in a step of their own");
  assert.equal(tp.ahead(), 1);
  assert.equal(tp.stale(), false, "written: the draw can go ahead");
  assert.equal(tp.take(ctx, "search::")?.[0].key, "bar", "each part is named after its screen too");
  assert.equal(tp.stale(), true, "used up: the next redraw writes them afresh");
  assert.deepEqual(wrote, [""]);
  ui.tab = "library"; // a tab that isn't drawn in parts has nothing to write ahead
  assert.equal(tp.stale(), false);
});

test("tab parts: parts written for an older letter are never drawn", () => {
  const { tp, ui, ctx } = tabParts();
  ui.q = "d";
  tp.ahead();
  ui.q = "da"; // the next letter lands before the draw (typing doesn't ask for a redraw at once)
  assert.equal(tp.stale(), true, "the app writes them again first");
  assert.equal(tp.take(ctx, "search::"), null, "and a draw that got there first writes its own");
});

test("tab parts: a part that can't be drawn by itself turns parts off for that tab only", () => {
  const { tp, ui } = tabParts({ search: () => [{ key: "two", html: "<p>one</p><p>two</p>" }] });
  const view = doc.createElement("div");
  globalThis.document = doc; // the drawing looks for the cursor on the page (ui/keeping.js)
  try {
    assert.equal(tp.draw(view, tp.of("search")({})), false, "two elements in one part: drawn the plain way instead");
  } finally { delete globalThis.document; }
  assert.equal(tp.of("search"), null, "Search stays on the plain way");
  ui.tab = "home";
  assert.equal(typeof tp.of("home"), "function", "Home is still drawn in parts");
});

// ---- ui/near-posters.js ---------------------------------------------------------------------
test("posters: only one that comes near the screen is marked data-near (and asked for, when it has no picture yet)", async () => {
  const { window } = new JSDOM(`<body>
    <button class="poster img" data-open="near-1"></button>
    <button class="poster img" data-open="far-1"></button>
    <button class="poster img ploaded" data-open="loaded-1"></button>
    <button class="poster" data-open="no-picture-1"></button></body>`);
  const watched = [];
  let report = null;
  window.IntersectionObserver = class {
    constructor(cb) { report = (list) => cb(list, this); }
    observe(target) { watched.push(target.dataset.open); }
    unobserve() {}
    disconnect() {}
  };
  const saved = { window: globalThis.window, document: globalThis.document, IntersectionObserver: globalThis.IntersectionObserver };
  Object.assign(globalThis, { window, document: window.document, IntersectionObserver: window.IntersectionObserver });
  try {
    const asked = [];
    usePosters(new Map([["near-1", "/a.jpg"], ["far-1", "/b.jpg"], ["loaded-1", "/c.jpg"]]));
    const { poster } = await import("../src/ui/dom.js");
    poster({ id: "no-picture-1", title: "No Picture", year: 2001, genres: ["Drama"] }); // drawing it notes that it has no poster yet
    const watch = createPosterWatcher({ ask: (batch) => asked.push(...batch.map((b) => b.id)) });
    watch();
    assert.deepEqual(watched.sort(), ["far-1", "near-1", "no-picture-1"], "a poster whose picture arrived isn't watched");
    const q = (id) => window.document.querySelector(`[data-open="${id}"]`);
    report([{ target: q("near-1"), isIntersecting: true }, { target: q("far-1"), isIntersecting: false }, { target: q("no-picture-1"), isIntersecting: true }]);
    assert.equal(q("near-1").hasAttribute("data-near"), true);
    assert.equal(q("far-1").hasAttribute("data-near"), false, "off the side of its row: it stays still grey");
    await wait(200);
    assert.deepEqual(asked, ["no-picture-1"]);
  } finally {
    Object.assign(globalThis, saved);
    usePosters(null);
  }
});

// ---- the real built page: Search in steps = Search in one go ------------------------------
const DAY = 86400000;
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };
// observer: true = a browser that can do things in steps (a pretend IntersectionObserver that
// calls everything "near" at once); false = everything in one go, as the other page tests run.
async function page({ observer, hash = "search" }) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.map(String).join(" ")));
  const dom = new JSDOM(html, {
    url: `https://moviemarkey.test/#${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const old = Date.now() - 500 * DAY;
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: old + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, entries } }));
      window.localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false }));
      window.setInterval = () => 0;
      window.scrollTo = () => {};
      if (!observer) return;
      window.IntersectionObserver = class {
        constructor(cb) { this.cb = cb; }
        observe(target) { window.setTimeout(() => this.cb([{ target, isIntersecting: true }], this), 0); }
        unobserve() {}
        disconnect() {}
      };
    },
  });
  const d = dom.window.document;
  const settle = async () => {
    for (let last = "", same = 0, end = Date.now() + 60000; Date.now() < end && same < 3; await wait(150)) {
      const now = d.querySelector("#view")?.innerHTML || "";
      same = now && now === last && d.querySelector("#view > :not(.sr)") && !d.querySelector("#view .row[data-later]") ? same + 1 : 0;
      last = now;
    }
  };
  await settle();
  const type = async (text) => {
    const q = d.querySelector("#q");
    q.focus();
    q.value = text;
    q.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    await wait(300);
    await settle();
  };
  return { window: dom.window, doc: d, errors, settle, type };
}
// What a screen shows, part by part: its words and its movies, in order. ("Surprise me" opens
// a movie picked afresh on every draw, so it's left out.)
const shown = (d) => [...d.querySelectorAll("#view > *")].map((part) => [
  part.tagName, part.className, part.textContent.replace(/\s+/g, " ").trim(),
  [...part.querySelectorAll("[data-open]:not(.lucky)")].map((x) => x.dataset.open).join(","),
]);

test("Search drawn in steps ends up the same Search as drawn in one go", async () => {
  const oneGo = await page({ observer: false });
  const steps = await page({ observer: true });
  assert.ok(steps.doc.querySelector("#q"), "the search box is there");
  assert.ok(steps.doc.querySelectorAll("#view > .shelf").length >= 5, "with its rows");
  assert.equal(steps.doc.querySelectorAll("#view .wait-card").length, 0, "and every row near the screen got its posters");
  assert.deepEqual(shown(steps.doc), shown(oneGo.doc));
  assert.deepEqual(steps.errors, []);
  assert.deepEqual(oneGo.errors, []);
});

test("Typing in Search in steps: same results as in one go, and the box you type in is never swapped", async () => {
  const oneGo = await page({ observer: false });
  const steps = await page({ observer: true });
  const box = steps.doc.querySelector("#q");
  for (const text of ["d", "da", "dark"]) {
    await oneGo.type(text);
    await steps.type(text);
    assert.equal(steps.doc.querySelector("#q"), box, `"${text}": still the same box`);
    assert.equal(box.value, text);
    assert.ok(steps.doc.querySelector(".results .card"), `"${text}" found movies`);
    assert.deepEqual(shown(steps.doc), shown(oneGo.doc), `"${text}": the same results`);
  }
  // Clearing the box brings the browse rows back, the same ones.
  await oneGo.type("");
  await steps.type("");
  assert.ok(steps.doc.querySelector("#srow-new"), "the rows are back");
  assert.deepEqual(shown(steps.doc), shown(oneGo.doc));
  assert.deepEqual(steps.errors, []);
});

test("Search's parts: each is one element with its own key, whatever is showing", async () => {
  const { doc: d, type, window } = await page({ observer: false });
  const { searchParts } = await import("../src/ui/views/search.js");
  assert.equal(typeof searchParts, "function");
  const oneEach = () => {
    // On the page each part became exactly one child of the view (plus the hidden page heading).
    const kids = [...d.querySelectorAll("#view > *")].filter((k) => !k.matches("h1.sr"));
    assert.ok(kids.length >= 2);
    assert.equal(new Set(kids).size, kids.length);
    return kids.map((k) => k.className);
  };
  assert.ok(oneEach().includes("sbar"));
  await type("christopher nolan"); // a person's row, a top result and the results
  assert.ok(oneEach().includes("sec results"));
  await type("zzzzqqqq"); // nothing found
  assert.ok(d.querySelector(".results"), "the empty results part is still one part");
  d.querySelector('[data-action="filters-toggle"]').click();
  await wait(200);
  assert.ok(oneEach().includes("fpanel"), "the filters panel is a part of its own");
  window.close();
});
