// Home draws its first rows straight away, and builds the rest only as you scroll toward
// them (NOD-514). A row that waits keeps its title (so screen readers can still jump
// through every row by heading) and a few grey stand-in posters that hold its height, so
// nothing below it jumps when the real posters go in.
//
// If you do this: build every row's posters when Home opens
// Then this happens: an old phone makes all ~5,800 pieces of Home at once, which took
// 3.6 s and froze the screen for 1.5 s on an iPhone 8 Plus, for rows nobody had scrolled to.
//
// If you do this: put the posters in by redrawing the whole tab
// Then this happens: every row that comes near rebuilds all of Home again, so scrolling
// freezes instead of opening. A row is filled in on its own, and the tab's saved drawing
// (app.js lastMain) is told, so the next redraw sees nothing changed.

// How far ahead a row is built: about one and a half screens above or below the one you see.
const AHEAD = "150% 0px";
// Grey stand-ins: enough to fill a row on a wide screen.
const STAND_INS = 8;
const GHOSTS = `<div class="card wait-card" aria-hidden="true"><span class="wait-poster"></span><p class="cap">&nbsp;</p></div>`.repeat(STAND_INS);

const filled = new Set();  // rows already built on this visit to Home: a redraw draws them in full
const waiting = new Map(); // row id -> its posters' HTML, ready to go in
let hooks = { onFill: () => {} };
let near = null;
let queue = [];
let pumping = false;

// Browsers without IntersectionObserver (and the jsdom tests) draw every row in full. The
// app's other "do it in steps" tricks (ui/app/app.js: think first, draw Home a part at a time)
// follow the same rule, so there is one switch between "in steps" and "all in one go".
export const canWait = () => typeof window !== "undefined" && "IntersectionObserver" in window;

// The row exactly as a full draw writes it, and as a waiting draw writes it.
const fullRow = (id, cards) => `<div class="row" id="${id}">${cards}</div>`;
const waitRow = (id) => `<div class="row" id="${id}" data-later aria-busy="true">${GHOSTS}</div>`;

// shelf() asks this for a row that may wait (Home only). Gives back the row's HTML.
export function row(id, cards, later) {
  if (!later || filled.has(id) || !canWait()) return fullRow(id, cards);
  waiting.set(id, cards);
  return waitRow(id);
}

// A fresh visit to Home: rows wait again, so coming back to Home is quick too.
export function startOver() {
  filled.clear();
  waiting.clear();
  queue = [];
}

// app.js: told about each row put in, so it can keep its saved drawing in step and mark
// the row's arrows (ui/rails.js).
export function bindLaterRows(h) {
  hooks = { ...hooks, ...h };
}

function fill(el) {
  if (!el?.isConnected || !el.hasAttribute("data-later")) return;
  const cards = waiting.get(el.id);
  if (cards == null) return;
  el.innerHTML = cards;
  el.removeAttribute("data-later");
  el.removeAttribute("aria-busy");
  filled.add(el.id);
  near?.unobserve(el);
  hooks.onFill(waitRow(el.id), fullRow(el.id, cards), el);
}

// One row per frame, so building rows never freezes scrolling.
function pump() {
  if (pumping) return;
  pumping = true;
  requestAnimationFrame(() => setTimeout(() => {
    pumping = false;
    fill(queue.shift());
    if (queue.length) pump();
  }, 0));
}

// Rows already near the screen go in at once: Tab jumps past a row with nothing in it.
function flush() {
  while (queue.length) fill(queue.shift());
}

// After each draw: watch the rows that are waiting.
export function watchLaterRows(view) {
  near?.disconnect();
  near = null;
  // The line of rows waiting to be built is emptied on purpose. Home goes on the page over
  // several frames (ui/app/parts.js) and this runs after each one, so no row is built in the
  // middle of them: the new watcher reports the rows near the screen again once they stop.
  //
  // If you do this: keep the line going between those frames
  // Then this happens: a frame carries its share of Home AND a whole row of posters, about
  // 0.3 s of work on an old iPhone instead of 0.15 s (measured, NOD-516).
  queue = [];
  const rows = view.querySelectorAll(".row[data-later]");
  if (!rows.length || !canWait()) return;
  near = new IntersectionObserver((hits) => {
    for (const h of hits) if (h.isIntersecting && !queue.includes(h.target)) queue.push(h.target);
    if (queue.length) pump();
  }, { rootMargin: AHEAD });
  rows.forEach((r) => near.observe(r));
}

// The keyboard: Tab never skips a row that's about to be built, and landing on a waiting
// row's title link (a screen reader jumping by heading, say) builds that row straight away.
export function bindLaterKeys(doc) {
  doc.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab" && queue.length) flush();
  }, true);
  doc.addEventListener("focusin", (ev) => {
    const r = ev.target instanceof Element && ev.target.closest(".shelf")?.querySelector(".row[data-later]");
    if (r) fill(r);
  });
}
