// Every screen under 200 ms (NOD-517): Search is drawn a part at a time like Home (NOD-516),
// and the poster shimmer only runs near the screen. As with Home, the rule is that drawing in
// steps must end with exactly what drawing in one go gives. These tests check that, and the
// traps found on the way: a loaded poster being swapped again, the search box being swapped
// under your fingers, parts written for an older letter, one tab's slip switching parts off
// for every tab.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { testPage } from "../built-page.js";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";
import { match } from "../../src/ui/app/parts.js";
import { RULES, createTabParts, slideIn } from "../../src/ui/app/tab-parts.js";
import { createPosterWatcher } from "../../src/ui/near-posters.js";
import { usePosters } from "../../src/ui/dom.js";
import { until, shown, timeoutForFakes } from "../wait.js";

const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });

const doc = new RealJSDOM("<!doctype html><body></body>").window.document;
const el = (html) => { const t = doc.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };

// ---- a poster whose picture has arrived is left alone ---------------------------------------
// ui/dom.js writes a poster's classes with gaps ("poster p0   img"); the browser tidies them
// to single spaces when "ploaded" is added, and ui/near-posters.js adds data-near.
const posterCard = (id,
  mark = false) => `<div class="card"><button class="poster p0   img" data-open="${id}"><img src="${id}.jpg" alt=""></button><button class="mark${mark ? " on" : ""}">Mark it</button></div>`;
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

// ---- ui/app/tab-parts.js: writing a tab's parts ahead of the draw -----------------------------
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
  assert.equal(tp.take(ctx, "search::")?.[0].key, "search-bar", "each part is named after its screen too");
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

test("tab parts: a letter typed in ANY box after the parts were written means they're written again", () => {
  const { window } = new JSDOM(`<body><input id="dy-day" value="2026-12-0"></body>`);
  const saved = globalThis.document;
  globalThis.document = window.document;
  try {
    const { tp, ctx } = tabParts();
    tp.ahead();
    assert.equal(tp.stale(), false);
    const box = window.document.getElementById("dy-day");
    box.value = "2026-12-01"; // typed: this box tells `ui` but asks for no redraw
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(tp.stale(), true, "the app writes the parts again first");
    assert.equal(tp.take(ctx, "search::"), null, "and a draw that got there first writes its own, with the day as typed");
  } finally { globalThis.document = saved; if (saved === undefined) delete globalThis.document; }
});

test("tab parts: a part that can't be drawn by itself turns parts off for that tab only", () => {
  const { tp, ui } = tabParts({ search: () => [{ key: "two", html: "<p>one</p><p>two</p>" }] });
  const view = doc.createElement("div");
  globalThis.document = doc; // the drawing looks for the cursor on the page (ui/app/keeping.js)
  try {
    assert.equal(tp.draw(view, tp.of("search")({})), false, "two elements in one part: drawn the plain way instead");
  } finally { delete globalThis.document; }
  assert.equal(tp.of("search"), null, "Search stays on the plain way");
  ui.tab = "home";
  assert.equal(typeof tp.of("home"), "function", "Home is still drawn in parts");
});

test("tab parts: each screen's parts carry the screen's name, so one friend's page is never patched into the next one's", () => {
  const ui = { tab: "friends", friend: "u_a", q: "" };
  const tp = createTabParts({
    parts: { friends: () => (ui.friend ? [{ key: "profile", html: `<section>${ui.friend}</section>` }] : null) },
    ui, getCtx: () => ({}), viewKey: () => `${ui.tab}:${ui.friend || ""}:`, asks: () => 1, skip: () => false, fresh: () => {},
    dress: (html) => html, wired: () => {}, broke: () => {},
  });
  const a = tp.of("friends")({})[0].key;
  ui.friend = "u_b";
  const b = tp.of("friends")({})[0].key;
  assert.equal(a, "friends-u_a-profile");
  assert.notEqual(a, b, "a different friend is a different part: put in whole, not patched piece by piece");
  // The Friends list answers null: that screen is drawn the plain way, and nothing breaks.
  ui.friend = null;
  assert.equal(typeof tp.of("friends"), "function");
  assert.equal(tp.of("friends")({}), null);
  assert.equal(tp.ahead(), 1);
  assert.equal(tp.take({}, "friends::"), null, "nothing written ahead to use: the draw writes the list itself");
});

// A page with a frame the test hands out itself: requestAnimationFrame callbacks wait in `frames`.
function byFrame() {
  const { window } = new JSDOM(`<body><main id="view"></main></body>`);
  const saved = { window: globalThis.window, document: globalThis.document, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame,
    CustomEvent: globalThis.CustomEvent };
  const frames = [];
  window.IntersectionObserver = class { observe() {} disconnect() {} }; // a browser that draws in steps (ui/later-rows.js canWait)
  Object.assign(globalThis, {
    window, document: window.document, CustomEvent: window.CustomEvent,
    requestAnimationFrame: (fn) => frames.push(fn), cancelAnimationFrame: () => { frames.length = 0; },
  });
  const heard = [];
  window.document.addEventListener("mm-landed", () => heard.push(window.document.querySelectorAll("#view p").length));
  const frame = () => { const run = frames.splice(0); for (const fn of run) fn(); return run.length; };
  return { window, view: window.document.getElementById("view"), heard, frame, frames, done: () => Object.assign(globalThis, saved) };
}
const long = (n, word = "line") => `<section class="sec">${Array.from({ length: n }, (_, i) => `<p>${word} ${i}</p>`).join("")}</section>`;

test("mm-landed: said once the LAST piece of a long page is on it, not after the first frame", () => {
  const { view, heard, frame, done } = byFrame();
  try {
    const ui = { tab: "stats", q: "" };
    const wired = [];
    const tp = createTabParts({
      parts: { stats: () => [{ key: "page", html: long(400) }] },
      ui, getCtx: () => ({}), viewKey: () => "stats::", asks: () => 1, skip: () => false, fresh: () => {},
      dress: (html) => html, wired: () => wired.push(1), broke: () => assert.fail("drawn the plain way"),
    });
    assert.equal(tp.draw(view, tp.of("stats")({})), true);
    tp.landed(); // what the app says after every draw (ui/app/app.js drawn)
    assert.equal(tp.busy, true, "400 lines don't fit one frame");
    assert.ok(view.querySelectorAll("p").length < 400);
    assert.deepEqual(heard, [], "nothing said yet: the calendar at the bottom isn't there");
    let frames = 0;
    while (frame() && frames < 20) frames += 1;
    assert.ok(frames >= 2, "it went on the page over a few frames");
    assert.equal(view.querySelectorAll("p").length, 400);
    assert.deepEqual(heard, [400], "said once, with the whole page there");
    // A page that fits one frame: the app's own call after the draw is the one that says it.
    assert.equal(tp.draw(view, [{ key: "stats-page", html: long(3, "short") }]), true);
    assert.equal(tp.busy, false);
    tp.landed();
    assert.deepEqual(heard, [400, 3]);
  } finally { done(); }
});

test("a long page: leaving for another screen mid-draw never leaves the old one's pieces behind", () => {
  const { view, frame, done } = byFrame();
  try {
    const ui = { tab: "friends", friend: "u_a", q: "" };
    const tp = createTabParts({
      parts: { friends: () => [{ key: "profile", html: long(400, ui.friend) }] },
      ui, getCtx: () => ({}), viewKey: () => `friends:${ui.friend}:`, asks: () => 1, skip: () => false, fresh: () => {},
      dress: (html) => html, wired: () => {}, broke: () => assert.fail("drawn the plain way"),
    });
    assert.equal(tp.draw(view, tp.of("friends")({})), true);
    frame(); // one more frame of friend A, still not all of it
    assert.equal(tp.busy, true);
    ui.friend = "u_b"; // tapped the next friend before A finished
    assert.equal(tp.draw(view, tp.of("friends")({})), true);
    for (let i = 0; i < 20 && frame(); i += 1);
    assert.equal(tp.busy, false);
    const lines = [...view.querySelectorAll("p")].map((x) => x.textContent);
    assert.equal(lines.length, 400);
    assert.ok(lines.every((t) => t.startsWith("u_b ")), "only friend B's lines");
    assert.equal(view.children.length, 1, "one part on the page");
  } finally { done(); }
});

test("slideIn: the tab slides in without the page being measured first", () => {
  const { window } = new JSDOM(`<body><main id="view"></main></body>`);
  const view = window.document.getElementById("view");
  let measured = 0;
  Object.defineProperty(view, "offsetWidth", { get() { measured += 1; return 0; } });
  const played = [];
  view.animate = (frames, how) => played.push([frames, how]);
  slideIn(view);
  assert.equal(played.length, 1);
  assert.equal(played[0][0][0].opacity, 0);
  assert.equal(measured, 0, "no forced layout inside the draw");
  // A browser without the animation call: the old way still slides it in.
  delete view.animate;
  slideIn(view);
  assert.ok(view.classList.contains("enter"));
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
    const { poster } = await import("../../src/ui/dom.js");
    poster({ id: "no-picture-1", title: "No Picture", year: 2001, genres: ["Drama"] }); // drawing it notes that it has no poster yet
    const watch = createPosterWatcher({ ask: (batch) => asked.push(...batch.map((b) => b.id)) });
    watch();
    assert.deepEqual(watched.sort(), ["far-1", "near-1", "no-picture-1"], "a poster whose picture arrived isn't watched");
    const q = (id) => window.document.querySelector(`[data-open="${id}"]`);
    report([{ target: q("near-1"), isIntersecting: true }, { target: q("far-1"), isIntersecting: false }, { target: q("no-picture-1"), isIntersecting: true }]);
    assert.equal(q("near-1").hasAttribute("data-near"), true);
    assert.equal(q("far-1").hasAttribute("data-near"), false, "off the side of its row: it stays still grey");
    await until(() => asked.length, { what: "the posters to be asked for" });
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
async function page({ observer, hash = "search", fake = null, me = null }) {
  const html = await testPage();
  const errors = [];
  let landed = false; // is the whole tab on the page?
  let draws = 0; // redraws so far ("mm-drawn")
  let warm = false; // Search's rows worked out ahead ("mm-search-warm", ui/search-warm.js)
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.map(String).join(" ")));
  const dom = new JSDOM(html, {
    url: `https://moviemarkey.test/#${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const old = Date.now() - 500 * DAY;
      const entries = me || Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: old + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, entries } }));
      window.localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false }));
      if (fake) window.fakeDb = fake(entries);
      window.setInterval = () => 0;
      window.scrollTo = () => {};
      // The app says when a draw starts ("mm-drawn") and when the WHOLE tab is on the page
      // ("mm-landed", ui/app/tab-parts.js). Between the two, pieces are still going in.
      window.document.addEventListener("mm-drawn", () => { landed = false; draws += 1; });
      window.document.addEventListener("mm-search-warm", () => { warm = true; });
      window.document.addEventListener("mm-landed", () => { landed = true; });
      if (!window.CSS) window.CSS = {};
      window.CSS.escape ||= (x) => String(x).replace(/["\\]/g, "\\$&");
      if (!observer) return;
      window.IntersectionObserver = class {
        constructor(cb) { this.cb = cb; }
        observe(target) { timeoutForFakes(() => this.cb([{ target, isIntersecting: true }], this), 0); }
        unobserve() {}
        disconnect() {}
      };
    },
  });
  const d = dom.window.document;
  const settle = async () => {
    // Settled: the app said the whole tab landed, no part is still waiting for its frame
    // (aria-busy, ui/app/parts.js), no row is still waiting, and two looks in a row see the same page.
    //
    // If you do this: only wait for the page to stop changing for a moment
    // Then this happens: on GitHub's slower machine one frame of a long page (Series) can take
    // longer than that moment, and the test compares a page that's still being put up.
    let last = "";
    await until(() => {
      const view = d.querySelector("#view");
      const now = view?.innerHTML || "";
      const still = now !== "" && now === last;
      last = now;
      return still && landed && !view.hasAttribute("aria-busy") && view.querySelector(":scope > :not(.sr)") && !view.querySelector(".row[data-later]");
    }, { timeout: 60000, what: "the whole tab on the page" });
  };
  await settle();
  // Does what a tap or a key does, then waits for the redraw it asks for to be all on the page.
  const redraw = async (act) => {
    const before = draws;
    act();
    await until(() => draws > before, { what: "the redraw" });
    await settle();
  };
  const type = (text) => redraw(() => {
    const q = d.querySelector("#q");
    q.focus();
    q.value = text;
    q.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  return { window: dom.window, doc: d, errors, settle, type, redraw, warmed: () => warm };
}
// What a screen shows, part by part: its words and its movies, in order. ("Surprise me" opens
// a movie picked afresh on every draw, so it's left out.) skip: a selector for bits to leave out.
const onScreen = (d, skip = "") => [...d.querySelectorAll("#view > *")].map((part) => {
  const copy = part.cloneNode(true);
  if (skip) copy.querySelectorAll(skip).forEach((x) => x.remove());
  return [part.tagName, part.className, copy.textContent.replace(/\s+/g, " ").trim(),
    [...copy.querySelectorAll("[data-open]:not(.lucky)")].map((x) => x.dataset.open).join(",")];
});

test("Search drawn in steps ends up the same Search as drawn in one go", async () => {
  const oneGo = await page({ observer: false });
  const steps = await page({ observer: true });
  assert.ok(steps.doc.querySelector("#q"), "the search box is there");
  assert.ok(steps.doc.querySelectorAll("#view > .shelf").length >= 5, "with its rows");
  assert.equal(steps.doc.querySelectorAll("#view .wait-card").length, 0, "and every row near the screen got its posters");
  assert.deepEqual(onScreen(steps.doc), onScreen(oneGo.doc));
  assert.deepEqual(steps.errors, []);
  assert.deepEqual(oneGo.errors, []);
});

// Two quiet seconds on Home and Search's rows are worked out ahead of the tap
// (ui/search-warm.js), a slice per turn so a scroll or a tap fits in between.
test("Search got ready a slice at a time is the same Search as one opened cold", async () => {
  const cold = await page({ observer: false }); // opened straight away: its rows worked out in one go
  const warm = await page({ observer: true, hash: "home" });
  await until(warm.warmed, { what: "Search worked out ahead (2 quiet seconds, then the slices)" });
  warm.window.location.hash = "#search";
  await shown(warm.doc, "#q");
  await warm.settle();
  assert.ok(warm.doc.querySelectorAll("#view > .shelf").length >= 5, "Search with its rows");
  assert.deepEqual(onScreen(warm.doc), onScreen(cold.doc));
  assert.deepEqual(warm.errors, []);
  cold.window.close();
  warm.window.close();
});

test("warmSearch: the rows are worked out over several short steps, and only once", async () => {
  const { warmSearch } = await import("../../src/ui/views/search.js");
  const genres = ["Action", "Drama", "Comedy", "Horror"];
  const movies = Array.from({ length: 4000 }, (_, i) => ({ id: `m-${i}`, year: 1950 + (i % 70), genres: [genres[i % 4]] }));
  const ctx = { movies, state: { me: { entries: { "m-0": { s: "watched" } } } }, taste: { genres: [] }, guessFor: (id) => Number(id.slice(2)) % 50 / 10 };
  const step = warmSearch(ctx);
  let steps = 1;
  while (step()) steps += 1;
  assert.ok(steps >= 5, `more than a couple of steps (${steps})`);
  assert.equal(step(), false, "done stays done");
  assert.equal(warmSearch(ctx)(), false, "the same saved data is not worked out twice");
});

test("Typing in Search in steps: same results as in one go, and the box you type in is never swapped", async () => {
  const oneGo = await page({ observer: false });
  const steps = await page({ observer: true });
  const box = steps.doc.querySelector("#q");
  // Recent searches are left out of the comparison. A search counts once you rest on it for
  // 1.5 s of real time (ui/recent-searches.js), and the two pages type at different moments.
  //
  // If you do this: compare the Recent row too
  // Then this happens: on GitHub's slower machine one page rests long enough on "da" and the
  // other doesn't, and the test fails now and then although both pages are right (Dec 14 2026).
  const results = (d) => onScreen(d, ".recent");
  for (const text of ["d", "da", "dark"]) {
    await oneGo.type(text);
    await steps.type(text);
    assert.equal(steps.doc.querySelector("#q"), box, `"${text}": still the same box`);
    assert.equal(box.value, text);
    assert.ok(steps.doc.querySelector(".results .card"), `"${text}" found movies`);
    assert.deepEqual(results(steps.doc), results(oneGo.doc), `"${text}": the same results`);
  }
  // Clearing the box brings the browse rows back, the same ones.
  await oneGo.type("");
  await steps.type("");
  assert.ok(steps.doc.querySelector("#srow-new"), "the rows are back");
  assert.deepEqual(results(steps.doc), results(oneGo.doc));
  assert.deepEqual(steps.errors, []);
});

test("Search's parts: each is one element with its own key, whatever is showing", async () => {
  const { doc: d, type, redraw, window } = await page({ observer: false });
  const { searchParts } = await import("../../src/ui/views/search.js");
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
  await redraw(() => d.querySelector('[data-action="filters-toggle"]').click());
  assert.ok(oneEach().includes("fpanel"), "the filters panel is a part of its own");
  window.close();
});

// ---- Library, Series, Stats, Diary, Taste and a friend's page: in steps = in one go ----------
// A friend with a long watched list, for the friend's page.
const FRIEND = ["jaws-1975", "up-2009", "heat-1995", "alien-1979", "the-matrix-1999", "inception-2010", "the-prestige-2006", "the-dark-knight-2008"];
function withFriend(entries) {
  const theirs = Object.fromEntries(FRIEND.map((id, i) => [id, { s: "watched", r: 3 + (i % 5) / 2, at: Date.now() - (i + 2) * DAY }]));
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, friends: ["u_a"], entries } },
      { id: "u_a", data: { joinedAt: 1, friends: ["u_me"], entries: theirs } },
    ],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const fakeDoc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { timeoutForFakes(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => fakeDoc(`${path}/${id}`),
  });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({ u_me: "Titus M", u_a: "Aliyah Burse" }) };
  return { use: async (name) => ({ db: { collection, doc: fakeDoc }, user }[name] ?? null) };
}

for (const [name, hash, has, fake] of [
  ["Library", "library", "#lib-panel .card", null],
  ["Series", "series", "[href^='#series/']", null],
  ["One series", "series/the-dark-knight", "[data-open]", null],
  ["Stats", "stats", ".sec", null],
  ["Diary", "diary", ".dy-month", null],
  ["Taste", "taste", ".sec", null],
  ["A friend's page", "friends/u_a", "[data-open]", withFriend],
]) {
  test(`${name} drawn in steps ends up the same as drawn in one go, each part one element`, async () => {
    const oneGo = await page({ observer: false, hash, fake });
    const steps = await page({ observer: true, hash, fake });
    assert.ok(steps.doc.querySelector(`#view ${has}`), `${name} is on the page`);
    const kids = [...steps.doc.querySelectorAll("#view > *")].filter((k) => !k.matches("h1.sr"));
    assert.ok(kids.length >= 1);
    assert.equal(steps.doc.querySelectorAll("#view .wait-card").length, 0);
    assert.equal(steps.doc.querySelector("#view").innerHTML.length > 500, true);
    assert.deepEqual(onScreen(steps.doc), onScreen(oneGo.doc));
    assert.deepEqual(steps.errors, []);
    assert.deepEqual(oneGo.errors, []);
  });
}

test("Diary in steps: after a tap, the cursor lands in the box that tap opened (it waits for the whole page)", async () => {
  const { doc: d, window, settle, errors } = await page({ observer: true, hash: "diary" });
  const edit = d.querySelector('#view [data-dy="day"]');
  assert.ok(edit, "a day you can change");
  edit.click();
  await until(() => d.activeElement?.id === "dy-day", { what: "the cursor in the day box" });
  await settle();
  assert.equal(d.activeElement?.id, "dy-day", "the cursor is in the day box");
  assert.deepEqual(errors, []);
  window.close();
});

test("Library in steps: switching to Marked moves the Series button to Marked, and typing in a find box keeps the box", async () => {
  const many = Object.fromEntries(["jaws-1975", "up-2009", "heat-1995", "alien-1979", "the-matrix-1999", "inception-2010", "the-prestige-2006", "the-dark-knight-2008",
    "batman-begins-2005", "the-godfather-1972", "pulp-fiction-1994", "fight-club-1999", "goodfellas-1990", "se7en-1995"].map((id, i) => [id, { s: "watched", r: 4, at: 1000 + i }]));
  const { doc: d, window, settle, type, redraw, errors } = await page({ observer: true, hash: "library", me: many });
  const lbar = d.querySelector("#view > .lbar");
  assert.ok(lbar && d.querySelector("#lib-q"), "the bar and the find box are there");
  const box = d.querySelector("#lib-q");
  await redraw(() => {
    box.focus();
    box.value = "dark";
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  assert.equal(d.querySelector("#lib-q"), box, "the box you type in is the same box");
  assert.equal(box.value, "dark");
  assert.ok([...d.querySelectorAll("#lib-panel .card .poster")].every((p) => /dark/i.test(p.getAttribute("aria-label") || p.dataset.open)), "only matches show");
  assert.equal(d.querySelector("#view > .lbar"), lbar, "the bar above wasn't drawn again");
  // The find box looks through the cast too: "bale" finds his three, though no title says it.
  await redraw(() => {
    box.value = "bale";
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const found = [...d.querySelectorAll("#lib-panel .card .poster")].map((p) => p.dataset.open).sort();
  assert.deepEqual(found, ["batman-begins-2005", "the-dark-knight-2008", "the-prestige-2006"], "an actor's name finds their movies");
  d.querySelector('[data-lib="want"]').click();
  await until(() => d.querySelector("#sr-open")?.dataset.v === "marked", { what: "switching tabs points the Series button at Marked" });
  await settle();
  assert.equal(d.querySelector('[data-lib="want"]').getAttribute("aria-selected"), "true");
  assert.equal(typeof type, "function");
  assert.deepEqual(errors, []);
  window.close();
});
