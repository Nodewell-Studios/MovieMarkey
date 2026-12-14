// Custom lists on the page (NOD-393). The thinking is logic/lists.js, the saving is
// store/store.js, the page for one list is views/list.js.
//   listButton    "Add to list" / "Create a list" in a movie's button row
//   listBlock     what that button opens: tick the lists it's on, or name a new one
//   listsShelf    a row of list cards: yours on Taste, a friend's on their page
//   bindLists     the taps and typing for all of the above, and for the list page
//
// Everything here uses its own data-list-* attributes and its own listeners, so the big
// events file (ui/events.js) doesn't need to know lists exist. Opening a movie still uses
// data-open, which events.js handles, so nothing acts twice.
import { esc, posterUrl, genreColour, ICONS } from "./dom.js";
import { listsOf, listsWith, listSummary, listFromHash, checkName, movieCount, NAME_MAX, MAX_LISTS, MAX_MOVIES } from "../logic/lists.js";
import { LIMITS } from "../logic/limits.js";
import { play } from "./sound.js";

const LIST_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h7M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>`;

// Lists work only on the website, signed in and online (they're saved in the database).
export const listsOn = (ctx) => Boolean(ctx.state.listsOn) && ctx.state.mode === "shared";
const listHref = (id) => `#list/${encodeURIComponent(id)}`;

// The "New list" box, wherever it is: on a movie (from = movie id) or on Taste (from = "shelf").
function newListForm(ctx, from) {
  const f = ctx.ui.listNew;
  const here = f?.from === from;
  if (!here) return "";
  return `<form class="lst-new" data-list-new-form="${esc(from)}">
    <label class="sr" for="lst-new-name">Name your new list</label>
    <input id="lst-new-name" data-list-field="new" maxlength="${NAME_MAX}" data-cap="listName" autocomplete="off" placeholder="Best heists, Halloween night…" value="${esc(f.name)}"
      aria-describedby="lst-new-help"${f.error ? ` aria-invalid="true"` : ""}>
    <button class="btn sm pri" type="submit"${f.saving ? " disabled" : ""}>${f.saving ? "Saving…" : from === "shelf" ? "Make list" : "Make it and add this"}</button>
    <button class="btn sm" type="button" data-list-act="new-close">Cancel</button>
    <p class="meta${f.error ? " err" : ""}" id="lst-new-help"${f.error ? ` role="alert"` : ""}>${f.error ? esc(f.error) : "Your friends can see your lists."}</p>
  </form>`;
}

// ---- on a movie --------------------------------------------------------------
// One button in the movie's button row (Titus: no "Your lists" box). With lists:
// "Add to list", which opens a picker of your lists just below the row. With none:
// "Create a list", which opens the name box; the new list starts with this movie.
export function listButton(ctx, movieId) {
  if (!listsOn(ctx)) return "";
  const mine = listsOf(ctx.state.lists, ctx.state.meId);
  const on = listsWith(ctx.state.lists, ctx.state.meId, movieId);
  if (!mine.length) {
    return `<button class="btn" data-list-act="new-open" data-from="${esc(movieId)}" aria-expanded="${ctx.ui.listNew?.from === movieId}">${LIST_ICON}<span>Create a list</span></button>`;
  }
  const open = ctx.ui.listPick === movieId || ctx.ui.listNew?.from === movieId;
  const label = on.size ? (on.size === 1 ? "On 1 list" : `On ${on.size} lists`) : "Add to list";
  return `<button class="btn${on.size ? " pri" : ""}" data-list-act="pick" data-movie="${esc(movieId)}" aria-expanded="${open}"
    title="${on.size ? `On ${on.size} of your lists` : "Add it to one of your lists"}">${on.size ? ICONS.check : LIST_ICON}<span>${label}</span></button>`;
}
// What "Add to list" / "Create a list" opens, under the button row.
export function listBlock(ctx, movieId) {
  if (!listsOn(ctx)) return "";
  const adding = ctx.ui.listNew?.from === movieId;
  if (ctx.ui.listPick !== movieId && !adding) return "";
  const mine = listsOf(ctx.state.lists, ctx.state.meId);
  const on = listsWith(ctx.state.lists, ctx.state.meId, movieId);
  const chips = mine.map((l) => {
    const has = on.has(l.id);
    return `<button class="lst-chip${has ? " on" : ""}" data-list-act="toggle" data-list="${esc(l.id)}" data-movie="${esc(movieId)}" aria-pressed="${has}"
      title="${has ? `Take it off ${esc(l.name)}` : `Add it to ${esc(l.name)}`}">${has ? ICONS.check : ICONS.plus}<span>${esc(l.name)}</span></button>`;
  }).join("");
  return `<div class="lst-pick">
    ${mine.length ? `<div class="lst-chips" role="group"
      aria-label="Your lists">${chips}${adding || mine.length >= MAX_LISTS ? "" : `<button class="lst-chip add" data-list-act="new-open"
      data-from="${esc(movieId)}">${ICONS.plus}<span>New list</span></button>`}</div>` : ""}
    ${newListForm(ctx, movieId)}
  </div>`;
}

// ---- a row of list cards -------------------------------------------------------
// ownerId: whose lists. isMe: your own Taste page (adds "New list" and the empty state).
export function listsShelf(ctx, ownerId, { isMe = false, name = "" } = {}) {
  if (!listsOn(ctx)) return "";
  const lists = listsOf(ctx.state.lists, ownerId);
  if (!isMe && !lists.length) return "";
  const title = isMe ? "Your lists" : `${esc(name)}'s lists`;
  const adding = isMe && ctx.ui.listNew?.from === "shelf";
  const empty = isMe && !lists.length && !adding
    ? `<p class="mm-none">Make lists of your own, like <i>Best heists</i> or <i>Comfort movies</i>. Add movies from any movie's page.</p>` : "";
  return `<section class="lst-shelf" aria-labelledby="lst-h-${esc(ownerId)}">
    <div class="sec-h"><h3 class="h3" id="lst-h-${esc(ownerId)}">${title}${lists.length ? ` <span class="count">${lists.length}</span>` : ""}</h3>
      ${isMe && !adding && lists.length < MAX_LISTS ? `<button class="btn sm" data-list-act="new-open" data-from="shelf">${ICONS.plus}<span>New list</span></button>` : ""}</div>
    ${isMe ? newListForm(ctx, "shelf") : ""}
    ${empty}
    ${lists.length ? `<div class="row lst-row" id="lst-row-${esc(ownerId)}">${lists.map((l) => listCard(ctx, l, isMe)).join("")}</div>` : ""}
  </section>`;
}

// One list as a card: a 2x2 of its newest posters, its name and how many movies.
function listCard(ctx, list, isMe = false) {
  const s = listSummary(list, ctx.byId, isMe ? {} : ctx.state.me.entries);
  return `<a class="lst-card" href="${listHref(list.id)}" aria-label="${esc(list.name)}, ${movieCount(s.count)}">
    ${collage(s.covers)}
    <span class="lst-name">${esc(list.name)}</span>
    <span class="meta">${movieCount(s.count)}${!isMe && s.count ? ` · you've seen ${s.seen}` : ""}</span>
  </a>`;
}

// Up to four covers. A movie with no poster yet shows its genre colours, like a drawn poster.
export function collage(covers, big = false) {
  const tiles = covers.slice(0, 4).map((m) => {
    const src = posterUrl(m.id, big ? "w342" : "w154");
    return `<span class="lst-tile" style="--a:${genreColour(m.genres?.[0])};--b:${genreColour(m.genres?.[1] || m.genres?.[0])}">${src ? `<img src="${src}"
      alt="" loading="lazy" decoding="async">` : `<b>${esc(m.title)}</b>`}</span>`;
  });
  while (tiles.length < 4) tiles.push(`<span class="lst-tile none"></span>`);
  return `<span class="lst-cover${covers.length === 1 ? " one" : ""}${big ? " big" : ""}" aria-hidden="true">${covers.length === 1 ? tiles[0] : tiles.join("")}</span>`;
}

// What each [data-list-act] button does, by its name. `deps` is bindLists' own.
const LIST_TAPS = {
  pick(d, { ui, render }) {
    ui.listPick = ui.listPick === d.movie ? null : d.movie;
    ui.listNew = null;
    render();
  },
  "new-open"(d, { ui, render, focusSoon }) {
    ui.listNew = { from: d.from, name: "", error: "", saving: false };
    render();
    focusSoon("lst-new-name");
  },
  "new-close"(d, { ui, render }) {
    ui.listNew = null;
    render();
  },
  async toggle(d, { store, toast }) {
    const list = store.state.lists.find((l) => l.id === d.list);
    if (!list) return;
    const on = !list.movies.some((m) => m.id === d.movie);
    const ok = await store.setInList(d.list, d.movie, on);
    toast(!ok ? (on && list.movies.length >= MAX_MOVIES ? LIMITS.listMovies.says : "That didn't save. Try again.") : on ? `Added to ${list.name}` : `Taken off ${list.name}`);
  },
  rename(d, { store, ui, render, focusSoon }) {
    const list = store.state.lists.find((l) => l.id === d.list);
    if (list) {
      ui.listEdit = { id: list.id, name: list.name, error: "", saving: false };
      render();
      focusSoon("lst-rename");
    }
  },
  "rename-close"(d, { ui, render }) {
    ui.listEdit = null;
    render();
  },
  delete(d, { ui, render, focusSoon }) {
    ui.listDelete = d.list;
    render();
    focusSoon("lst-del-no");
  },
  "delete-no"(d, { ui, render }) {
    ui.listDelete = null;
    render();
  },
  async "delete-yes"(d, { store, ui, render, toast }) {
    const list = store.state.lists.find((l) => l.id === d.list);
    ui.listDelete = null;
    if (await store.deleteList(d.list)) {
      toast(`Deleted ${list?.name || "the list"}`);
      location.hash = "#taste";
    }
    else {
      toast("That didn't delete. Try again.");
      render();
    }
  },
  async add(d, { store, toast }) {
    if (await store.setInList(d.list, d.movie, true)) toast("Added");
    else toast("That didn't save. Try again.");
  },
  async remove(d, { store, toast }) {
    const ok = await store.setInList(d.list, d.movie, false);
    toast(ok ? "Taken off the list" : "That didn't save. Try again.");
  },
  back(d, { ui }) {
    // Back to wherever you tapped the list. Opened straight from a link: your lists.
    if ((ui.routed || 0) > 1) window.history.back();
    else window.location.hash = "#taste";
  },
  sort(d, { ui, render }) {
    ui.listSort = d.v;
    render();
  },
  "find-clear"(d, { ui, render, focusSoon }) {
    ui.listQ = "";
    render();
    focusSoon("lst-find");
  },
};

// ---- taps and typing -------------------------------------------------------------
export function bindLists({ store, ui, render, toast }) {
  ui.list = listFromHash(location.hash);
  ui.listPick = null;   // the movie whose "Add to list" picker is open
  ui.listNew = null;    // the New list box: { from: movie id or "shelf", name, error, saving }
  ui.listEdit = null;   // the list page's rename box: { id, name, error, saving }
  ui.listDelete = null; // the list page: id of the list whose "Delete it?" question is showing
  ui.listQ = "";        // the list page: the "Add movies" find box
  ui.listSort = "added"; // the list page: "added" (order added) or "title"

  // Runs before app.js's own hashchange handler (this is bound first), so the draw that
  // follows already knows which list to show.
  window.addEventListener("hashchange", () => {
    const before = ui.list;
    ui.list = listFromHash(location.hash);
    if (ui.list !== before) Object.assign(ui, { listEdit: null, listDelete: null, listQ: "", listSort: "added" });
  });

  const focusSoon = (id) => setTimeout(() => document.getElementById(id)?.focus(), 30);
  const deps = { store, ui, render, toast, focusSoon };

  document.addEventListener("click", async (ev) => {
    // A link to a list from inside an open movie: close the movie so the page shows.
    if (ev.target.closest?.(".sheet a[href^='#list/']")) {
      ui.sheet = null;
      return;
    }
    const t = ev.target.closest?.("[data-list-act]");
    if (!t) return;
    const d = t.dataset;
    play("click");
    if (Object.hasOwn(LIST_TAPS, d.listAct)) await LIST_TAPS[d.listAct](d, deps);
  });

  // Typing is kept as you go, because the page redraws whenever saved data changes (a
  // friend's list arriving) and a redraw would wipe a half-typed box.
  document.addEventListener("input", (ev) => {
    const f = ev.target.dataset?.listField;
    if (!f) return;
    if (f === "new" && ui.listNew) {
      ui.listNew.name = ev.target.value;
      if (ui.listNew.error) {
        ui.listNew.error = "";
        render();
      }
    }
    if (f === "rename" && ui.listEdit) {
      ui.listEdit.name = ev.target.value;
      if (ui.listEdit.error) {
        ui.listEdit.error = "";
        render();
      }
    }
    if (f === "find") {
      ui.listQ = ev.target.value;
      render();
    }
  });

  // Esc closes the New list or rename box (before the movie it sits on).
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !ev.target.dataset?.listField) return;
    if (ev.target.dataset.listField === "find") {
      if (ui.listQ) {
        ui.listQ = "";
        render();
        ev.stopPropagation();
      }
      return;
    }
    ui.listNew = null;
    ui.listEdit = null;
    ev.stopPropagation();
    render();
  }, true);

  document.addEventListener("submit", async (ev) => {
    const form = ev.target;
    if (form.dataset?.listNewForm !== undefined && ui.listNew) {
      ev.preventDefault();
      const f = ui.listNew;
      const wrong = checkName(f.name, listsOf(store.state.lists, store.state.meId));
      if (wrong) {
        f.error = wrong;
        render();
        focusSoon("lst-new-name");
        return;
      }
      f.saving = true;
      render();
      const movie = f.from === "shelf" ? "" : f.from;
      const { id, error } = await store.createList(f.name, movie);
      if (error) {
        f.saving = false;
        f.error = error;
        render();
        focusSoon("lst-new-name");
        return;
      }
      ui.listNew = null;
      play("chime");
      const name = store.state.lists.find((l) => l.id === id)?.name || "your list";
      if (movie) {
        toast(`Made ${name} and added this movie`);
        render();
      }
      else location.hash = listHref(id); // a new empty list: straight to it, to fill it up
    }
    if (form.dataset?.listRenameForm && ui.listEdit) {
      ev.preventDefault();
      const f = ui.listEdit;
      f.saving = true;
      render();
      const problem = await store.renameList(f.id, f.name);
      if (problem) {
        f.saving = false;
        f.error = problem;
        render();
        focusSoon("lst-rename");
        return;
      }
      ui.listEdit = null;
      toast("List renamed");
      render();
    }
    if (form.dataset?.listFind !== undefined) ev.preventDefault(); // results show as you type
  });
}
