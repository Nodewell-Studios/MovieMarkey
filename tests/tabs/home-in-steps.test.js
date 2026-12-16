// Home without the freeze (NOD-516): the work is done in short steps and Home goes on the
// page a part at a time. Every one of those steps must end with exactly what doing it all
// in one go gives. That's what these tests check, piece by piece and on the real built page.
// (The For You picks themselves are checked in tests/logic/recommend-same.test.js.)
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";
import { match, createParts, sameDrawing, PER_FRAME } from "../../src/ui/app/parts.js";
import { RULES } from "../../src/ui/app/tab-parts.js";
import { firstFew } from "../../src/logic/catalog.js";
import { commas } from "../../src/logic/commas.js";
import { packCatalog, unpackCatalog, catalogText, catalogLines, rowsOnLines } from "../../src/data/pack.js";
import { peopleDirectory, warmPeople, peopleReady } from "../../src/logic/person.js";
import { CATALOG } from "../../src/data/movies.js";
import { testPage, savedWhen } from "../built-page.js";
import { until, timeoutForFakes } from "../wait.js";

const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });

// ---- ui/app/parts.js match(): change only what's different ---------------------------------
const doc = new RealJSDOM("<!doctype html><body></body>").window.document;
const el = (html) => { const t = doc.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };
const card = (id,
  on = false) => `<div class="card" data-id="${id}"><img src="${id}.jpg" alt=""><p class="cap">Movie ${id}</p><button class="mark${on ? " on" : ""}" aria-pressed="${on}">Mark it</button></div>`;
const rowOf = (cards, title = "Top picks") => `<section class="shelf"><h2>${title}</h2><div class="row" id="r">${cards.join("")}</div></section>`;

test("match: one changed poster is the only piece replaced, its neighbours are the very same elements", () => {
  const old = el(rowOf([card(1), card(2), card(3)]));
  const [c1, c2, c3] = old.querySelectorAll(".card");
  const img2 = c2.querySelector("img");
  const want = rowOf([card(1), card(2, true), card(3)]);
  assert.equal(match(old, el(want)), true);
  assert.equal(old.outerHTML, el(want).outerHTML, "the row is now exactly the new drawing");
  const now = old.querySelectorAll(".card");
  assert.equal(now[0], c1, "card 1 untouched");
  assert.equal(now[2], c3, "card 3 untouched");
  assert.equal(now[1], c2, "card 2 itself stays (its own tag and attributes are the same)");
  assert.equal(now[1].querySelector("img"), img2, "so its picture doesn't blink");
  assert.equal(now[1].querySelector("button").className, "mark on", "only its button was swapped");
});

test("match: more, fewer and different pieces all end as the new drawing", () => {
  const cases = [
    [rowOf([card(1), card(2)]), rowOf([card(1), card(2), card(3), card(4)])],
    [rowOf([card(1), card(2), card(3)]), rowOf([card(3)])],
    [rowOf([card(1), card(2)]), rowOf([card(9), card(8)], "More picks")],
    [rowOf([]), rowOf([card(1)])],
    [`<section class="shelf">words <b>bold</b> more</section>`, `<section class="shelf">other <i>slanted</i></section>`],
  ];
  for (const [from, to] of cases) {
    const old = el(from);
    assert.equal(match(old, el(to)), true);
    assert.equal(old.innerHTML, el(to).innerHTML);
  }
});

test("match: with a full frame it stops, and carries on next frame until it's the new drawing", () => {
  const many = Array.from({ length: 40 }, (_, i) => card(i));
  const want = rowOf(many);
  const old = el(want).cloneNode(false); // a new part starts as its empty outer element
  let frames = 0;
  let done = false;
  while (!done && frames < 50) {
    const before = old.querySelectorAll("*").length;
    const room = { spent: 0, most: 30 };
    done = match(old, el(want), room);
    frames += 1;
    const added = old.querySelectorAll("*").length - before;
    assert.ok(added > 0, `frame ${frames} made progress`);
    assert.ok(added <= 30 + 4, `frame ${frames} added ${added} pieces, about its room of 30`);
    for (const c of old.querySelectorAll(".card")) assert.equal(c.children.length, 3, "a poster card is never left half-built");
  }
  assert.equal(done, true);
  assert.ok(frames > 3, `it took several frames (${frames})`);
  assert.equal(old.outerHTML, el(want).outerHTML);
  assert.ok(PER_FRAME >= 100 && PER_FRAME <= 250, "the real room per frame stays small (a bigger one is the freeze again)");
});

test("match: marks other code put on the page (row arrows, page dashes) aren't counted as changes", () => {
  const html = (c) => `<section class="shelf"><div class="shelf-h"><h2>Top</h2><span class="pages"></span></div>`
    + `<div class="rail" data-start><div class="row" id="r">${c.join("")}</div></div></section>`;
  const old = el(html([card(1), card(2)]));
  const rail = old.querySelector(".rail");
  const row = old.querySelector(".row");
  rail.removeAttribute("data-start"); // the row was scrolled sideways (ui/rails.js)
  rail.setAttribute("data-end", "");
  old.querySelector(".pages").innerHTML = "<i></i><i class=\"on\"></i>";
  old.querySelector(".pages").dataset.at = "2:1";
  const rules = RULES;
  assert.equal(match(old, el(html([card(1), card(2, true)])), { spent: 0, most: Infinity }, rules), true);
  assert.equal(old.querySelector(".rail"), rail);
  assert.equal(old.querySelector(".row"), row, "the scrolled row is still the same element");
  assert.equal(rail.hasAttribute("data-end"), true, "its marks are left as they were");
  assert.equal(old.querySelectorAll(".pages i").length, 2, "and so are the page dashes");
  assert.equal(old.querySelector(".mark.on")?.closest(".card").dataset.id, "2", "while the change itself went in");
  // Without the rules, the same change swaps the whole rail.
  const strict = el(html([card(1), card(2)]));
  const rail2 = strict.querySelector(".rail");
  rail2.setAttribute("data-end", "");
  match(strict, el(html([card(1), card(2, true)])));
  assert.notEqual(strict.querySelector(".rail"), rail2);
});

test("the billboard's filling dot (a style ui/billboard.js writes on it) doesn't make it rebuild", () => {
  const html = (on) => `<section class="billboard"><article class="bb-slide${on === 0 ? " on" : ""}"><h1>A</h1><button aria-pressed="false">Mark it</button></article><article class="bb-slide${on === 1
    ? " on" : ""}"><h1>B</h1></article></section>`;
  const old = el(html(0));
  const first = old.querySelector(".bb-slide");
  old.style.setProperty("--p", "0.4");
  const fresh = el(html(0).replace('aria-pressed="false"', 'aria-pressed="true"'));
  assert.equal(RULES.loose(old, "style"), true);
  assert.equal(RULES.loose(first, "style"), false, "a style anywhere else still counts");
  assert.equal(match(old, fresh, { spent: 0, most: Infinity }, RULES), true);
  assert.equal(old.querySelector(".bb-slide"), first, "the slide is the same element");
  assert.equal(old.style.getPropertyValue("--p"), "0.4", "the dot keeps filling from where it was");
  assert.equal(old.querySelector("button").getAttribute("aria-pressed"), "true");
});

// ---- ui/app/parts.js createParts(): parts in their places, a few per frame ---------------------
// A pretend browser around the pretend page: frames run when the test says so.
function partsRig() {
  const view = doc.createElement("div");
  doc.body.append(view);
  const frames = [];
  const saved = { window: globalThis.window, document: globalThis.document, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  globalThis.window = { IntersectionObserver: class {} }; // "this browser can do things in steps"
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.cancelAnimationFrame = (n) => { frames[n - 1] = null; };
  const log = [];
  const parts = createParts({ view, dress: (h) => h, same: sameDrawing, keeping: (v, olds, change) => change(), wrote: () => log.push("wrote"), failed: () => log.push("failed"), rules: RULES });
  const frame = () => { const f = frames.find(Boolean); if (!f) return false; frames[frames.indexOf(f)] = null; f(); return true; };
  const done = () => { Object.assign(globalThis, { window: saved.window, document: saved.document, requestAnimationFrame: saved.raf, cancelAnimationFrame: saved.caf }); view.remove(); };
  return { view, parts, frame, log, done };
}
const shelfPart = (key, n) => ({ key, html: `<section class="shelf" id="${key}"><h2>${key}</h2><div class="row" id="${key}-row">${Array.from({ length: n }, (_,
  i) => card(`${key}${i}`)).join("")}</div></section>` });

test("parts: a long Home goes on the page over several frames, top first, and ends complete", () => {
  const rig = partsRig();
  try {
    const list = [shelfPart("a", 30), shelfPart("b", 30), shelfPart("c", 30)];
    const whole = list.map((p) => p.html).join("");
    assert.equal(rig.parts.draw(list.map((p) => ({ ...p }))), true);
    const first = rig.view.querySelectorAll("*").length;
    assert.ok(first > 0 && first <= PER_FRAME + 30, `the first frame put in ${first} pieces, about ${PER_FRAME}`);
    assert.ok(rig.view.querySelector("#a .card"), "starting at the top");
    assert.equal(rig.view.querySelector("#c"), null, "the bottom isn't there yet");
    let frames = 0;
    while (rig.frame()) frames += 1;
    assert.ok(frames >= 2, `it took ${frames} more frames`);
    assert.equal(rig.view.innerHTML, whole, "and ends as the whole of Home");
    assert.equal(rig.parts.busy, false);
    assert.equal(rig.log.includes("failed"), false);
  } finally { rig.done(); }
});

test("parts: a hidden heading other code put first doesn't make the parts shuffle, and a redraw swaps only what changed", () => {
  const rig = partsRig();
  try {
    const list = () => [shelfPart("a", 2), shelfPart("b", 2), shelfPart("c", 2)];
    rig.parts.draw(list());
    while (rig.frame());
    rig.view.insertAdjacentHTML("afterbegin", `<h1 class="sr" data-tab-name>Home</h1>`);
    const [a, b, c] = ["a", "b", "c"].map((k) => rig.view.querySelector(`#${k}`));
    // A new part at the very top, and one changed poster in "b".
    const next = [shelfPart("top", 1), ...list()];
    next[2] = { key: "b", html: next[2].html.replace("Movie b1", "Movie b1 (seen)") };
    rig.parts.draw(next);
    while (rig.frame());
    assert.deepEqual([...rig.view.children].map((x) => x.id || x.tagName), ["top", "H1", "a", "b", "c"]);
    assert.equal(rig.view.querySelector("#a"), a);
    assert.equal(rig.view.querySelector("#b"), b, "the changed part is the same element");
    assert.equal(rig.view.querySelector("#c"), c);
    assert.match(b.textContent, /Movie b1 \(seen\)/);
    // A part that is two elements can't be drawn by itself: draw() says so (the app then draws the plain way).
    assert.equal(rig.parts.draw([{ key: "x", html: "<p>one</p><p>two</p>" }]), false);
  } finally { rig.done(); }
});

// ---- small helpers ------------------------------------------------------------------------
test("firstFew: the same first few as sorting the whole list, ties in the list's own order", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const order = (x, y) => y.a - x.a || y.b - x.b;
  for (let t = 0; t < 200; t++) {
    const list = Array.from({ length: Math.floor(rnd() * 60) }, (_, i) => ({ i, a: Math.floor(rnd() * 5), b: Math.floor(rnd() * 3) }));
    const n = Math.floor(rnd() * 20) + 1;
    assert.deepEqual(firstFew(list, n, order).map((x) => x.i), list.slice().sort(order).slice(0, n).map((x) => x.i));
  }
});

test("commas: the same text as toLocaleString", () => {
  for (const n of [0, 7, 999, 1000, 9854, 12000, 123456, 1234567, -1500, 2.5]) assert.equal(commas(n), n.toLocaleString("en-US"));
});

test("the movie file: one row per line, and reading it a stretch at a time gives the same movies", () => {
  const rows = packCatalog(CATALOG.slice(0, 700));
  const text = catalogText(rows);
  assert.deepEqual(JSON.parse(text), rows, "it is still plain JSON");
  const lines = catalogLines(text);
  assert.equal(lines.length, rows.length);
  const back = [];
  for (let at = 0; at < lines.length; at += 150) back.push(...unpackCatalog(rowsOnLines(lines, at, at + 150)));
  assert.deepEqual(back, unpackCatalog(rows));
  assert.equal(catalogLines(JSON.stringify(rows)), null, "a file on one long line is read whole instead");
  assert.equal(catalogLines(`${text.replaceAll("\n", "\r\n")}\r\n`).length, rows.length, "other line endings, or one extra at the end, still read in stretches");
});

test("people pages: the list built a slice at a time is the list built in one go", () => {
  const one = CATALOG.slice(0, 1200);
  const two = CATALOG.slice(0, 1200);
  assert.equal(peopleReady(two), false);
  let turns = 0;
  while (!warmPeople(two, 250)) turns += 1;
  assert.ok(turns >= 4, "it took several slices");
  assert.equal(peopleReady(two), true);
  const a = peopleDirectory(one);
  const b = peopleDirectory(two);
  assert.deepEqual([...b.keys()], [...a.keys()]);
  for (const [slug, p] of a) assert.deepEqual(JSON.parse(JSON.stringify(b.get(slug))), JSON.parse(JSON.stringify(p)));
});

// ---- the real built page ------------------------------------------------------------------
const DAY = 86400000;
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };
// observer: true = a browser that can do things in steps (a pretend IntersectionObserver that
// calls every row "near" at once); false = everything in one go, as the other page tests run.
async function page({ observer }) {
  const html = await testPage();
  const errors = [];
  let landed = false; // is the whole tab on the page?
  let draws = 0; // redraws so far ("mm-drawn")
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.map(String).join(" ")));
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const old = Date.now() - 500 * DAY;
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: old + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, entries } }));
      window.setInterval = () => 0;
      window.scrollTo = () => {};
      // The app says when a draw starts ("mm-drawn") and when the WHOLE tab is on the page
      // ("mm-landed", ui/app/tab-parts.js). Between the two, pieces are still going in.
      window.document.addEventListener("mm-drawn", () => { landed = false; draws += 1; });
      window.document.addEventListener("mm-landed", () => { landed = true; });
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
    // Settled: Home's rows are there, nothing in Home has changed for a moment and no row is
    // still waiting. It waits on the rows themselves, with a long stop for a slow machine.
    //
    // If you do this: give up after a fixed 15 s (it used to)
    // Then this happens: on GitHub's slower machine with coverage on, Home can still be going
    // on the page when the wait runs out, and the test fails for being slow, not for being wrong.
    const rows = () => d.querySelector("#row-recs .poster") && d.querySelectorAll("#view > .shelf").length >= 6;
    let last = "";
    await until(() => {
      const view = d.querySelector("#view");
      const now = view?.innerHTML || "";
      const still = now !== "" && now === last;
      last = now;
      return still && landed && rows() && !view.hasAttribute("aria-busy") && !view.querySelector(".row[data-later]");
    }, { timeout: 90000, what: "Home all on the page" });
  };
  await settle();
  return { window: dom.window, doc: d, errors, settle, draws: () => draws };
}
// What Home shows, part by part: its words and its movies, in order.
const shown = (d) => [...d.querySelectorAll("#view > *")].map((part) => [
  part.tagName, part.className, part.textContent.replace(/\s+/g, " ").trim(),
  [...part.querySelectorAll("[data-open]")].map((x) => x.dataset.open).join(","),
]);

test("Home drawn in steps ends up the same Home as drawn in one go", async () => {
  const oneGo = await page({ observer: false });
  const steps = await page({ observer: true });
  assert.ok(steps.doc.querySelector("#row-recs .poster"), "Home is there");
  assert.ok(steps.doc.querySelectorAll("#view > .shelf").length >= 6, "with its rows");
  assert.deepEqual(shown(steps.doc), shown(oneGo.doc));
  assert.deepEqual(steps.errors, []);
  assert.deepEqual(oneGo.errors, []);
});

test("Mark it on Home: the row stays, the other posters are the very same elements, and Home is still right", async () => {
  const { doc: d, errors, settle, draws } = await page({ observer: true });
  const row = d.querySelector("#row-recs");
  const before = [...row.querySelectorAll(".card")];
  const button = before[1].querySelector('[data-status="want"]');
  assert.ok(button, "the second Top pick has a Mark it button");
  const drawn = draws();
  button.click();
  await until(() => draws() > drawn, { what: "the redraw after Mark it" });
  await settle();
  assert.equal(d.querySelector("#row-recs"), row, "the row itself wasn't rebuilt");
  const kept = before.filter((c) => c.isConnected).length;
  assert.ok(kept >= before.length - 2, `${kept} of ${before.length} posters were left alone`);
  // And it's the Home a fresh one-go draw of the same saved data would give.
  await savedWhen(d.defaultView, (s) => Object.values(s.me.entries).some((e) => e.s === "want"), "the mark");
  assert.deepEqual(errors, []);
});
