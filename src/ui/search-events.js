// The Search tab's own taps and keys (the older ones live in ui/events.js):
//   ✕ in the search box       empties it and keeps the cursor there
//   Esc in the search box     empties it; Esc again (already empty) leaves the box
//   Enter in the search box   on a phone, puts the keyboard away so you can see the results
//   Enter in the name box     (Filters) picks the closest name to what you typed
//   "Under 2 hours" and "Hidden gems" chips (and the other Quick picks)
//   Down arrow in the box     jumps to the first result, so you never need the mouse
//   Esc with Filters open     closes the Filters panel
//   typed a genre or decade   the offered button swaps the typed word for that filter
//   "See all" on Newest, and the "Browse by decade" chips
import { isPhone } from "./dom.js";
import { play } from "./sound.js";
import { peopleIndex, closestPerson, EXTRAS } from "../logic/filter.js";

export function bindSearchEvents({ ui, render, getCtx }) {
  // Emptying the box is done the way typing does it: change the box, then say "input".
  // The typing code in events.js and recent-searches.js hears that and does the rest.
  //
  // If you do this: only set ui.q = "" and redraw
  // Then this happens: Recent searches still thinks you're in the middle of typing the
  // old search, and the next thing you type replaces it in the list.
  const emptyBox = (box, focus = true) => {
    box.value = "";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    if (focus) box.focus();
  };
  const toTop = () => {
    try {
      window.scrollTo(0, 0);
    } catch { /* nothing to scroll */ }
  };

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-s]");
    if (!t) return;
    if (t.dataset.s === "q-clear") {
      const box = document.getElementById("q");
      if (box) emptyBox(box);
      play("click");
    }
    const v = t.dataset.v;
    const f = ui.filters;
    // "Looking for the genre?": the typed word becomes the filter, and the box is emptied
    // (without the cursor: on a phone that would pop the keyboard over the results).
    if (t.dataset.s === "typed-genre" || t.dataset.s === "typed-decade") {
      const key = t.dataset.s === "typed-genre" ? "genres" : "decades";
      if (!f[key].includes(v)) ui.filters = { ...f, [key]: [...f[key], v] };
      const box = document.getElementById("q");
      ui.q = "";
      if (box) emptyBox(box, false);
      play("click");
      render();
    }
    // "See all" on the Newest row: everything you haven't watched, newest first.
    if (t.dataset.s === "see-newest") {
      ui.filters = { ...f, status: "unseen" };
      ui.searchSort = "newest";
      toTop();
      play("click");
      render();
    }
    if (t.dataset.s === "decade") {
      if (!f.decades.includes(v)) ui.filters = { ...f, decades: [...f.decades, v] };
      toTop();
      play("click");
      render();
    }
    if (t.dataset.s === "extra" && Object.hasOwn(EXTRAS, t.dataset.v)) {
      const now = ui.filters.extras || [];
      ui.filters = { ...ui.filters, extras: now.includes(v) ? now.filter((x) => x !== v) : [...now, v] };
      play("click");
      render();
    }
  });

  // Esc closes the Filters panel. Listened for on the way DOWN the page (the `true`), so
  // this runs before the older Esc code and can see what was open at the moment of the press.
  //
  // If you do this: close Filters on every Esc
  // Then this happens: Esc on an open movie closes the movie AND the filters behind it,
  // and Esc in a full search box empties the box and shuts the panel in one go.
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !ui.filtersOpen || ui.tab !== "search") return;
    if (ui.sheet || ui.privacy || ui.starter || ui.settings || ui.profileEdit || ui.signIn) return;
    if (ev.target.id === "q" && ev.target.value) return;
    if (ev.target.id === "person-input" && ev.target.value) {
      ev.target.value = "";
      return;
    }
    ui.filtersOpen = false;
    render();
  }, true);

  document.addEventListener("keydown", (ev) => {
    const t = ev.target;
    if (t.id === "q") {
      if (ev.key === "Escape") {
        if (t.value) emptyBox(t);
        else t.blur();
      }
      if (ev.key === "Enter" && isPhone()) t.blur();
      // Down arrow: into the results. From there Tab and Enter do the rest.
      if (ev.key === "ArrowDown") {
        const first = document.querySelector("#view .hero [data-open], #view .results [data-open], #view .shelf [data-open]");
        if (first) {
          ev.preventDefault();
          first.focus();
        }
      }
    }
    // If you do this: only accept a name typed out in full (it used to)
    // Then this happens: "brad pit" + Enter does nothing, and it looks like the box is broken.
    if (t.id === "person-input" && ev.key === "Enter") {
      const hit = closestPerson(peopleIndex(getCtx().movies), t.value);
      if (!hit) return;
      ev.preventDefault();
      if (!ui.filters.people.includes(hit.name)) ui.filters = { ...ui.filters, people: [...ui.filters.people, hit.name] };
      t.value = "";
      render();
    }
  });
}
