// Two phone ways to close what's open (a movie, Settings, What we store...), besides ✕:
//   Back         the phone's Back button, or a Back swipe from the screen's edge
//   swipe down   drag a movie down from its top and let go
//
// ---- Back -----------------------------------------------------------------
// The browser keeps a list of the places you've been, and Back steps to the one before.
// A panel isn't a place: it opens over the tab, at the same address. So Back used to skip
// to the tab you were on before, and the movie stayed open on top of it.
//
// The fix: opening a panel adds one spare place to that list (same address, nothing
// reloads). Back now steps off the spare place, the page hears that ("popstate"), and
// closes the panel. The tab underneath doesn't change.
//
// If you do this: close with ✕ and leave the spare place in the list
// Then this happens: your next Back looks like it does nothing, because it only uses up
// the spare. So closing any other way steps off the spare place for you (history.back()).
import { isPhone } from "./dom.js";

// Any panel: a movie, Settings, What we store, the taste starter, Customize, the badge case.
export const panelOpen = (ui) => Boolean(ui.sheet || ui.privacy || ui.starter || ui.settings || ui.profileEdit || ui.badgeCase);

const MARK = "mmPanel";
const marked = () => {
  try {
    return Boolean(window.history.state?.[MARK]);
  } catch {
    return false;
  }
};
let leaving = false; // a step back of ours is on its way: don't ask for a second one
const stepOff = () => {
  if (leaving) return;
  leaving = true;
  setTimeout(() => {
    leaving = false;
  }, 800); // in case the browser never answers
  window.history.back();
};

//   isOpen  () => true while any panel is showing
//   close   closes it, with the usual slide-out
export function bindBack({ isOpen, close }) {
  window.addEventListener("popstate", () => {
    const ours = leaving; // this step back is the one we asked for when a panel closed
    leaving = false;
    // If you do this: treat our own step back like a press of Back (close whatever is open)
    // Then this happens: close a movie and tap another poster before the browser has stepped
    // back (a busy phone takes a moment), and the movie you just opened shuts again by itself.
    if (isOpen() && !marked() && ours) window.history.pushState({ [MARK]: true }, ""); // a new panel opened meanwhile: it gets its own spare place
    else if (isOpen() && !marked()) close();   // Back with a panel open: close the panel
    else if (!isOpen() && marked()) stepOff(); // landed on a spare place with nothing open: keep going
  });
}

// Called after every draw: is a panel showing?
// The check waits a moment so a tab change made in the same breath as a close goes first.
//
// If you do this: step back right away when a panel closes
// Then this happens: pressing "/" with a movie open closes it, jumps to Search, and then
// the late step back drags you off Search again.
export function syncBack(isOpen) {
  try {
    if (isOpen() && !marked()) window.history.pushState({ [MARK]: true }, "");
    else if (!isOpen() && marked()) setTimeout(() => {
      try {
        if (!isOpen() && marked()) stepOff();
      } catch { /* same as below */ }
    }, 0);
  } catch { /* this page isn't allowed to touch the list (some embedded pages): Back works the old way */ }
}

// ---- swipe down -----------------------------------------------------------
// On a phone a movie slides up from the bottom, so dragging it back down closes it. It only
// starts when the movie is scrolled to its very top; anywhere else a drag down is you
// scrolling back up.
const FAR_ENOUGH = 90; // px dragged before letting go closes it

export function bindSwipeClose({ close }) {
  let drag = null; // { panel, x, y, on, dy }
  const end = (shut) => {
    const d = drag;
    drag = null;
    if (!d?.on || !d.panel.isConnected) return;
    const bg = document.querySelector("#sheet .sheet-bg");
    if (shut) {
      // fades out from where you let go
      close();
      return;
    }
    d.panel.style.transition = "transform .18s ease";
    d.panel.style.transform = "";
    if (bg) bg.style.opacity = "";
    setTimeout(() => {
      if (d.panel.isConnected) d.panel.style.transition = "";
    }, 200);
  };
  document.addEventListener("touchstart", (ev) => {
    drag = null;
    if (ev.touches.length !== 1 || !isPhone()) return;
    const panel = ev.target.closest?.("#sheet .sheet");
    if (!panel || panel.scrollTop > 0 || ev.target.closest("textarea, input, select")) return;
    drag = { panel, x: ev.touches[0].clientX, y: ev.touches[0].clientY, on: false, dy: 0 };
  }, { passive: true });
  document.addEventListener("touchmove", (ev) => {
    if (!drag) return;
    const dx = ev.touches[0].clientX - drag.x;
    const dy = ev.touches[0].clientY - drag.y;
    if (!drag.on) {
      // Sideways (a row of posters) or upwards (scrolling down the movie): not a close.
      if (dy < -4 || (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) || drag.panel.scrollTop > 0) {
        drag = null;
        return;
      }
      if (dy < 10) return;
      drag.on = true;
      drag.panel.style.transition = "none";
    }
    drag.dy = Math.max(0, dy);
    drag.panel.style.transform = `translateY(${drag.dy}px)`;
    const bg = document.querySelector("#sheet .sheet-bg");
    if (bg) bg.style.opacity = String(Math.max(0.35, 1 - drag.dy / 500));
  }, { passive: true });
  document.addEventListener("touchend", () => end(Boolean(drag && drag.dy >= FAR_ENOUGH)), { passive: true });
  document.addEventListener("touchcancel", () => end(false), { passive: true });
}
