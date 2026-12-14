// A tab drawn a part at a time: the wiring between the app's draw (ui/app.js) and the part
// patcher (ui/parts.js). Only Home is drawn this way so far: it's the long tab.
//
//   parts   { tab: (ctx) => [{ key, html }] }, one element per part (views/home.js homeParts)
//   dress   (html, key) => html: the ⓘ icons and glass dropdowns a part gets
//   wired   (view) => called after a later frame changed the page: wire up arrows and posters
//   broke   () => a part couldn't be drawn by itself: the app redraws the tab the plain way
//   asks    () => how many redraws have been asked for so far
//   viewKey () => which screen the tab shows; skip(key) => true while a panel covers the tab
//   fresh   (key) => called before parts are written: lets a fresh visit start its rows over
//
// If you do this: take a tab out of `parts`
// Then this happens: it still works, drawn the plain way: the whole tab's HTML swapped at once.
import { esc } from "./dom.js";
import { createParts, sameDrawing } from "./parts.js";
import { keeping } from "./keeping.js";

// What other code writes on the page after a draw, which is not a change to the drawing
// (ui/parts.js): the row arrows' marks and page dashes (ui/rails.js), and the billboard's
// filling dot, a style on the billboard itself (ui/billboard.js).
const ROW_MARKS = new Set(["data-start", "data-end", "data-at"]);
export const RULES = {
  loose: (el, name) => ROW_MARKS.has(name) || (name === "style" && el.matches(".billboard")),
  own: ".shelf-h > .pages",
};

export function createTabParts({ parts, ui, getCtx, viewKey, asks, skip, fresh, dress, wired, broke }) {
  let patcher = null;
  let broken = false; // a part couldn't go on the page by itself: the plain way from now on (until a reload)
  let ahead = null;   // { ctx, key, asks, look, list }: the tab's parts, written just ahead of the draw
  // What the billboard changes by itself, without asking for a redraw (ui/billboard.js).
  const look = () => `${ui.billboard}:${ui.bbPaused}`;
  const of = (tab) => (broken ? null : parts[tab] || null);
  return {
    of,
    // The last step of the thinking (ui/in-steps.js): the tab's parts, written out as HTML
    // just ahead of the draw that puts them on the page. Writing Home's HTML takes an old
    // iPhone a tenth of a second, and putting it on the page about as long again; apart,
    // neither is a freeze. Answers 1 when it wrote them, 0 when there was nothing to write.
    ahead() {
      ahead = null;
      const partsOf = of(ui.tab);
      const key = viewKey();
      if (!partsOf || skip(key)) return 0;
      fresh(key);
      const ctx = getCtx();
      ahead = { ctx, key, asks: asks(), look: look(), list: partsOf(ctx) };
      return 1;
    },
    // The parts written ahead, but only if nothing has happened since: no new redraw was
    // asked for (a tap, new data), the billboard hasn't moved, and the saved data is the same. Otherwise null, and the
    // draw writes them itself, as it does when there was no thinking to do.
    //
    // If you do this: use the parts written ahead without that check
    // Then this happens: a tap that lands in between (Shuffle, say) is drawn one redraw late.
    take(ctx, key) {
      const a = ahead;
      ahead = null;
      return a && a.ctx === ctx && a.key === key && a.asks === asks() && a.look === look() ? a.list : null;
    },
    // Puts the parts on the page. Answers false when the tab must be drawn the plain way.
    draw(view, list) {
      patcher ??= createParts({
        view, dress, same: sameDrawing, keeping, rules: RULES,
        wrote: () => wired(view),
        failed: (e) => { console.error(e); broken = true; broke(); },
      });
      if (patcher.draw(list)) return true;
      broken = true;
      return false;
    },
    // The view is being drawn some other way (another tab, the sign-in screen): let go.
    stop() { patcher?.stop(); },
    // A row was filled in on the page itself (ui/later-rows.js): the saved drawings follow.
    patch(from, to) {
      patcher?.patch(from, to);
      for (const p of ahead?.list || []) if (p.html.includes(from)) p.html = p.html.replace(from, () => to);
    },
  };
}

// Every page gets one main heading. Screen reader users jump by heading, and "heading
// level 1" is how they find where the page starts. Tabs whose own headings start smaller
// get an invisible one with the tab's name (.sr = for screen readers only).
export function mainHeading(view, name) {
  const ours = view.querySelector(":scope > h1.sr[data-tab-name]");
  const real = [...view.querySelectorAll("h1")].some((h) => h !== ours);
  if (real) { ours?.remove(); return; } // a part with its own heading arrived (Home's billboard)
  if (ours) { if (view.firstElementChild !== ours) view.prepend(ours); return; } // a new first part went in above it
  view.insertAdjacentHTML("afterbegin", `<h1 class="sr" data-tab-name>${esc(name)}</h1>`);
}
