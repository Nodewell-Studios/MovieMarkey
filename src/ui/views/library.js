// Library tab: your Watched and Marked (want to watch) lists, laid out like Home and Search:
//   the bar     "Library", Watched / Marked, Sort, and the "Pick for tonight" button
//   the tools   a find box and quick filters (only once the list is long enough to need them)
//   check-ins   on Marked: "Did you watch it?" for movies Marked 3 or more weeks ago
//   the cards   the same poster cards as Home and Search (ui/shelves.js), 48 at a time
//               with "Show more"
// The sorting, filtering and check-in rules are in logic/library.js; the typing and
// keyboard handling in ui/library-events.js.
//
// If you do this: draw the whole list at once (it used to)
// Then this happens: a library of 500 movies builds 500 posters before the tab opens,
// so the tab gets slower with every movie you add.
import { esc, poster, starInput, ICONS, emptyState } from "../dom.js";
import { card, fit } from "../shelves.js";
import { PAGE } from "./search.js"; // one page size, so Library and Search feel the same
import { diaryLink } from "./diary.js"; // the diary: every watch by month, rewatches too (#diary)
import { seriesButton } from "../series/series-pieces.js"; // the way into the Series page (ui/views/series.js)
import { tonightButton, tonightView } from "../tonight.js"; // "Pick for tonight" (ui/tonight.js)
import { SORTS, filtersFor, sortFor, sortList, filterCounts, applyFilter, findIn, hoursOf, checkIns, agoText,
  genreCounts, byGenre, surprise, needStars, dateText, lengthText } from "../../logic/library.js";

const FIND_FROM = 12; // the find box and filters show once a list has this many movies
// The tab drawn last time and when it changed, so the phone's Series button only slides
// when you switch tabs, not on every redraw (typing in the find box, sorting).
//
// If you do this: slide only in the very first drawing written after the switch
// Then this happens: Library's HTML can be written twice for one switch (once ahead of the
// draw, once more if something changed in between, ui/app/tab-parts.js), and the second writing
// has no slide in it: the button jumps instead of gliding.
let drawnTab = null;
let switchedAt = 0;
const SLIDE_FOR = 300; // ms: every drawing written this soon after a switch still slides
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// What you're looking at: the list, its order, the filter and the find text.
// When any of them changes, "Show more" starts over.
export const libKey = (ui) => `${ui.lib}|${sortFor(ui.lib, ui.sorts?.[ui.lib])}|${ui.libFilter}|${ui.libGenre || ""}|${(ui.libQ || "").trim().toLowerCase()}`;

// Under each poster: year and director, like Search.
//   Watched  your stars are on the poster; a gold pen here means you wrote a review
//   Marked   Markey's guess comes first, like Home's "Up next" row
//
// The words follow the order you chose: sorted by date, you see the date; sorted by
// length, you see the length. Otherwise the list is in an order you can't check.
function caption(ctx, { movie: m, e }, tab, sort, now) {
  const lead = sort === "recent" || sort === "oldest" ? dateText(e.at, now)
    : sort === "short" || sort === "long" ? lengthText(m.runtime) : "";
  const parts = lead ? [lead, m.year] : [m.year, m.director && m.director !== "Unknown" ? m.director : ""];
  const rest = `<span>${parts.filter(Boolean).map(esc).join(" · ")}</span>`;
  if (tab === "watched") return ctx.state.myReviews[m.id] ? `<b class="fit rvd">${ICONS.pen}<span class="sr">Reviewed </span></b>${rest}` : rest;
  const g = ctx.guessFor(m.id);
  return g != null ? `${fit(g)} ${rest}` : rest;
}

// "Did you watch it?" One small card per movie: tap a star and it moves to Watched with
// that rating (the same star buttons as the movie page), or "Not yet" to wave it away.
//
// The Watched list uses the same card for "Give these some stars": movies you watched
// but never rated. A star there saves your rating; "Not now" waves it away.
function checkInView(ctx, asks, now, rate = false) {
  if (!asks.length) return "";
  const one = asks.length === 1;
  return `<section class="ci" aria-labelledby="ci-h">
    <h2 id="ci-h" class="ci-h">${rate ? "Give these some stars" : "Did you watch it?"}</h2>
    <p class="meta ci-sub">${rate
      ? `You watched ${one ? "this one" : "these"} but never rated ${one ? "it" : "them"}. Every rating sharpens your picks.`
      : `You Marked ${one ? "this one" : "these"} a while ago. Tap a star if you've seen it.`}</p>
    <div class="ci-list">${asks.map(({ movie: m, e }) => `<div class="ci-card" role="group" aria-label="${esc(m.title)}">
      ${poster(m, { size: "sm" })}
      <div class="ci-txt">
        <b class="ci-t">${esc(m.title)}</b>
        ${e.at > 0 ? `<span class="meta">${rate ? "Watched" : "Marked"} ${esc(agoText(e.at, now))}</span>` : ""}
        ${starInput(0, m.id)}
        <button class="btn ghost ci-no" data-ci-skip="${esc(m.id)}" aria-label="${rate ? "Not now" : "Not yet"}: ${esc(m.title)}">${rate ? "Not now" : "Not yet"}</button>
      </div>
    </div>`).join("")}</div>
  </section>`;
}

// The list itself, or what to show when it's empty (with a few picks to start Marked with).
function libBody(ctx, { tab, all, list, page, q, genre, filter, name, sort, now }) {
  // Every card in Marked would say "Marked", so only Watched gets a badge (your stars).
  const badge = (m) => (tab === "watched" ? ctx.badge(m.id) : "");
  const empty = tab === "watched"
    ? { title: "Nothing here yet", text: "Open any movie and tap <b>I've seen it</b>. Your stars and reviews are kept here." }
    : { title: "Nothing marked yet", text: "Open any movie and tap <b>Mark it</b> to save it for later." };
  // An empty Marked list offers a few of your picks to start it with.
  const starters = tab === "want" && !all.length ? (ctx.recs || []).slice(0, 6) : [];
  return list.length
    ? `<div class="grid cards">${page.map((x) => card(ctx, x.movie, caption(ctx, x, tab, sort, now), { badge: badge(x.movie) })).join("")}</div>`
    : all.length
      ? emptyState({ cls: "lib-empty", title: q ? "No match" : "Nothing fits that filter",
        text: q ? `No movie in your ${name} list matches <em>“${esc(q)}”</em>${genre || filter !== "all" ? " with those filters" : ""}.`
        : `Your ${name} list has ${all.length} ${all.length === 1 ? "movie" : "movies"} without it.`,
        actions: `<button class="btn pri" data-lib-reset>Show all ${all.length}</button>` })
      : `${emptyState({ cls: "lib-empty", ...empty, actions: `<a class="btn pri" href="#search">Find a movie</a>${tab === "watched" ? `<button class="btn"
        data-lb="open">Import from Letterboxd</button>` : ""}` })}
        ${starters.length ? `<h2 class="h3 lib-start-h">Markey would start with these</h2>
        <p class="meta">Picked from your ratings. Tap the + on one to Mark it.</p>
        <div class="grid cards lib-start">${starters.map((r) => card(ctx, r.movie, `<span>${esc(String(r.movie.year || ""))}</span>`, { quick: "mark" })).join("")}</div>` : ""}`;
}

// The bar: the title, the Watched / Marked switch, sort, and the small buttons.
function libBar(ctx, { tab, all, name, sort, now }) {
  const { ui, taste } = ctx;
  if (drawnTab !== null && drawnTab !== tab) switchedAt = now;
  drawnTab = tab;
  const slid = now - switchedAt < SLIDE_FOR;
  return `<section class="lbar">
    <h1 class="lib-t">Library</h1>
    <div class="seg" role="tablist" aria-label="Your lists">
      <button role="tab" id="lib-tab-watched" aria-controls="lib-panel" aria-selected="${tab === "watched"}" tabindex="${tab === "watched" ? 0 : -1}"
        data-lib="watched">Watched <b>${taste.watchedCount}</b></button>
      <button role="tab" id="lib-tab-want" aria-controls="lib-panel" aria-selected="${tab === "want"}" tabindex="${tab === "want" ? 0 : -1}" data-lib="want">Marked <b>${taste.wantCount}</b></button>
    </div>
    ${all.length ? `<div class="ftools">
      <label class="sr" for="lib-sort">Sort your ${name} list</label>
      <select id="lib-sort">${Object.entries(SORTS[tab])
        .map(([k, v]) => `<option value="${k}" ${k === sort ? "selected" : ""}>${v}</option>`).join("")}</select>
    </div>` : ""}
    ${tab === "watched" && all.length ? diaryLink() : ""}
    ${seriesButton(ctx, tab, slid)}
    ${tonightButton(ui)}
  </section>`;
}

// The find tools: the find box, the genre picker, Surprise me and the quick filter chips.
function libFind(ui, { name, genres, genre, lucky, list, chips, filter, counts }) {
  return `<div class="lib-tools">
    <label class="search small lib-find" for="lib-q"><span class="sr">Find in your ${name} list</span>
      <input id="lib-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Find in ${name}: title, director or actor" value="${esc(ui.libQ || "")}"></label>
    ${genres.length > 1 ? `<label class="sr" for="lib-genre">Show one genre of your ${name} list</label>
      <select id="lib-genre"><option value="">All genres</option>${genres.map((g) =>
        `<option value="${esc(g.name)}" ${g.name === genre ? "selected" : ""}>${esc(g.name)} (${g.count})</option>`).join("")}</select>` : ""}
    ${lucky ? `<button class="btn sm lib-lucky" data-open="${esc(lucky.movie.id)}" title="Opens one of these ${list.length} movies by chance">Surprise me</button>` : ""}
    ${chips.length > 1 ? `<div class="chips lib-chips" role="group" aria-label="Filter your ${name} list">${chips.map(([k, f]) =>
      `<button class="chip${k === filter ? " on" : ""}" data-libf="${k}"
        aria-pressed="${k === filter}">${f.label}${k === "all" ? "" : ` <span class="lib-n">${counts[k]}</span>`}</button>`).join("")}</div>` : ""}
  </div>`;
}

// How many show ("12 of 80 movies · about 25 hours"), the list, and Show more.
function libPanel(body, { tab, all, list, page, left, narrowed }) {
  const hrs = narrowed ? hoursOf(list) : 0;
  return `<section class="sec lib" id="lib-panel" role="tabpanel" aria-labelledby="lib-tab-${tab}">
    ${all.length ? `<p class="meta lib-count" role="status">${narrowed
      ? `${list.length} of ${plural(all.length, "movie")}${hrs ? ` · about ${plural(hrs, "hour")}` : ""}${list.length ? ` <button class="link lib-clear" data-lib-reset>Clear</button>` : ""}`
      : left > 0 ? `Showing ${page.length} of ${all.length} movies` : plural(all.length, "movie")}</p>` : ""}
    ${body}
    ${left > 0 ? `<div class="btns center"><button class="btn" id="lib-more" data-action="lib-more">Show ${Math.min(PAGE, left)} more (${left} left)</button></div>` : ""}
    ${page.length > PAGE ? `<div class="btns center"><button class="btn ghost" data-lib-top>Back to top</button></div>` : ""}
  </section>`;
}

// Library as parts (ui/app/parts.js): the bar, tonight's pick, the find tools, the check-in and
// the list, each one element. Their HTML is written in a step of its own, then put on the
// page a few pieces per frame (NOD-517).
export function libraryParts(ctx) {
  const { ui, state } = ctx;
  const tab = ui.lib === "want" ? "want" : "watched";
  const now = Date.now();
  const all = Object.entries(state.me.entries)
    .filter(([, e]) => e.s === tab)
    .map(([id, e]) => ({ movie: ctx.byId.get(id), e }))
    .filter((x) => x.movie);

  // Narrow it down: the genre, the quick filter (each list has its own), then the find box.
  const opts = { reviews: state.myReviews, now, guessFor: ctx.guessFor };
  const FILTERS = filtersFor(tab);
  const genres = genreCounts(all);
  const genre = genres.some((g) => g.name === ui.libGenre) ? ui.libGenre : "";
  const inGenre = byGenre(all, genre);
  const counts = filterCounts(inGenre, opts, FILTERS);
  const filter = Object.hasOwn(FILTERS, ui.libFilter) && counts[ui.libFilter] ? ui.libFilter : "all";
  const q = (ui.libQ || "").trim();
  const tools = all.length >= FIND_FROM || Boolean(q) || Boolean(genre);
  const sort = sortFor(tab, ui.sorts?.[tab]);
  const list = sortList(findIn(applyFilter(inGenre, filter, opts, FILTERS), tools ? q : ""), sort, ctx.guessFor);
  const narrowed = list.length !== all.length;
  // "Surprise me" opens one movie from what's on screen, by chance (a new one each draw).
  const lucky = list.length >= 2 ? surprise(list) : null;

  const shown = ui.libMore?.key === libKey(ui) ? ui.libMore.shown : PAGE;
  const page = list.slice(0, shown);
  const left = list.length - page.length;
  const name = tab === "watched" ? "Watched" : "Marked";
  const chips = Object.entries(FILTERS).filter(([k]) => k === "all" || counts[k]);
  const plainList = !q && !genre && filter === "all";
  const asks = !plainList ? [] : tab === "want" ? checkIns(all, { now, skipped: ui.ciSkip }) : needStars(all, { skipped: ui.ciSkip });

  const v = { tab, all, list, page, left, narrowed, q, genre, genres, filter, counts, chips, lucky, name, sort, now };
  const body = libBody(ctx, v);
  const bar = libBar(ctx, v);
  const find = tools ? libFind(ui, v) : "";
  const panel = libPanel(body, v);
  return [
    { key: "bar", html: bar },
    { key: "tonight", html: tonightView(ctx) },
    { key: "find", html: find },
    { key: "asks", html: checkInView(ctx, asks, now, tab === "watched") },
    { key: "panel", html: panel },
  ].filter((part) => part.html.trim());
}
export const libraryView = (ctx) => libraryParts(ctx).map((part) => part.html).join("\n");
