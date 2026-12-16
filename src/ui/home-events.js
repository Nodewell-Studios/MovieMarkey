// Clicks that only Home has (NOD-424): Shuffle on "Top picks for you", "See all" on a genre
// row, "Dismiss all" on recommendations from friends, and "Back to top" at the very end.
// They carry data-home="...", which ui/events.js doesn't look for, so the two files never
// both act on one click.
import { EMPTY_FILTERS } from "../logic/filter.js";
import { SHUFFLE_PAGES } from "../logic/for-you/home-extra.js";
import { motionOff } from "./settings/prefs.js";

export function bindHome({ store, ui, render, toast }) {
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-home]");
    if (!t) return;
    const what = t.dataset.home;
    if (what === "tonight") {
      // Tile on Home: open Pick for tonight in the Library, where the panel lives.
      ui.tonight = { time: "any", skip: 0 };
      if (location.hash === "#library") render();
      else location.hash = "#library";
      window.scrollTo(0, 0);
    } else if (what === "scroll") {
      // Tile on Taste: glide down to a shelf on the same page (data-to is a CSS selector like ".lst-shelf" or "#nights").
      document.querySelector(t.dataset.to)?.scrollIntoView({ behavior: motionOff() ? "auto" : "smooth", block: "start" });
    } else if (what === "shuffle") {
      // The next 14 picks; after the last batch it comes back round to the best ones.
      ui.recsPage = ((ui.recsPage || 0) + 1) % SHUFFLE_PAGES;
      // The redraw keeps each row's scroll spot, so wind this one back to its start first.
      // (It also keeps the keyboard on this button, because the button has an id.)
      const row = document.getElementById("row-recs");
      if (row) row.scrollLeft = 0;
      render();
    } else if (what === "genre") {
      // Search, showing only this genre, best guesses for you first.
      ev.preventDefault();
      ui.q = "";
      ui.filters = { ...EMPTY_FILTERS, genres: [t.dataset.genre] };
      ui.searchSort = "guess";
      ui.searchMore = null;
      if (location.hash === "#search") render();
      else location.hash = "#search";
      window.scrollTo(0, 0);
    } else if (what === "inbox-clear") {
      // Each one is marked "dismissed", exactly like pressing Dismiss on every card.
      const ids = (t.dataset.recs || "").split(",").filter(Boolean);
      if (!ids.length) return;
      const seen = { ...store.state.me.seen };
      for (const id of ids) seen[id] = "dismissed";
      // One save for all of them, not one each.
      if (store.patchMe({ seen }) === false) toast("This page is read-only for you");
      else toast(`Dismissed ${ids.length} recommendations`);
    } else if (what === "top") {
      window.scrollTo({ top: 0, behavior: motionOff() ? "auto" : "smooth" });
    }
  });
}
