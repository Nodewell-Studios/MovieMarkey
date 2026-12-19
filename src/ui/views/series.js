// The Series page (#series): every movie series MovieMarkey knows, with your progress.
//   the list    #series               "Keep going", "Finished", "Start a series", with a find
//                                     box and filter chips
//   one series  #series/the-matrix    a big header with your progress bar, then every movie
//                                     in order, numbered, with Watched / Mark it on each row
// Nothing new is saved: it's all worked out from your Watched list (logic/franchises.js).
// The clicks are in ui/series/series-events.js.
//
// If you do this: keep a "series progress" number in the database
// Then this happens: it can disagree with your Watched list (un-watch a movie and the bar
// stays full). Counting fresh on every draw can never be wrong.
import { esc, poster, starText, avatar, ICONS, emptyState, oopsPage } from "../dom.js";
import { runtimeText, fit } from "../shelves.js";
import { seriesData, bar, seriesHref, hasMarked } from "../series/series-pieces.js";
import { franchiseById, seriesProgress, seriesTotals, findSeries, friendProgress, lengthOf, ORDERS } from "../../logic/franchises.js";
import { seriesBadgeId } from "../../logic/series-badges.js";
import { byAchievementId } from "../../logic/achievements.js";

export const FRESH_PAGE = 24; // unstarted series shown before "Show more"
// "watched" and "marked" are what the Library's Series button opens (NOD-452).
const FILTERS = { all: "All", watched: "Watched", marked: "Marked", going: "In progress", done: "Finished", fresh: "Not started" };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const years = (p) => (p.from && p.to ? (p.from === p.to ? `${p.from}` : `${p.from} to ${p.to}`) : "");

// The Series pages as parts (ui/app/parts.js): the top, then each group or the list, one
// element each. The app puts them on the page a few pieces per frame (NOD-517).
//
// If you do this: hand the app the whole page as one string again (seriesView below)
// Then this happens: opening Series builds ~1,000 pieces in one go, a third of a second in
// which an old iPhone shows nothing.
export function seriesParts(ctx) {
  const f = ctx.ui.series ? franchiseById(ctx.ui.series) : null;
  const parts = ctx.ui.series && !f ? [{ key: "none", html: notFound() }] : f ? oneSeries(ctx, f) : listView(ctx);
  return parts.filter((part) => part.html);
}

// The whole page as one string (the tests, and the plain way of drawing, use this).
export function seriesView(ctx) {
  return seriesParts(ctx).map((part) => part.html).join("\n");
}

function notFound() {
  return oopsPage({ mood: "think", title: "I don't know that series", text: "It may have been renamed, or the link is old.", actions: `<a class="btn pri" href="#series">See all series</a>` });
}

// ---- the list -----------------------------------------------------------------

// Three posters fanned out: the first three movies of the series. They're only pictures
// here (inert), so the whole tile is one link to the series.
function fan(p) {
  return `<div class="sr-fan" aria-hidden="true" inert>${p.items.slice(0, 3).reverse().map((x) => poster(x.movie, { size: "sm", cls: "sr-fan-p" })).join("")}</div>`;
}

function tile(p) {
  const state = p.done ? `<span class="sr-tag done"><span class="sr-star" aria-hidden="true">★</span>Finished</span>`
    : p.started ? `<span class="sr-tag">${p.left} to go</span>` : "";
  const line = p.done ? (p.avg != null ? `Your average ★ ${p.avg.toFixed(1)}` : "All watched")
    : p.next ? `${p.started ? "Next" : "Starts with"}: ${p.next.movie.title}` : "";
  return `<a class="sr-tile${p.done ? " done" : ""}" href="${seriesHref(p.id)}" id="sr-${esc(p.id)}">
    ${fan(p)}
    <span class="sr-tile-txt">
      <b class="sr-name">${esc(p.name)}</b>
      <span class="sr-count">${p.started ? `${p.seen} of ${p.total} watched` : plural(p.total, "movie")}${years(p) ? ` · ${esc(years(p))}` : ""}</span>
      ${bar(p.seen, p.total)}
      ${line ? `<span class="sr-next">${esc(line)}</span>` : ""}
    </span>
    ${state}
  </a>`;
}

function group(id, title, note, list, more = "") {
  if (!list.length) return "";
  return `<section class="sr-group" aria-labelledby="${id}-h">
    <div class="sec-h"><h2 id="${id}-h">${title}</h2><span class="count">${list.length}</span></div>
    ${note ? `<p class="shelf-note">${note}</p>` : ""}
    <div class="sr-grid">${list.map(tile).join("")}</div>
    ${more}
  </section>`;
}

function listView(ctx) {
  const { ui } = ctx;
  const data = seriesData(ctx);
  const t = seriesTotals(data);
  const q = (ui.seriesQ || "").trim();
  const filter = FILTERS[ui.seriesFilter] ? ui.seriesFilter : "all";
  const keep = (key) => filter === "all" || filter === key || filter === "marked" || (filter === "watched" && key !== "fresh");
  const pick = (key) => (keep(key) ? findSeries(filter === "marked" ? data[key].filter(hasMarked) : data[key], q) : []);
  const going = pick("going");
  const done = pick("done");
  const freshAll = pick("fresh");
  // Typing in the find box shows every match; otherwise the unstarted ones come 24 at a time.
  const shown = q ? freshAll.length : Math.max(FRESH_PAGE, ui.seriesShown || 0);
  const fresh = freshAll.slice(0, shown);
  const none = !going.length && !done.length && !freshAll.length;
  const counts = { all: t.series, watched: t.going + t.done, marked: data.all.filter(hasMarked).length, going: t.going, done: t.done, fresh: t.series - t.going - t.done };
  const lead = t.going || t.done
    ? `You've watched <b>${t.seen}</b> of the ${t.movies.toLocaleString("en-US")} movies in them${t.done ? `, and finished <b>${t.done}</b> of the series` : ""}.`
    : `Watch a movie from any of these and its series shows up under “Keep going”, with a bar that fills as you go.`;
  return [{ key: "head", html: `<section class="sr-head">
    <p class="eyebrow"><a href="#library">Library</a><span aria-hidden="true">›</span><span>Series</span></p>
    <h1 class="lib-t sr-t">Series</h1>
    <p class="sub sr-lead">${t.series} movie series, each one checked by hand. ${lead} <a href="#marathon" id="sr-marathon-any">Plan a marathon</a></p>
    <div class="sr-tools">
      <label class="search small" for="sr-q"><span class="sr">Find a series</span>
        <input id="sr-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Find a series or a movie in one" value="${esc(ui.seriesQ || "")}"></label>
      <div class="chips sr-chips" role="group" aria-label="Show">${Object.entries(FILTERS).map(([k, label]) =>
        `<button class="chip${k === filter ? " on" : ""}" id="sr-f-${k}" data-series="filter" data-v="${k}" aria-pressed="${k === filter}">${label} <b>${counts[k]}</b></button>`).join("")}</div>
    </div>
  </section>` },
  { key: "empty", html: none
    ? `<section class="sec sr-none">${emptyState({ mood: "think", ...(q ? { title: "No match",
    text: `No series matches <em>“${esc(q)}”</em>. I only know series that have two or more movies here.` } : { title: "Nothing in this list yet",
    text: "Watch a movie from a series and it shows up here." }),
    actions: q || filter !== "all" ? `<button class="btn pri" data-series="clear">Show every series</button>` : "" })}</section>` : "" },
  { key: "going", html: group("sr-going", "Keep going", "Series you've started. The one you watched from last comes first.", going) },
  { key: "done", html: group("sr-done", "Finished", "Every movie watched. Nice work.", done) },
  { key: "fresh", html: group("sr-fresh", going.length || done.length || filter === "marked" ? "Start a series" : "Every series", "The best-known ones come first.", fresh,
    freshAll.length > fresh.length ? `<div class="btns sr-more"><button class="btn" id="sr-more"
      data-series="more">Show ${Math.min(FRESH_PAGE, freshAll.length - fresh.length)} more</button><span class="meta">Showing ${fresh.length} of ${freshAll.length}</span></div>` : "") }];
}

// ---- one series ---------------------------------------------------------------

// What's on the right of each movie's line: your stars, "Watched", or Markey's guess.
function rowState(ctx, x) {
  if (x.status === "watched") {
    return x.rating != null ? `<span class="sr-stars" aria-label="You gave it ${x.rating} stars">${esc(starText(x.rating))}</span>`
      : `<button class="link sr-rate" data-open="${esc(x.movie.id)}">Rate it</button>`;
  }
  const g = ctx.guessFor(x.movie.id);
  return g != null ? `<span class="sr-guess" title="Markey's guess for you">${fit(g)}</span>` : "";
}

function movieRow(ctx, p, x) {
  const m = x.movie;
  const id = esc(m.id);
  const isNext = p.next && p.next.movie.id === m.id;
  const cls = x.status === "watched" ? " seen" : isNext ? " next" : "";
  // Story order shows the release number too, so "Episode IV" being 7th isn't a puzzle.
  const part = p.order === "story" && x.part !== x.n ? ` · released ${ordinal(x.part)}` : "";
  const actions = x.status === "watched" ? `<span class="sr-did">${ICONS.check}<span>Watched</span></span>`
    : `<button class="btn sm${isNext ? " pri" : ""}" data-status="watched" data-id="${id}" aria-label="I've seen it: mark ${esc(m.title)} as watched">${ICONS.check}<span>I've seen it</span></button>
       ${x.status === "want" ? `<span class="sr-did marked">Marked</span>`
    : `<button class="btn sm ghost" data-status="want" data-id="${id}" aria-label="Mark it: save ${esc(m.title)} to watch later">${ICONS.plus}<span>Mark it</span></button>`}`;
  return `<li class="sr-row${cls}" id="sr-row-${id}">
    <span class="sr-n" aria-hidden="true">${x.status === "watched" ? ICONS.check : x.n}</span>
    ${poster(m, { size: "sm", cls: "sr-row-p" })}
    <div class="sr-row-txt">
      ${isNext ? `<span class="sr-up">Up next</span>` : ""}
      <button class="sr-title" data-open="${id}"><span class="sr">Movie ${x.n}: </span>${esc(m.title)}</button>
      <span class="meta">${[m.year, runtimeText(m.runtime)].filter(Boolean).map(esc).join(" · ")}${part}</span>
      ${rowState(ctx, x)}
    </div>
    <div class="sr-acts">${actions}</div>
  </li>`;
}

// "Mark series watched": asks first (it can mark 25 movies in one tap), then offers Undo.
// The clicks are in ui/series/series-events.js.
function markSeries(ctx, p) {
  const undo = ctx.ui.seriesUndo;
  if (undo?.id === p.id) {
    return `<div class="sr-ask" id="sr-undo-line" role="status"><span>Marked ${plural(undo.ids.length, "movie")} as watched.</span>
      <button class="btn sm" id="sr-undo" data-series="watch-undo" data-id="${esc(p.id)}">${ICONS.left}<span>Undo</span></button></div>`;
  }
  if (ctx.ui.seriesConfirm !== p.id || !p.left) return "";
  return `<div class="sr-ask" id="sr-ask" role="group" aria-labelledby="sr-ask-q">
    <span id="sr-ask-q">Mark ${p.left === p.total ? `all ${p.total}` : `the ${p.left} you haven't seen`} as watched?${p.seen ? ` The ${p.seen} you've already watched keep their stars.` : ""}</span>
    <button class="btn sm pri" id="sr-ask-yes" data-series="watch-all" data-id="${esc(p.id)}">${ICONS.check}<span>Yes, mark ${p.left === 1 ? "it" : "them"}</span></button>
    <button class="btn sm ghost" id="sr-ask-no" data-series="watch-cancel">Cancel</button>
  </div>`;
}

// A finished series: your goofy badge for it, and a button to equip it on your Taste page.
function goldBadge(ctx, p) {
  if (!p.done) return "";
  const id = seriesBadgeId(p.id);
  const a = byAchievementId.get(id);
  if (!a || !(id in (ctx.state.me.badges || {}))) return "";
  const on = (ctx.state.me.profile?.showcase || []).includes(id);
  return `<div class="sr-badge" id="sr-badge"><span class="sr-badge-star" aria-hidden="true">★</span>
    <span><span class="meta">Your badge</span><b>${esc(a.name)}</b></span>
    <button class="chip${on ? " on" : ""}" data-action="badge-equip" data-id="${esc(id)}" aria-pressed="${on}">${on ? "Equipped" : "Equip"}</button></div>`;
}

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;

// Friends who've watched any of it: "Sam 6 of 8". Watched lists are part of the taste
// friends already share; no review text is read here.
function friendsLine(ctx, p) {
  const rows = ctx.friends.map((f) => ({ f, n: friendProgress(p, f.entries) })).filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n).slice(0, 6);
  if (!rows.length) return "";
  return `<div class="sr-friends" aria-label="Friends on this series"><span class="meta">Friends</span>
    ${rows.map(({ f, n }) => {
    const done = n === p.total ? "finished it" : `${n} of ${p.total}`;
    return `<button class="sr-friend" data-friend="${esc(f.id)}"
      title="${esc(ctx.nameOf(f.id))} has watched ${n} of ${p.total}">${avatar(ctx.profileOf(f.id), false, "sm")}<span><b>${esc(ctx.nameOf(f.id))}</b> ${done}</span></button>`;
  }).join("")}
  </div>`;
}

function oneSeries(ctx, f) {
  const want = ctx.ui.seriesOrder?.[f.id] === "story" ? "story" : "release";
  const p = seriesProgress(f, { entries: ctx.state.me.entries, byId: ctx.byId, order: want, skip: ctx.isExcluded });
  if (!p) return [{ key: "none", html: notFound() }];
  const toMark = p.items.filter((x) => !x.status).length;
  const facts = [plural(p.total, "movie"), years(p), lengthOf(p.minutes) ? `${lengthOf(p.minutes)} in all` : ""].filter(Boolean);
  const headline = p.done ? "Series complete" : p.started ? `${p.seen} of ${p.total} watched` : "Not started yet";
  const stats = [
    !p.done && p.minutesLeft ? `<li><b>${esc(lengthOf(p.minutesLeft))}</b><span>left to watch</span></li>` : "",
    p.avg != null ? `<li><b>★ ${p.avg.toFixed(1)}</b><span>your average</span></li>` : "",
    p.best && p.seen > 1 ? `<li><b>${esc(p.best.movie.title)}</b><span>your favourite${p.done ? "" : " so far"}</span></li>` : "",
    p.worst && p.seen > 2 ? `<li><b>${esc(p.worst.movie.title)}</b><span>your least favourite</span></li>` : "",
  ].filter(Boolean).join("");
  return [{ key: "hero", html: `<section class="sr-hero${p.done ? " done" : ""}" aria-labelledby="sr-h">
    <div class="sr-hero-art" aria-hidden="true" inert>${p.items.slice(0, 3).reverse().map((x) => poster(x.movie, { size: "feat", cls: "sr-art-p" })).join("")}</div>
    <div class="sr-hero-txt">
      <p class="eyebrow"><a href="#series">Series</a><span aria-hidden="true">›</span><span>${esc(p.name)}</span></p>
      <h1 id="sr-h" class="sr-hero-t${p.name.length > 22 ? " m" : ""}">${p.done ? `<span class="sr-gold" role="img" aria-label="Gold star: series finished">★</span>` : ""}${esc(p.name)}</h1>
      <p class="hero-meta"><span>${facts.map(esc).join(" · ")}</span></p>
      <div class="sr-prog">
        <div class="sr-prog-h"><b>${p.done ? `${ICONS.check} ` : ""}${headline}</b><span>${p.pct}%</span></div>
        ${bar(p.seen, p.total)}
        <div class="sr-pips" aria-hidden="true">${p.items.map((x) => `<i class="${x.status === "watched" ? "on" : ""}"></i>`).join("")}</div>
      </div>
      ${stats ? `<ul class="sr-stats">${stats}</ul>` : ""}
      <div class="hero-btns">
        ${p.next ? `<button class="btn big pri" data-open="${esc(p.next.movie.id)}">${ICONS.play}<span>${p.started ? "Up next" : "Start with"}: ${esc(p.next.movie.title)}</span></button>` : ""}
        <a class="btn big glass" id="sr-marathon" href="#marathon/series/${encodeURIComponent(p.id)}">${ICONS.calendar}<span>Plan a marathon</span></a>
        ${toMark ? `<button class="btn big glass" id="sr-mark-rest" data-series="mark-rest"
          data-id="${esc(p.id)}">${ICONS.plus}<span>Mark ${toMark === p.total ? `all ${toMark}` : `the other ${toMark}`}</span></button>` : ""}
        ${p.left && ctx.ui.seriesConfirm !== p.id ? `<button class="btn big glass" id="sr-watch-all" data-series="watch-ask"
          data-id="${esc(p.id)}">${ICONS.check}<span>Mark series watched</span></button>` : ""}
      </div>
      ${markSeries(ctx, p)}
      ${goldBadge(ctx, p)}
      ${friendsLine(ctx, p)}
    </div>
  </section>` },
  { key: "list", html: `<section class="sr-list" aria-labelledby="sr-list-h">
    <div class="sec-h">
      <h2 id="sr-list-h">${p.order === "story" ? "In story order" : "In release order"}</h2>
      ${p.hasStory ? `<div class="seg small" role="group" aria-label="Watch order">${Object.entries(ORDERS).map(([k, label]) =>
        `<button id="sr-order-${k}" data-series="order" data-id="${esc(p.id)}" data-v="${k}" aria-pressed="${p.order === k}">${label}</button>`).join("")}</div>` : ""}
    </div>
    <p class="shelf-note">${p.hasStory
    ? (p.order === "story" ? "The order the story happens in, prequels first. New here? Release order is the safer way in: prequels can give away twists."
      : "The order they came out, which is how most people watch them. Story order puts the prequels first.")
    : "The order they came out."}</p>
    <ol class="sr-rows">${p.items.map((x) => movieRow(ctx, p, x)).join("")}</ol>
    <div class="btns"><a class="btn" href="#series">${ICONS.left}<span>All series</span></a></div>
  </section>` }];
}
