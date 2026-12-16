// The Series page's own clicks and typing (NOD-432). Its buttons carry data-series="...",
// which ui/events.js doesn't look for, so the two files never both act on one click.
// Watched / Mark it / opening a movie use the same data-status and data-open as everywhere
// else, so they're handled by events.js and nothing is written twice.
//
// It also reads which series is open from the address: #series is the list,
// #series/the-matrix is one series. That makes the browser's Back button and shared
// links work with no extra code.
import { franchiseById, seriesProgress } from "../../logic/franchises.js";
import { FRESH_PAGE } from "../views/series.js";
import { closeSeriesParty } from "./series-party.js";

// "#series/the-matrix" -> "the-matrix"; anything else -> null.
export function seriesFromHash(hash) {
  const [tab, id] = String(hash || "").replace(/^#/, "").split("/");
  if (tab !== "series" || !id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

// Every movie of the series that's on neither of your lists goes on your Marked list,
// in ONE change.
//
// If you do this: call store.setStatus() once per movie instead
// Then this happens: marking the James Bond series changes your list 25 times in a row,
// each one asking the page to work out your picks again, and the tap feels stuck.
function markRest(id, { store, toast, getCtx }) {
  const f = franchiseById(id);
  if (!f) return;
  const ctx = getCtx();
  const p = seriesProgress(f, { entries: ctx.state.me.entries, byId: ctx.byId });
  const add = (p?.items || []).filter((x) => !x.status);
  if (!add.length) return;
  const entries = { ...store.state.me.entries };
  const at = Date.now();
  // A millisecond apart, first movie newest, so "recently Marked" lists them in order.
  add.forEach((x, i) => {
    entries[x.movie.id] = { s: "want", r: null, at: at - i };
  });
  if (store.patchMe({ entries }) === false) toast(store.state.mode === "loading" ? "Still loading, try again in a second" : "This page is read-only for you");
  else toast(`Marked ${add.length} ${add.length === 1 ? "movie" : "movies"} from ${f.name}`);
}

// "Mark series watched": every movie of the series you haven't watched becomes Watched,
// in ONE change. Movies you'd Marked count as "watched from your list", like a normal tap.
// Movies you've already watched are left alone, stars and all.
// If that finishes the series, achievement-sync.js sees the new badge and throws the party.
function watchAll(id, { store, ui, render, toast, getCtx }) {
  const f = franchiseById(id);
  ui.seriesConfirm = null;
  if (!f) return render();
  const ctx = getCtx();
  const p = seriesProgress(f, { entries: ctx.state.me.entries, byId: ctx.byId });
  const todo = (p?.items || []).filter((x) => x.status !== "watched");
  if (!todo.length) return render();
  const entries = { ...store.state.me.entries };
  const before = {};
  const at = Date.now();
  // A millisecond apart in release order, so the last movie is the newest one watched.
  todo.forEach((x, i) => {
    const old = entries[x.movie.id];
    before[x.movie.id] = old || null;
    entries[x.movie.id] = { s: "watched", r: null, at: at - (todo.length - 1 - i), ...(old?.s === "want" || old?.l ? { l: true } : {}) };
  });
  const badges = { ...(store.state.me.badges || {}) };
  if (store.patchMe({ entries }) === false) {
    render();
    return toast(store.state.mode === "loading" ? "Still loading, try again in a second" : "This page is read-only for you");
  }
  ui.seriesUndo = { id, ids: todo.map((x) => x.movie.id), before, badges };
  render();
}

// Undo puts back exactly what those movies were before (Marked, or nothing), and takes
// back any badge the marking earned.
//
// If you do this: undo the movies but leave the badges
// Then this happens: tap Mark series, tap Undo, and you keep "Reviewer of Ogre Layers"
// for a series you never watched. Badges are sticky on purpose, so undo must remove them.
function undoWatchAll(id, { store, ui, render, toast }) {
  const u = ui.seriesUndo;
  if (!u || u.id !== id) return;
  const entries = { ...store.state.me.entries };
  for (const mid of u.ids) {
    if (u.before[mid]) entries[mid] = u.before[mid];
    else delete entries[mid];
  }
  const profile = store.state.me.profile;
  const showcase = (profile?.showcase || []).filter((b) => b in u.badges);
  const patch = { entries, badges: u.badges };
  if (profile && showcase.length !== (profile.showcase || []).length) patch.profile = { ...profile, showcase };
  if (store.patchMe(patch) === false) return toast("That couldn't be undone just now. Try again.");
  closeSeriesParty();
  ui.seriesUndo = null;
  render();
  toast("Undone. Those movies are back how they were.");
}

export function bindSeries({ store, ui, render, toast, getCtx }) {
  const deps = { store, ui, render, toast, getCtx };
  ui.series = seriesFromHash(location.hash);
  ui.seriesQ = "";
  ui.seriesFilter = "all";
  ui.seriesShown = FRESH_PAGE;
  ui.seriesOrder = {}; // series id -> "story", until the page closes
  ui.seriesConfirm = null; // series id whose "Mark series watched?" question is showing
  ui.seriesUndo = null;    // { id, ids, before, badges }: what "Undo" puts back

  // Runs before app.js's own hashchange handler (this is bound first), so the draw that
  // follows already knows which series to show.
  window.addEventListener("hashchange", () => {
    const before = ui.series;
    ui.series = seriesFromHash(location.hash);
    if (ui.series !== before) {
      ui.seriesConfirm = null;
      ui.seriesUndo = null;
    }
    // The list and each series are different pages: each opens at its top.
    if (ui.series !== before && location.hash.startsWith("#series")) window.scrollTo(0, 0);
  });

  document.addEventListener("click", (ev) => {
    // A link to a series from inside an open movie: close the movie first, then go.
    if (ev.target.closest?.("[data-series-go]")) {
      ui.sheet = null;
      return;
    }
    const t = ev.target.closest?.("[data-series]");
    if (!t) return;
    const d = t.dataset;
    if (d.series === "filter") {
      ui.seriesFilter = d.v;
      ui.seriesShown = FRESH_PAGE;
      render();
    }
    else if (d.series === "more") {
      ui.seriesShown = (ui.seriesShown || FRESH_PAGE) + FRESH_PAGE;
      render();
    }
    else if (d.series === "clear") {
      ui.seriesQ = "";
      ui.seriesFilter = "all";
      render();
    }
    else if (d.series === "order") {
      ui.seriesOrder = { ...ui.seriesOrder, [d.id]: d.v };
      render();
    }
    else if (d.series === "mark-rest") markRest(d.id, deps);
    else if (d.series === "watch-ask") {
      ui.seriesConfirm = d.id;
      ui.seriesUndo = null;
      render();
      document.getElementById("sr-ask-yes")?.focus();
    }
    else if (d.series === "watch-cancel") {
      ui.seriesConfirm = null;
      render();
      document.getElementById("sr-watch-all")?.focus();
    }
    else if (d.series === "watch-all") watchAll(d.id, deps);
    else if (d.series === "watch-undo") undoWatchAll(d.id, deps);
  });

  // The find box. Typing redraws; the box keeps the cursor because it has an id (app.js).
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "sr-q") return;
    ui.seriesQ = ev.target.value;
    render();
  });
  // Esc in the find box clears it.
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && ev.target.id === "sr-q" && ui.seriesQ) {
      ev.stopPropagation();
      ui.seriesQ = "";
      render();
    }
  });
}
