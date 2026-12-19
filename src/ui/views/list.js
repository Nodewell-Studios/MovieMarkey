// One custom list (#list/<id>), NOD-393. Opened from a list card on Taste or a friend's page.
//   yours      rename it, delete it, find movies to add, take movies off
//   a friend's look only, with "you've seen 3 of 12" and a Seen badge on each one you have
// The taps are in ui/lists.js (data-list-act). Posters open the movie as everywhere else.
import { esc, poster, ICONS, avatar, emptyState, oopsPage } from "../dom.js";
import { runtimeText } from "../shelves.js";
import { collage, listsOn } from "../lists.js";
import { listSummary, movieCount, NAME_MAX, MAX_MOVIES } from "../../logic/lists.js";
import { LIMITS } from "../../logic/limits.js";
import { searchMovies } from "../../logic/catalog.js";

const FIND_MAX = 8;

export function listView(ctx) {
  const { state, ui } = ctx;
  if (state.mode === "loading" || (listsOn(ctx) && !state.listsReady)) return loading();
  if (!listsOn(ctx)) {
    return gone(state.mode === "offline" ? "You're offline" : "Lists need the real site",
      state.mode === "offline" ? "Lists need the internet. They'll be here when you're back online." : "Lists live on MovieMarkey's website.");
  }
  const list = state.lists.find((l) => l.id === ui.list);
  if (!list) return gone("This list isn't here", "It may have been deleted, or you're not friends with its owner anymore.");
  const isMe = list.owner === state.meId;
  const s = listSummary(list, ctx.byId, state.me.entries);
  const owner = isMe ? "" : ctx.nameOf(list.owner);
  const movies = list.movies.map((m) => ctx.byId.get(m.id)).filter(Boolean);
  const shown = ui.listSort === "title" ? [...movies].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" })) : movies;
  const id = esc(list.id);
  const seenOf = !isMe && s.count ? ` · <b>you've seen ${s.seen} of ${s.count}</b>` : "";

  return `<section class="sec lst-page">
    <button class="back" data-list-act="back">‹ Back</button>
    <header class="lst-hero">
      ${collage(s.covers, true)}
      <div class="lst-hero-b">
        <p class="eyebrow">${isMe ? "Your list" : `<a href="#friends" data-friend="${esc(list.owner)}">${avatar(ctx.profileOf(list.owner), false, "sm")}<span>${esc(owner)}'s list</span></a>`}</p>
        ${isMe && ui.listEdit?.id === list.id ? renameForm(ui.listEdit) : `<h2 class="lst-title">${esc(list.name)}</h2>`}
        <p class="meta lst-facts">${movieCount(s.count)}${s.minutes ? ` · ${esc(runtimeText(s.minutes))} back to back` : ""}${seenOf}</p>
        ${isMe ? ownerButtons(ctx, list) : ""}
      </div>
    </header>

    ${isMe ? finder(ctx, list) : ""}

    <div class="sec-h lst-list-h"><h3 class="h3">${isMe ? "On this list" : "The movies"}</h3>
      ${movies.length > 1 ? `<div class="seg small" role="group" aria-label="Order">
        <button aria-pressed="${ui.listSort !== "title"}" data-list-act="sort" data-v="added">Order added</button>
        <button aria-pressed="${ui.listSort === "title"}" data-list-act="sort" data-v="title">A to Z</button>
      </div>` : ""}</div>
    ${movies.length ? `<ul class="grid cards lst-grid">${shown.map((m) => `<li class="card">
        ${poster(m, { badge: !isMe && state.me.entries[m.id]?.s === "watched" ? "Seen" : "" })}
        ${isMe ? `<button class="lst-x" data-list-act="remove" data-list="${id}" data-movie="${esc(m.id)}" aria-label="Take ${esc(m.title)} off this list"
          title="Take it off this list">${ICONS.close}</button>` : ""}
      </li>`).join("")}</ul>`
      : emptyState({ cls: "lst-empty", mood: "think", ...(isMe ? { title: "Nothing on this list yet",
        text: "Find movies above, or open any movie and tick this list under <b>Your lists</b>." } : { title: `${esc(owner)} hasn't added any movies yet`, text: "Check back later." }) })}
  </section>`;
}

function renameForm(f) {
  return `<form class="lst-rename" data-list-rename-form="${esc(f.id)}">
    <label class="sr" for="lst-rename">List name</label>
    <input id="lst-rename" data-list-field="rename" maxlength="${NAME_MAX}" data-cap="listName"
      autocomplete="off" value="${esc(f.name)}"${f.error ? ` aria-invalid="true" aria-describedby="lst-rename-err"` : ""}>
    <button class="btn sm pri" type="submit"${f.saving ? " disabled" : ""}>${f.saving ? "Saving…" : "Save"}</button>
    <button class="btn sm" type="button" data-list-act="rename-close">Cancel</button>
    ${f.error ? `<p class="meta err" id="lst-rename-err" role="alert">${esc(f.error)}</p>` : ""}
  </form>`;
}

function ownerButtons(ctx, list) {
  const id = esc(list.id);
  if (ctx.ui.listDelete === list.id) {
    return `<div class="btns lst-del" role="group" aria-label="Delete this list">
      <span class="sub">Delete <b>${esc(list.name)}</b>? The movies stay on your other lists and in your Library.</span>
      <button class="btn sm danger-btn" data-list-act="delete-yes" data-list="${id}">Yes, delete it</button>
      <button class="btn sm" id="lst-del-no" data-list-act="delete-no">Keep it</button></div>`;
  }
  return `<div class="btns">
    ${ctx.ui.listEdit?.id === list.id ? "" : `<button class="btn sm" data-list-act="rename" data-list="${id}">${ICONS.pen}<span>Rename</span></button>`}
    <button class="btn sm" data-list-act="delete" data-list="${id}">Delete list</button>
  </div>
  <p class="meta">Your friends can see this list.</p>`;
}

// "Add movies": type a title, tap Add. Results show as you type.
function finder(ctx, list) {
  const q = ctx.ui.listQ || "";
  const full = list.movies.length >= MAX_MOVIES;
  const on = new Set(list.movies.map((m) => m.id));
  const found = q.trim() ? searchMovies(ctx.movies, q, FIND_MAX) : [];
  const id = esc(list.id);
  return `<form class="lst-find" data-list-find role="search" aria-label="Add movies to this list">
    <label class="h3" for="lst-find">Add movies</label>
    <div class="lst-find-box">${ICONS.search}<input id="lst-find" type="text" enterkeyhint="search" data-list-field="find" autocomplete="off"
      placeholder="${full ? LIMITS.listMovies.says : "Type a title, director or actor"}" value="${esc(q)}"${full ? " disabled" : ""} aria-controls="lst-found">
      ${q ? `<button class="link" type="button" data-list-act="find-clear">Clear</button>` : ""}</div>
    <ul class="lst-found" id="lst-found" aria-live="polite">${q.trim() && !found.length ? `<li class="meta">No movie matches “${esc(q.trim())}”.</li>` : found.map((m) => `<li>
      ${poster(m, { size: "xs" })}
      <span class="lst-found-t"><b>${esc(m.title)}</b> <span class="meta">${esc(m.year || "")}${m.director ? ` · ${esc(m.director)}` : ""}</span></span>
      ${on.has(m.id) ? `<button class="btn sm" data-list-act="remove" data-list="${id}" data-movie="${esc(m.id)}" aria-pressed="true"
        aria-label="${esc(m.title)} is on this list. Take it off">${ICONS.check}<span>On the list</span></button>`
        : `<button class="btn sm see-through" data-list-act="add" data-list="${id}" data-movie="${esc(m.id)}" aria-label="Add ${esc(m.title)}">${ICONS.plus}<span>Add</span></button>`}
    </li>`).join("")}</ul>
  </form>`;
}

function loading() {
  return `<section class="sec lst-page"
    aria-busy="true"><div class="lst-hero lst-skel"><span class="lst-cover big"></span><div class="lst-hero-b"><p class="sub pulse">Loading the list…</p></div></div></section>`;
}

function gone(title, text) {
  return oopsPage({ mood: "think", title, text, actions: `<a class="btn pri" href="#taste">Go to your lists</a>` });
}
