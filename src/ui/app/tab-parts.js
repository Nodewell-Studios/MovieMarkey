// A tab drawn a part at a time: the wiring between the app's draw (ui/app/app.js) and the part
// patcher (ui/app/parts.js). Only Home is drawn this way so far: it's the long tab.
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
import { esc } from "../dom.js";
import { createParts, sameDrawing } from "./parts.js";
import { keeping } from "./keeping.js";

// What other code writes on the page after a draw, which is not a change to the drawing
// (ui/app/parts.js): the row arrows' marks and page dashes (ui/rails.js), the billboard's
// filling dot, a style on the billboard itself (ui/billboard.js), and the billboard's big
// movie art inside .hero-backdrop (ui/movie-art.js).
const ROW_MARKS = new Set(["data-start", "data-end", "data-at", "data-near"]); // data-near: a poster near the screen (ui/app/app.js watchPosters)
// A text box that already shows what the new drawing wants is left alone too (Search's box
// while you type): its `value` in the HTML is only what it started with. A box left alone
// has that `value` brought up to date (kept), so the next drawing is compared with this one.
//
// If you do this: swap the search box for a new one on every letter
// Then this happens: the keyboard's box is pulled out from under your fingers on each letter;
// a letter typed in that instant can be lost, and some phones close the keyboard.
//
// If you do this: leave `kept` out
// Then this happens: type "dar", press the ✕, and the box still says "dar": its HTML value
// was "" all along, so the empty box the new drawing asks for looks like no change.
const wanted = (fresh) => fresh.getAttribute("value") ?? "";
const boxShowsIt = (el, name, fresh) => name === "value" && el.tagName === "INPUT" && el.value === wanted(fresh);
export const RULES = {
  loose: (el, name, fresh) => ROW_MARKS.has(name) || (name === "style" && el.matches(".billboard")) || boxShowsIt(el, name, fresh),
  own: ".shelf-h > .pages, .hero-backdrop",
  kept: (el, fresh) => { if (el.tagName === "INPUT" && el.getAttribute("value") !== fresh.getAttribute("value")) el.setAttribute("value", wanted(fresh)); },
};

export function createTabParts({ parts, ui, getCtx, viewKey, asks, skip, fresh, dress, wired, broke }) {
  let patcher = null;
  const broken = new Set(); // tabs with a part that couldn't go on the page by itself: those are drawn the plain way from now on (until a reload)
  let ahead = null;   // { ctx, key, asks, look, list }: the tab's parts, written just ahead of the draw
  // What changes without asking for a redraw: the billboard by itself (ui/billboard.js), and
  // the search box, where a typed letter is put in ui.q at once but drawn a moment later.
  //
  // If you do this: leave ui.q out
  // Then this happens: parts written for "d" are drawn after you've typed "da", the box is
  // set back to "d", and the "a" is gone.
  //
  // Every typed letter counts too, in any box: a box can put what you typed in `ui` without
  // asking for a redraw (the Diary's day box, Library's find box for a moment).
  //
  // If you do this: leave `typed` out
  // Then this happens: a redraw is on its way (a friend's rating arrived) while you type a
  // day in the Diary; the parts written a frame earlier still hold the day before your last
  // key, and drawing them puts the box back to it.
  let typed = 0;
  if (typeof document !== "undefined") document.addEventListener("input", () => {
    typed += 1;
  }, true);
  const look = () => `${ui.billboard?.at}:${ui.billboard?.id}:${ui.bbPaused}:${ui.q}:${typed}`;
  // A tab's parts, each named after the screen it's on as well ("friends-<id>-profile").
  // A tab may answer null: this screen of it is drawn the plain way (the Friends list).
  //
  // If you do this: let two screens share part names (one friend's page and the next one's)
  // Then this happens: going from one to the other, the new page is patched over the old one
  // piece by piece, and for a few frames you see one friend's top with the other's movies.
  const named = (list, key) => list && list.map((part) => ({ ...part, key: `${key.replace(/[^A-Za-z0-9_]+/g, "-")}${part.key}` }));
  const of = (tab) => (broken.has(tab) || !parts[tab] ? null : (ctx) => named(parts[tab](ctx), viewKey()));
  const landed = () => {
    if (!patcher?.busy) document.dispatchEvent(new CustomEvent("mm-landed"));
  };
  return {
    of,
    // Tells whoever needs the WHOLE tab on the page (the Stats calendar's scroll spot, a box
    // to put the cursor in) that it is: "mm-landed". ui/app/app.js calls this after every draw;
    // while parts are still going in over the next frames nothing is said until the last one.
    //
    // If you do this: listen for "mm-drawn" instead (it comes after the first frame's parts)
    // Then this happens: on an old phone the thing you're looking for isn't on the page yet.
    landed,
    // The last step of the thinking (ui/app/in-steps.js): the tab's parts, written out as HTML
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
    // Would the draw have to write this tab's parts itself right now? Then the app writes
    // them in a step of its own first (ui/app/app.js shouldThink), also when nothing was saved:
    // a tap on a tab, a letter typed in Search.
    //
    // If you do this: leave this out
    // Then this happens: on a tap, writing the tab's HTML and putting its first pieces on the
    // page happen in one go again, which is most of the freeze on an old phone (NOD-517).
    stale() {
      const key = viewKey();
      if (!of(ui.tab) || skip(key)) return false;
      return !(ahead && ahead.key === key && ahead.asks === asks() && ahead.look === look() && ahead.ctx === getCtx());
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
    // Is some of the tab still waiting for its frame?
    get busy() { return Boolean(patcher?.busy); },
    // Puts the parts on the page. Answers false when the tab must be drawn the plain way.
    draw(view, list) {
      patcher ??= createParts({
        view, dress, same: sameDrawing, keeping, rules: RULES,
        wrote: () => {
          wired(view);
          landed();
        },
        failed: (e) => {
          console.error(e);
          broken.add(ui.tab);
          broke();
        },
      });
      if (patcher.draw(list)) return true;
      broken.add(ui.tab);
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
  if (real) {
    // a part with its own heading arrived (Home's billboard)
    ours?.remove();
    return;
  }
  if (ours) {
    // a new first part went in above it
    if (view.firstElementChild !== ours) view.prepend(ours);
    return;
  }
  view.insertAdjacentHTML("afterbegin", `<h1 class="sr" data-tab-name>${esc(name)}</h1>`);
}

// Slides a tab in when you switch to it. The browser's own animation call starts it without
// the page being measured first.
//
// If you do this: restart a CSS animation the old way (remove the class, read
// view.offsetWidth, add the class)
// Then this happens: reading offsetWidth makes the phone style and lay out everything just
// put on the page right there, inside the draw, before it can show anything.
export function slideIn(view) {
  if (typeof view.animate === "function") {
    view.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: "ease-out" });
    return;
  }
  view.classList.remove("enter");
  void view.offsetWidth;
  view.classList.add("enter");
}
