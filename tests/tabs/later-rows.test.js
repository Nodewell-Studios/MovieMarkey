// Home a few rows at a time (NOD-514): the first rows are drawn in full, the lower rows keep
// their titles and grey stand-ins until you scroll near them, then get their own posters.
// Runs the real built page (dist/site/index.html) with a pretend IntersectionObserver, so the
// test decides which rows are "near the screen".
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";
import { testPage } from "../built-page.js";
import { pause, until } from "../wait.js";

const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });

const DAY = 86400000;
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };

async function page({ observer = true } = {}) {
  const html = await testPage();
  const errors = [];
  const watchers = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const old = Date.now() - 500 * DAY;
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: old + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, entries } }));
      window.setInterval = () => 0;
      window.scrollTo = () => {};
      if (!observer) return;
      // Pretend IntersectionObserver: remembers what it watches; near() says a row came close.
      window.IntersectionObserver = class {
        constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = new Set(); watchers.push(this); }
        observe(el) { this.els.add(el); }
        unobserve(el) { this.els.delete(el); }
        disconnect() { this.els.clear(); }
      };
    },
  });
  const doc = dom.window.document;
  // Let the page settle. Home goes on the page over several frames (ui/app/parts.js, NOD-516), so
  // wait until its last part (Markey's sign-off) is there, no part is still waiting for its
  // frame (aria-busy), and two looks in a row see the same page.
  let last = "";
  await until(() => {
    const view = doc.querySelector("#view");
    const now = view?.innerHTML || "";
    const still = now !== "" && now === last;
    last = now;
    return still && view.querySelector(".home-end") && !view.hasAttribute("aria-busy");
  }, { timeout: 15000, what: "Home all on the page" });
  const near = (el) => { for (const w of watchers) if (w.els.has(el)) w.cb([{ target: el, isIntersecting: true }], w); };
  return { window: dom.window, doc, errors, near };
}

const waitingRows = (doc) => [...doc.querySelectorAll("#view .row[data-later]")];

test("Home: the first rows are drawn, lower rows wait with their titles and stand-ins", async () => {
  const { doc, errors } = await page();
  const recs = doc.querySelector("#row-recs");
  assert.ok(recs.querySelector(".poster"), "Top picks is drawn in full");
  assert.equal(recs.hasAttribute("data-later"), false);
  const waiting = waitingRows(doc);
  assert.ok(waiting.length >= 5, `lower rows wait (${waiting.length} waiting)`);
  for (const r of waiting) {
    assert.equal(r.querySelector(".poster"), null, `${r.id} has no posters yet`);
    assert.equal(r.querySelectorAll(".wait-card").length, 8, `${r.id} holds its height with stand-ins`);
    assert.equal(r.getAttribute("aria-busy"), "true");
    assert.ok(r.querySelector(".wait-card").getAttribute("aria-hidden") === "true", "stand-ins are never read out");
    assert.ok(doc.getElementById(`${r.id}-h`)?.textContent.trim(), `${r.id} keeps its title for screen readers`);
  }
  assert.deepEqual(errors, []);
});

test("Home: a row gets the same posters as a full draw once you scroll near it, and a redraw keeps them", async () => {
  const full = await page({ observer: false });
  const ids = (doc, id) => [...doc.querySelectorAll(`#${id} .poster`)].map((p) => p.dataset.open);
  const { doc, near, window, errors } = await page();
  const row = waitingRows(doc)[0];
  const id = row.id;
  assert.ok(ids(full.doc, id).length >= 3, "the full drawing has posters in that row");
  // One row per frame: give it a moment. A redraw while the page settles replaces the row,
  // so the current one is looked up each time (the real observer sees the new one too).
  const now = () => doc.getElementById(id);
  await until(() => { if (!now().hasAttribute("data-later")) return true; near(now()); return false; }, { what: "the row to be drawn once it's near" });
  assert.equal(now().hasAttribute("data-later"), false);
  assert.deepEqual(ids(doc, id), ids(full.doc, id), "same movies, same order as drawing it all at once");
  // A redraw that changes nothing leaves the page alone: the filled row isn't rebuilt.
  const first = doc.querySelector("#view").firstElementChild;
  window.dispatchEvent(new window.HashChangeEvent("hashchange")); // same tab: Home redraws
  await pause(80);
  assert.equal(doc.querySelector("#view").firstElementChild, first);
  assert.ok(doc.getElementById(id).querySelector(".poster"), "the row keeps its posters");
  assert.deepEqual(errors, []);
});

test("Home: Tab builds rows that are already near before moving on, so nothing is skipped", async () => {
  const { doc, near, window } = await page();
  const [a, b] = waitingRows(doc);
  near(a);
  near(b);
  doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  assert.ok(a.querySelector(".poster") && b.querySelector(".poster"), "both rows got their posters at once");
});

test("Home: landing on a waiting row's title link builds that row", async () => {
  const { doc } = await page();
  const row = waitingRows(doc).find((r) => r.closest(".shelf").querySelector(".shelf-h a, .shelf-h button"));
  assert.ok(row, "a waiting row with a link in its title");
  row.closest(".shelf").querySelector(".shelf-h a, .shelf-h button").focus();
  assert.ok(row.querySelector(".poster"), "the row was built when its title link got the focus");
});

test("without IntersectionObserver every row is drawn in full", async () => {
  const { doc } = await page({ observer: false });
  assert.equal(waitingRows(doc).length, 0);
  assert.equal(doc.querySelector(".wait-card"), null);
});
