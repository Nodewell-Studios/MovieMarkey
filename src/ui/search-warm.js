// Gets Search ready ahead of the tap (ui/app/app.js calls this after each draw of a tab).
//
// On Search itself: every movie's search text is got ready while the page is idle, so the
// first letter typed is quick. On any other tab: once things have been quiet for 2 seconds,
// Search's rows are worked out too, a slice at a time, so tapping Search only has to draw them.
//
// If you do this: work it out only when Search is tapped
// Then this happens: the tap waits for ~10,000 movies to be sorted into rows (a third of a
// second on an old iPhone) before anything shows.
import { prepareSearch } from "../logic/catalog.js";
import { warmSearch } from "./views/search.js";
import { inSlices } from "./app/in-steps.js";
import { canWait } from "./later-rows.js";

const SLICE = 1500;  // movies whose search text is got ready per turn
const QUIET = 2000;  // ms without a redraw before Search is warmed from another tab

//   ready  () => true when the tabs are showing (signed in, movies loaded)
export function createSearchWarmer({ ui, getCtx, ready }) {
  let textReady = false;
  let timer = null;
  let warming = null; // the saved data whose rows are being worked out right now
  const texts = (movies) => inSlices(movies.length, SLICE, (from, to) => prepareSearch(movies, from, to));
  // Search's rows, a slice per turn (all at once where nothing is drawn in steps: the tests).
  const rows = (c) => {
    if (warming === c) return;
    warming = c;
    const more = warmSearch(c);
    const turn = () => {
      if (getCtx() !== c) {
        // saved data changed: the next quiet spell starts over
        if (warming === c) warming = null;
        return;
      }
      let left = more();
      while (left && !canWait()) left = more();
      if (left) {
        setTimeout(turn, 0);
        return;
      }
      warming = null;
      // "mm-search-warm": Search's rows are ready ahead of the tap (the tests and the speed
      // tools wait for this instead of guessing how long the quiet spell and slices take).
      document.dispatchEvent(new CustomEvent("mm-search-warm"));
      if (!textReady) {
        textReady = true;
        setTimeout(() => texts(c.movies), 0);
      }
    };
    turn();
  };
  return (ctx) => {
    if (ui.tab !== "search") {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (ui.tab === "search" || !ready()) return;
        rows(getCtx());
      }, QUIET);
    }
    if (ui.tab === "search" && !textReady) {
      textReady = true;
      (window.requestIdleCallback || setTimeout)(() => texts(ctx.movies));
    }
  };
}
