// Home's billboard, tested in the real built page (dist/v2/index.html): the big pick at the
// top moves through your top 5 picks. The tests check that
//   - five picks are stacked and only one can be seen, tabbed to or tapped
//   - the buttons always belong to the pick that's showing
//   - it moves after 8 quiet seconds, and waits when it should
//   - with "Reduce animations" on it never moves by itself
// Time is faked: the page's clock (setInterval) is caught and run by hand, so 8 seconds
// takes no time at all.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { billboardSpot, BILLBOARD_PICKS } from "../src/ui/billboard.js";
import { testPage, homeReady } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// What the page has saved on this device, once `ready(saved)` is true. The page saves half
// a second after a change, and on a busy test machine later than that, so a fixed wait
// fails at random. This asks again every 25ms and gives up after 10 seconds.
// (Same helper as tests/page.test.js.)
async function savedWhen(window, ready, what) {
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(25)) {
    saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
    try { if (saved && ready(saved)) return saved; } catch { /* that part isn't saved yet */ }
  }
  assert.fail(`the page never saved ${what}; it last saved ${JSON.stringify(saved?.me ?? null).slice(0, 300)}`);
}
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };

// The page with no database (saved on this device only), opened by someone who has
// already rated six movies, so Markey has picks ready.
async function page({ reduceMotion = false } = {}) {
  const html = await testPage();
  const errors = [];
  const clocks = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: 1700000000000 + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, entries } }));
      if (reduceMotion) window.localStorage.setItem("moviemarkey:device", JSON.stringify({ reduceMotion: true }));
      window.setInterval = (fn, ms) => { clocks.push({ fn, ms }); return 0; };
    },
  });
  const doc = dom.window.document;
  // If you do this: wait a fixed 250 ms here instead of waiting for the dots
  // Then this happens: on a slow GitHub runner the billboard isn't drawn yet, "#bb-dot-3" is
  // null, and the test fails now and then (it did on Dec 14).
  await homeReady(doc, ".billboard .bb-dot");
  const slides = () => [...doc.querySelectorAll(".billboard .bb-slide")];
  return {
    window: dom.window, doc, errors, slides,
    showing: () => slides().findIndex((s) => s.classList.contains("on")),
    // Let this many seconds go by on the page's clock.
    pass: (seconds) => { for (const c of clocks) for (let t = 0; t < seconds * 1000; t += c.ms) c.fn(); },
  };
}

test("billboard: which pick shows when Home is redrawn", () => {
  const ids = ["a", "b", "c", "d", "e"];
  assert.equal(BILLBOARD_PICKS, 5);
  assert.equal(billboardSpot({ at: 0, id: null }, ids), 0, "starts on the first pick");
  assert.equal(billboardSpot({ at: 2, id: "c" }, ids), 2);
  assert.equal(billboardSpot({ at: 2, id: "c" }, ["c", "a", "b", "d", "e"]), 0, "the picks reshuffled: stay on the same movie");
  assert.equal(billboardSpot({ at: 2, id: "gone" }, ids), 2, "that movie left the picks: the next one takes its spot");
  assert.equal(billboardSpot({ at: 4, id: "gone" }, ["a", "b"]), 1, "fewer picks than before: the last one");
  assert.equal(billboardSpot(undefined, ids), 0);
  assert.equal(billboardSpot({ at: 3, id: "x" }, []), 0);
});

test("billboard: five picks, one showing, and the row below carries on from the sixth", async () => {
  const { window, doc, errors, slides, showing } = await page();
  assert.equal(slides().length, 5);
  assert.equal(showing(), 0);
  assert.deepEqual(slides().map((s) => s.hasAttribute("inert")), [false, true, true, true, true], "hidden picks can't be tabbed to or tapped");
  assert.equal(new Set(slides().map((s) => s.dataset.pick)).size, 5, "five different movies");
  assert.equal(new Set(slides().map((s) => s.querySelector(".hero-t").id)).size, 5, "every title has its own id");
  // Each pick's buttons carry that pick's own movie.
  for (const s of slides()) {
    const id = s.dataset.pick;
    assert.equal(s.querySelector("[data-status='want']").dataset.id, id);
    assert.equal(s.querySelector(".hero-t-go").dataset.open, id);
    assert.equal(s.querySelector(".hero-btns .bb-seen").dataset.status, "watched", "Watched it marks this pick watched");
    assert.equal(s.querySelector(".hero-btns .bb-seen").dataset.id, id);
    assert.equal(s.querySelector("[data-action='hide']").dataset.id, id);
  }
  const dots = [...doc.querySelectorAll(".bb-dot")];
  assert.equal(dots.length, 5);
  assert.equal(dots[0].getAttribute("aria-current"), "true");
  assert.match(dots[1].getAttribute("aria-label"), /^Pick 2 of 5: /);
  // Nothing shows twice: the Top picks row has none of the billboard's movies.
  const onBoard = new Set(slides().map((s) => s.dataset.pick));
  const row = [...doc.querySelectorAll("#row-recs [data-open]")].map((b) => b.dataset.open);
  assert.ok(row.length >= 10, "the row is still full");
  assert.ok(row.every((id) => !onBoard.has(id)));
  assert.deepEqual(errors, []);
  window.close();
});

test("billboard: moves after 8 quiet seconds, wraps around, and waits when it should", async () => {
  const { window, doc, errors, showing, pass } = await page();
  pass(7.5);
  assert.equal(showing(), 0, "not yet");
  pass(0.5);
  assert.equal(showing(), 1, "8 seconds: the next pick");
  assert.deepEqual([...doc.querySelectorAll(".bb-slide")].map((s) => s.hasAttribute("inert")), [true, false, true, true, true]);
  assert.equal(doc.querySelector(".bb-dot.on").id, "bb-dot-1");
  pass(8 * 4);
  assert.equal(showing(), 0, "after the fifth comes the first again");

  // A finger (or the mouse button) held down on it: it never moves mid-tap.
  doc.querySelector(".bb-slide.on .hero-t").dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  pass(20);
  assert.equal(showing(), 0, "held: stays put");
  doc.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
  pass(7.5);
  assert.equal(showing(), 0, "let go: a full 8 seconds before it moves");
  pass(0.5);
  assert.equal(showing(), 1);

  // A movie open on top: the billboard waits behind it.
  doc.querySelector(".bb-slide.on .hero-t-go").click();
  await wait(50);
  assert.ok(doc.querySelector("#sheet .sheet"), "the title opens the movie");
  pass(20);
  assert.equal(showing(), 1, "waits while a movie is open");
  assert.deepEqual(errors, []);
  window.close();
});

test("billboard: a dot jumps to its pick, and Mark it acts on the pick showing", async () => {
  const { window, doc, errors, slides, showing } = await page();
  doc.querySelector("#bb-dot-3").click();
  assert.equal(showing(), 3);
  assert.equal(doc.querySelector(".bb-dot[aria-current]").id, "bb-dot-3");
  const movie = slides()[3].dataset.pick;
  // A redraw (here: switching tabs and back) keeps the same pick showing.
  window.location.hash = "#library";
  await homeReady(doc, '#view[data-tab="library"]');
  window.location.hash = "#home";
  await homeReady(doc, '#view[data-tab="home"] .billboard .bb-slide.on');
  assert.equal(showing(), 3);
  assert.equal(doc.querySelector(".bb-slide.on").dataset.pick, movie);

  doc.querySelector(".bb-slide.on [data-status='want']").click();
  const saved = await savedWhen(window, (s) => s.me.entries[movie].s === "want", "the Marked movie");
  assert.equal(saved.me.entries[movie].s, "want", "the movie that was showing got Marked");
  assert.equal(Object.values(saved.me.entries).filter((e) => e.s === "want").length, 1, "and only that one");
  // It left the picks, so the next pick took its spot: still five, still the 4th dot.
  assert.equal(slides().length, 5);
  assert.equal(showing(), 3);
  assert.ok(!slides().some((s) => s.dataset.pick === movie));
  assert.deepEqual(errors, []);
  window.close();
});

test("billboard: with Reduce animations on it never moves by itself, but the dots still work", async () => {
  const { window, doc, errors, showing, pass } = await page({ reduceMotion: true });
  assert.ok(doc.documentElement.classList.contains("calm"));
  pass(60);
  assert.equal(showing(), 0, "a whole minute: still the first pick");
  doc.querySelector("#bb-dot-2").click();
  assert.equal(showing(), 2);
  pass(60);
  assert.equal(showing(), 2);
  assert.deepEqual(errors, []);
  window.close();
});
