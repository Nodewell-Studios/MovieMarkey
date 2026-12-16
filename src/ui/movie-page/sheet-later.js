// The movie page's two bottom rows (More like this, More from this director) are put INTO
// the page that's already showing, a moment after it opens (NOD-517).
//
// If you do this: draw the whole movie page again to add them (it used to)
// Then this happens: an old phone writes, styles and lays out the whole page a second time
// a split second after showing it. That second draw was the longest freeze of opening a
// movie (about 0.23 s on the iPhone 8 test).
//
//   slot     () => the #sheet element
//   drawing  () => the HTML the app last drew there; put(html) tells it what's there now
//   dress    (html) => html: the finishing touches the page's HTML gets (ⓘ icons)
//   wired    (elements) => the rows are on the page: wire up their arrows and posters
//   redraw   () => the old way, for when the rows can't be put in place
import { sheetRows, sheetWarm, sheetFull, LATER_SPOT } from "./sheet.js";
import { warmClock } from "../../logic/sheet-text.js";

const WAIT = 30; // ms after the page is drawn: it gets to show first

export function createSheetFiller({ ui, getCtx, slot, drawing, put, dress, wired, redraw }) {
  let job = 0;
  // A closed page forgets its rows, so the next time that movie opens it's quick again.
  //
  // If you do this: leave this out
  // Then this happens: open the same movie twice in a row and the second time its page is
  // drawn with both rows in the first go, which is the slow way this file is here to avoid.
  document.addEventListener("mm-drawn", () => {
    if (!ui.sheet) sheetFull(null);
  });
  // The movie page's "ends around 11:40 PM" needs the browser's clock writer, which is slow
  // to make the first time: it's made here, once the first screen is up and things are quiet.
  document.addEventListener("mm-landed", () => setTimeout(warmClock, 1200), { once: true });

  // id: the movie whose page was just drawn with a spot for its rows (ui/movie-page/sheet.js sheetLater).
  return function fill(id) {
    if (!id) return;
    const mine = ++job;
    const spot = () => (mine === job && ui.sheet === id ? slot().querySelector(".sh-later") : null);
    const whole = () => {
      if (mine !== job) return;
      sheetFull(id);
      if (ui.sheet === id) redraw();
    };
    // Three short steps, not one long one. The first two only think (nothing on the page
    // changes), so they run between frames; the third changes the page, at a frame.
    //
    // If you do this: run the thinking steps at a frame too (requestAnimationFrame)
    // Then this happens: a redraw due at that same frame (the movie's cast just arrived) and
    // the step run back to back as one long freeze.
    const safe = (fn) => () => {
      try {
        fn();
      } catch (e) {
        console.error(e);
        whole();
      }
    };
    const soon = (fn) => setTimeout(safe(fn), 0);
    const next = (fn) => requestAnimationFrame(safe(fn));
    setTimeout(() => next(() => soon(() => {
      if (!spot()) return; // closed, another movie, or a newer draw started this again
      const ctx = getCtx();
      const was = drawing();
      if (!was?.includes(LATER_SPOT)) {
        whole();
        return;
      }
      // Something was saved or redrawn between two steps (the cast arrived): start over with
      // what's true now. The steps already done are remembered, so that's quick.
      const still = () => (getCtx() === ctx && drawing() === was ? spot() : null);
      const again = () => {
        if (spot()) fill(id);
      };
      // Step 1: find the movies closest to this one (it goes through every movie).
      sheetWarm(ctx, id);
      soon(() => {
        // Step 2: write the rows' HTML. Nothing on the page changes yet.
        if (!still()) {
          again();
          return;
        }
        const rows = sheetRows(ctx, id);
        const fresh = document.createElement("template");
        fresh.innerHTML = dress(rows);
        next(() => {
          // Step 3: they go where the spot is.
          const hole = still();
          if (!hole) {
            again();
            return;
          }
          const added = [...fresh.content.children];
          hole.replaceWith(fresh.content);
          sheetFull(id);
          put(was.replace(LATER_SPOT, () => rows)); // what a page drawn with its rows is: the next redraw finds nothing to change
          wired(added);
        });
      });
    })), WAIT);
  };
}
