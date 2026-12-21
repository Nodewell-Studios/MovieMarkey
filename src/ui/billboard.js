// Home's billboard: the big pick at the top moves through Markey's top 5 picks, a new one
// fading in every 8 seconds. ui/shelves.js draws it (billboard); this file decides WHEN it
// moves. The picks are the same ranking as before (logic/for-you/recommend.js): no AI here.
//
// It waits while you:
//   - point at it, use the keyboard on it, or hold a finger on it (so it never moves mid-tap)
//   - have a movie or Settings open on top, scroll it off the screen, or switch browser tabs
// and it starts counting from zero again afterwards, so you always get a full 8 seconds.
// With animations off (Settings, or the device's "reduce motion") it never moves by itself.
// The dots and a sideways swipe still work. The pause button (computers) stops it for the
// rest of the visit, and the number keys 1 to 5 jump to a pick while the keyboard is on it.
//
// If you do this: redraw the whole page each time the billboard moves
// Then this happens: no fade (brand new HTML can't fade in from the old one), and every
// row of posters loses its scroll arrows and hover for a blink.
// So a move only flips classes on what's already drawn, and saves the spot in ui.billboard
// so the next real redraw shows the same pick.
import { motionOff, getPrefs } from "./settings/prefs.js";
import { fillMovieArt } from "./movie-art.js";

export const BILLBOARD_PICKS = 5;
const EVERY = 8000; // how long each pick shows, in ms
const TICK = 500;   // how often the clock is checked

// Which pick to show when Home is drawn: the movie that was showing if it's still a top
// pick, otherwise the same spot (so after "Not interested" the next pick slides into place).
//   state  ui.billboard: { at, id }
//   ids    the movie ids on the billboard now, best first
export function billboardSpot(state, ids) {
  if (!ids.length) return 0;
  const i = ids.indexOf(state?.id);
  return i >= 0 ? i : Math.min(Math.max(0, state?.at || 0), ids.length - 1);
}

let ui = null;
let quiet = 0;    // ms the pick on screen has been showing with nobody touching it
let held = false; // a finger or the mouse button is down on the billboard

const board = () => document.querySelector(".billboard");
const inBoard = (el) => Boolean(el?.closest?.(".billboard"));
// Old browsers (and the test browser) don't know every selector: unknown counts as "no".
const matches = (el, sel) => {
  try {
    return el.matches(sel);
  } catch {
    return false;
  }
};
const holds = (el, sel) => {
  try {
    return Boolean(el.querySelector(sel));
  } catch {
    return false;
  }
};
const canHover = () => {
  try {
    return window.matchMedia("(hover:hover)").matches;
  } catch {
    return false;
  }
};

function waiting(bb) {
  if (held || ui?.bbPaused || motionOff() || !getPrefs().billboardAuto || document.hidden) return true;
  if (document.body.classList.contains("no-scroll")) return true; // a movie or Settings is open on top
  if (canHover() && matches(bb, ":hover")) return true;           // phones have no "pointing at"
  if (holds(bb, ":focus-visible")) return true;                   // the keyboard is on it
  const r = bb.getBoundingClientRect();
  return r.height > 0 && r.bottom < 140; // scrolled away, under the header
}

// Show pick number i (it wraps around: after the last comes the first).
export function showPick(i) {
  const bb = board();
  const slides = bb ? [...bb.querySelectorAll(".bb-slide")] : [];
  if (!slides.length || !Number.isFinite(i)) return;
  const at = ((Math.trunc(i) % slides.length) + slides.length) % slides.length;
  slides.forEach((s, k) => {
    s.classList.toggle("on", k === at);
    s.toggleAttribute("inert", k !== at); // the hidden picks can't be tabbed to or tapped
  });
  bb.querySelectorAll(".bb-dot").forEach((d, k) => {
    d.classList.toggle("on", k === at);
    if (k === at) d.setAttribute("aria-current", "true");
    else d.removeAttribute("aria-current");
  });
  // "Next: <title>" beside the arrows always names the pick that comes after this one.
  const next = bb.querySelector(".bb-next b");
  if (next) next.textContent = slides[(at + 1) % slides.length].querySelector(".hero-t")?.textContent || "";
  if (ui) ui.billboard = { at, id: slides[at].dataset.pick || null };
  quiet = 0;
  fillMovieArt(bb); // the big movie art of this pick and the next (ui/movie-art.js)
}

function step(dir) {
  const slides = [...(board()?.querySelectorAll(".bb-slide") || [])];
  if (slides.length > 1) showPick(slides.findIndex((s) => s.classList.contains("on")) + dir);
}

// The dot of the pick that's showing fills up as its 8 seconds run out, so you can see
// when the next one is coming. It empties while the billboard waits (see waiting), and
// stays full when the billboard never moves by itself (animations off).
function fill(bb) {
  const p = motionOff() ? "1" : String(Math.min(1, quiet / (EVERY - TICK)));
  if (bb.style.getPropertyValue("--p") !== p) bb.style.setProperty("--p", p); // waiting or still: the page doesn't change
}

function tick() {
  const bb = board();
  if (!bb) {
    quiet = 0;
    return;
  }
  if (waiting(bb)) {
    quiet = 0;
    fill(bb);
    return;
  }
  quiet += TICK;
  if (quiet >= EVERY) step(1);
  fill(bb);
}

// After a move from the keyboard, the button you were on belongs to a pick that's now
// hidden. Put the keyboard on the same button of the pick that's showing.
function followFocus(bb, was) {
  const old = was?.closest?.(".bb-slide");
  if (!old || old.classList.contains("on")) return;
  const i = [...old.querySelectorAll("button")].indexOf(was);
  const now = [...bb.querySelectorAll(".bb-slide.on button")];
  (now[i] || now[0])?.focus({ preventScroll: true });
}

export function bindBillboard(screen) {
  ui = screen;
  setInterval(tick, TICK);
  // The arrows at the bottom right (computers): the pick before, the pick after.
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-bbstep]");
    if (t) step(Number(t.dataset.bbstep) < 0 ? -1 : 1);
    // The pause button: the billboard stays on this pick until you press it again. The
    // arrows, dots and swipes still work. It's remembered in ui.bbPaused for this visit.
    const p = ev.target.closest?.("[data-bbpause]");
    if (p && ui) {
      ui.bbPaused = !ui.bbPaused;
      quiet = 0;
      p.setAttribute("aria-pressed", String(ui.bbPaused));
      p.setAttribute("aria-label", ui.bbPaused ? "Start the billboard moving again" : "Stop the billboard moving");
      p.title = ui.bbPaused ? "Play" : "Pause";
    }
    // "Next: <title>" is a button too: it shows that pick.
    if (ev.target.closest?.(".bb-next")) step(1);
  });
  // Keyboard: with the billboard in focus, the left and right arrow keys change the pick.
  document.addEventListener("keydown", (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    const dir = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    const was = document.activeElement;
    const bb = board();
    if (!bb || !inBoard(was)) return;
    // The number keys 1 to 5 jump straight to that pick.
    const n = /^[1-9]$/.test(ev.key) ? Number(ev.key) : 0;
    if (n && n <= bb.querySelectorAll(".bb-slide").length) {
      showPick(n - 1);
      followFocus(bb, was);
      return;
    }
    if (!dir) return;
    ev.preventDefault();
    step(dir);
    followFocus(bb, was);
  });
  // Holding down on it (mouse or finger) keeps it still until you let go.
  document.addEventListener("pointerdown", (ev) => {
    held = inBoard(ev.target);
  }, { passive: true });
  for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => {
    held = false;
    quiet = 0;
  }, { passive: true });
  // Phones: swipe sideways for the next or previous pick. Mostly-sideways only, so
  // scrolling down the page over the billboard never flips it.
  let from = null;
  document.addEventListener("touchstart", (ev) => {
    const t = ev.touches.length === 1 && inBoard(ev.target) ? ev.touches[0] : null;
    from = t ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  document.addEventListener("touchend", (ev) => {
    const t = ev.changedTouches[0];
    if (!from || !t) return;
    const dx = t.clientX - from.x;
    const dy = t.clientY - from.y;
    from = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });
}
