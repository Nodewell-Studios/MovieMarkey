// STANDARDS Code 6: an idle screen changes nothing, and one tap redraws only its own part.
// Every screen the visible-change check walks (scripts/visible-check.mjs) is opened under fake
// time and left alone for 70 seconds, past the 60-second re-reads (store/adapters/quiet-reads.js),
// while a MutationObserver counts every change to the page.
//
// If you do this: redraw a screen on a timer when nothing changed (or write the same value again)
// Then this happens: "changes nothing" fails and names the screen and the element that changed.
//
// Home's billboard is the one thing that moves on its own, on purpose (a new pick every 8
// seconds, OG Netflix style). It moves only its own slides, and with animations off not at all.
import test from "node:test";
import assert from "node:assert/strict";
import { frozenPage, JOURNEYS } from "../../scripts/visible-check.mjs";
import { testPage, websitePage } from "../built-page.js";
import { fakeWorld } from "../browser/in-page.js";

const SETTLE = 125; // frames: 2 s, as the visible-change check gives each screen
const IDLE = 70;    // seconds left alone

// Every change to the page while `act` runs and the page settles: [{ el, type, name }].
async function changes(p, act) {
  const seen = [];
  const mo = new p.window.MutationObserver((records) => seen.push(...records));
  mo.observe(p.doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  await act();
  seen.push(...mo.takeRecords());
  mo.disconnect();
  return seen.map((r) => ({ el: r.target.nodeType === 1 ? r.target : r.target.parentElement, type: r.type, name: r.attributeName }));
}
const leftAlone = (p) => p.seconds(IDLE);
const inBillboard = (c) => Boolean(c.el?.closest?.(".billboard"));
const where = (c) => `${c.el?.tagName?.toLowerCase()}${c.el?.id ? `#${c.el.id}` : ""}${c.el?.classList?.length ? `.${[...c.el.classList].join(".")}` : ""} ${c.type}${c.name ? ` ${c.name}` : ""}`;

// Opens a journey's page, then runs each(step, p) after each step has settled.
async function walk(name, each, setUp = JOURNEYS[name].setUp) {
  const j = JOURNEYS[name];
  const html = j.page === "website" ? await websitePage() : await testPage();
  const p = frozenPage(html, setUp);
  try {
    for (const [step, act] of j.steps) {
      await act(p);
      await p.frames(SETTLE);
      await each(step, p);
    }
  } finally {
    p.close();
  }
}

test("Code 6: every screen, left alone for 70 seconds, changes nothing but the billboard", async () => {
  const moved = [];
  let screens = 0, billboard = 0;
  for (const name of Object.keys(JOURNEYS)) {
    await walk(name, async (step, p) => {
      screens++;
      const seen = await changes(p, () => leftAlone(p));
      billboard += seen.filter(inBillboard).length;
      for (const c of seen.filter((x) => !inBillboard(x))) moved.push(`${name}: ${step}: ${where(c)}`);
    });
  }
  assert.ok(screens >= 30, `walked only ${screens} screens: are the journeys still there?`);
  assert.deepEqual([...new Set(moved)], [], "nothing on an idle screen changes");
  assert.ok(billboard > 0, "the billboard still moves on its own (or this test stopped seeing it)");
});

test("Code 6: the billboard moves only its own slides, and with animations off not at all", async () => {
  const kinds = new Set();
  let moves = 0;
  await walk("member", async (step, p) => {
    if (step !== "start") return;
    const seen = await changes(p, () => leftAlone(p));
    for (const c of seen) kinds.add(`${c.el.closest(".bb-slide") ? "slide" : c.el.closest(".bb-dot") ? "dot" : c.el.closest(".bb-next") ? "next" : c.el.className} ${c.type}${c.name ? ` ${c.name}`
      : ""}`);
    moves = seen.filter((c) => c.type === "childList" && c.el.closest(".bb-next")).length; // "Next: <title>" changes with each move
  });
  assert.deepEqual([...kinds].sort(), ["billboard attributes style", "dot attributes aria-current", "dot attributes class", "next childList", "slide attributes class", "slide attributes inert"]);
  assert.equal(moves, Math.floor(IDLE / 8), "a new pick every 8 seconds");

  let still = null;
  await walk("member", async (step, p) => {
    if (step === "start") still = (await changes(p, () => leftAlone(p))).map(where);
  }, (w) => {
    w.eval(`(${fakeWorld})()`);
    w.localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false, reduceMotion: true }));
  });
  assert.deepEqual(still, [], "animations off: Home doesn't change at all");
});

// A tap inside a tab redraws that tab's own parts. The header, the tabs and the bell are drawn
// with every redraw, and are only written to when what they show changed (ui/dom.js setAttr).
test("Code 6: a tap inside a tab leaves the header, the tabs and the bell alone", async () => {
  const outside = {};
  // After each of these steps, the next tap: the other side of the switch, the other Library
  // tab, a new search.
  const TAPS = {
    "Friends: the friends list": (p) => p.doc.querySelector('[data-fr-view="feed"]').click(),
    "Friends: the feed": (p) => p.doc.querySelector('[data-fr-view="list"]').click(),
    "Library: Marked": (p) => p.doc.querySelector('[data-lib="watched"]').click(),
    "Search: typed heat": (p) => {
      const q = p.doc.querySelector("#q");
      q.value = "alien";
      q.dispatchEvent(new p.window.Event("input", { bubbles: true }));
    },
  };
  await walk("member", async (step, p) => {
    if (!(step in TAPS)) return;
    const seen = await changes(p, async () => {
      TAPS[step](p);
      await p.frames(SETTLE);
    });
    const view = p.doc.querySelector("#view");
    assert.ok(seen.some((c) => view.contains(c.el)), `${step}: the tap changed the tab`);
    outside[step] = seen.filter((c) => !view.contains(c.el)).map(where);
  });
  assert.deepEqual(Object.keys(outside), Object.keys(TAPS), "every tap was tried");
  for (const [step, list] of Object.entries(outside)) assert.deepEqual(list, [], `${step}: nothing outside the tab changed`);
});
