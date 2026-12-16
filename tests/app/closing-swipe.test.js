// Swipe down to close a movie on a phone (src/ui/closing.js, bindSwipeClose): drag the movie
// down from its very top and let go past 90 px, and it closes; a short drag springs back;
// a sideways or upward drag is scrolling, not closing.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser } from "../helpers/browser.js";

const SHEET = `<div id="sheet"><div class="sheet-bg"></div><div class="sheet"><h2>Heat</h2><textarea></textarea></div></div>`;
let bound = null;

async function phone(t, { wide = false } = {}) {
  const { window, document } = useBrowser(t, { html: SHEET });
  window.matchMedia = (q) => ({ matches: !wide && q === "(max-width:759px)" });
  globalThis.matchMedia = window.matchMedia;
  const closed = [];
  const { bindSwipeClose } = await import("../../src/ui/closing.js");
  if (bound !== document) { bindSwipeClose({ close: () => closed.push("closed") }); bound = document; }
  const panel = document.querySelector(".sheet"), bg = document.querySelector(".sheet-bg");
  // A finger: each step is [x, y]; type is touchstart, touchmove, touchend or touchcancel.
  const touch = (type, el, at = [0, 0], fingers = 1) => {
    const ev = new window.Event(type, { bubbles: true });
    Object.defineProperty(ev, "touches", { value: Array.from({ length: type === "touchend" || type === "touchcancel" ? 0 : fingers }, () => ({ clientX: at[0], clientY: at[1] })) });
    el.dispatchEvent(ev);
  };
  return { window, document, panel, bg, closed, touch };
}

test("dragging the movie down from its top moves it with the finger, and letting go far enough closes it", async (t) => {
  const { panel, bg, closed, touch } = await phone(t);
  touch("touchstart", panel, [100, 100]);
  touch("touchmove", panel, [100, 105]);
  assert.equal(panel.style.transform, "", "under 10 px: not a drag yet");
  touch("touchmove", panel, [102, 150]);
  assert.equal(panel.style.transform, "translateY(50px)");
  assert.equal(panel.style.transition, "none", "follows the finger with no lag");
  assert.equal(bg.style.opacity, "0.9", "the page behind shows through as it goes");
  touch("touchmove", panel, [102, 600]);
  assert.equal(bg.style.opacity, "0.35", "never fades past 0.35");
  touch("touchend", panel);
  assert.deepEqual(closed, ["closed"]);
});

test("a short drag springs back, and so does a cancelled one", async (t) => {
  const { panel, bg, closed, touch } = await phone(t);
  touch("touchstart", panel, [100, 100]);
  touch("touchmove", panel, [100, 160]);
  touch("touchmove", panel, [100, 80]); // back up past the start: held at 0
  assert.equal(panel.style.transform, "translateY(0px)");
  touch("touchend", panel);
  assert.deepEqual(closed, []);
  assert.equal(panel.style.transform, "", "back in place");
  assert.match(panel.style.transition, /^transform 0?\.18s/, "with a quick slide");
  assert.equal(bg.style.opacity, "");
  touch("touchstart", panel, [100, 100]);
  touch("touchmove", panel, [100, 300]);
  touch("touchcancel", panel);
  assert.deepEqual(closed, [], "a cancelled touch never closes");
});

test("sideways, upward, two-finger and scrolled-down drags are scrolling, not closing", async (t) => {
  const { panel, closed, touch, document } = await phone(t);
  const tries = [
    () => { touch("touchstart", panel, [100, 100]); touch("touchmove", panel, [140, 110]); }, // a row of posters
    () => { touch("touchstart", panel, [100, 100]); touch("touchmove", panel, [100, 90]); }, //   scrolling down the movie
    () => { touch("touchstart", panel, [100, 100], 2); touch("touchmove", panel, [100, 300]); }, // pinch
    () => { touch("touchstart", document.querySelector("textarea"), [100, 100]); touch("touchmove", panel, [100, 300]); }, // typing
    () => { panel.scrollTop = 50; touch("touchstart", panel, [100, 100]); touch("touchmove", panel, [100, 300]); panel.scrollTop = 0; },
    () => { touch("touchstart", panel, [100, 100]); panel.scrollTop = 20; touch("touchmove", panel, [100, 300]); panel.scrollTop = 0; },
    () => { touch("touchstart", document.body, [100, 100]); touch("touchmove", panel, [100, 300]); }, // not on a movie
  ];
  for (const go of tries) {
    go();
    assert.equal(panel.style.transform, "");
    touch("touchend", panel);
  }
  assert.deepEqual(closed, []);
});

test("on a wide screen a drag never closes the movie, and a movie closed mid-drag is left alone", async (t) => {
  const wide = await phone(t, { wide: true });
  wide.touch("touchstart", wide.panel, [100, 100]);
  wide.touch("touchmove", wide.panel, [100, 300]);
  wide.touch("touchend", wide.panel);
  assert.deepEqual(wide.closed, []);
  assert.equal(wide.panel.style.transform, "");

  const { panel, closed, touch } = await phone(t);
  touch("touchstart", panel, [100, 100]);
  touch("touchmove", panel, [100, 300]);
  panel.remove(); // closed by ✕ meanwhile
  touch("touchend", panel);
  assert.deepEqual(closed, []);
});
