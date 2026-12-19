// The movie sheet: opens over any tab when you tap a poster.
// Status (Watched / Mark it), rating, review, details, where to watch,
// friends' reviews (through the privacy gate), More like this, and
// recommending to a friend.
import { esc, poster, posterUrl, starInput, starText, genreColour, timeAgo, runtimeText, ICONS } from "../dom.js";
import { reactedLine } from "../reactions.js";
import { whereToWatchUrl } from "../../logic/links.js";
import { tmdbPage, posterUrl as tmdbImage } from "../../shared/tmdb.js";
import { tidyWatch, serviceLink, opensSearch } from "../../logic/watch-links.js";
import TMDB_LOGO from "../../assets/tmdb-logo.svg";
import JUSTWATCH_LOGO from "../../assets/justwatch-logo.svg";
import { titleStyle } from "../../logic/look.js";
import { lookOf } from "./look.js";
import { triggersView } from "./triggers.js";
import { shelf, card } from "../shelves.js";
import { moreLikeThis } from "../../logic/for-you/rows.js";
import { nightBlock } from "../nights.js";
import { friendsBlock, sentLine } from "./sheet-friends.js";
import { listBlock, listButton } from "../lists.js";
import { isShort, isGem } from "../../logic/filter.js";
import { hasPage } from "../../logic/person.js";
import { decadeOf } from "../../logic/catalog.js";
import { vsFriendsText, endsAround } from "../../logic/sheet-text.js";
import { catalogFame } from "../../data/catalog-index.js";
import { seriesStrip } from "../series/series-pieces.js";
import { wantAwards } from "./awards.js";
import { castRow } from "./cast-awards.js";
import { LIMITS, REVIEW_NEAR } from "../../logic/limits.js";

// Each catalog movie's place in the fame order: what "hidden gem" is measured with,
// the same way Home and Search do it.


// "today", "3 days ago", or "on Mar 3, 2026" for anything older than a month.
const whenText = (ms) => {
  const t = timeAgo(ms);
  return /^\d|^today|^yesterday/.test(t) ? t : `on ${t}`;
};

// People with at least two movies here get a link to their own page (views/person.js).
// With only one (this movie), the page would show just the movie you are already on.
const personLink = (ctx, name) => (hasPage(ctx.movies, name)
  ? `<button class="plink" data-sheet="person" data-v="${esc(name)}" title="See ${esc(name)}'s page">${esc(name)}</button>`
  : esc(name));
// "Lana Wachowski & Lilly Wachowski" is two people, so two links.
const directorLinks = (ctx, director) => String(director || "").split(/\s*(?:&|,| and )\s*/).filter(Boolean).map((n) => personLink(ctx, n)).join(" & ");

// Friends who rated this movie, as one line for the top of the page. Ratings are part of
// the taste friends share; their review text still waits behind the Watched gate below.
function friendRatings(ctx, id) {
  const rs = ctx.friends.map((f) => ctx.state.people.get(f.id)?.doc?.entries?.[id]).filter((e) => e?.s === "watched" && typeof e.r === "number").map((e) => e.r);
  return { n: rs.length, avg: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0 };
}
function friendsLine(ctx, id) {
  const { n, avg } = friendRatings(ctx, id);
  if (!n) return "";
  return `<p class="guess fr-avg">${n === 1 ? "1 friend rated it" : `${n} friends rate it`} <b>★ ${avg.toFixed(1)}</b>${n > 1 ? " on average" : ""}</p>`;
}


export function sheetView(ctx, id) {
  const m = ctx.byId.get(id);
  if (!m) return "";
  // The card takes on the movie's look: title style from its genre, colours from its poster.
  const look = lookOf(id);
  const lookStyle = look ? ` style="--mm-bg:${look.bg};--mm-glow:${look.glow};--mm-accent:${look.accent};--mm-on:${look.onAccent}"` : "";
  return `<div class="sheet-bg" data-action="close"></div>
  <div id="movie-sheet" tabindex="-1" class="sheet t-${titleStyle(m.genres)}${look ? " themed" : ""}"${lookStyle} role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="sh-bg" aria-hidden="true" style="--a:${genreColour(m.genres[0])};--b:${genreColour(m.genres[1] || m.genres[0])}">${posterUrl(id) ? `<img src="${posterUrl(id)}" alt="">` : ""}</div>
    <div class="sh-tools${notInterestedButton(ctx, id) ? " trio" : ""}">${notInterestedButton(ctx, id)}<button class="btn-icon" data-sheet="share" data-id="${esc(id)}"
      aria-label="Share this movie" title="Share this movie: a link that opens MovieMarkey on it">${ICONS.share}</button>
    <button class="btn-icon" data-action="close" aria-label="Close" title="Close (Esc)">${ICONS.close}</button></div>
    ${ctx.ui.triggers?.id === id ? triggersView(ctx, m) : movieView(ctx, m)}
  </div>`;
}

// The slim bar that stays at the top once you scroll down: the title and your status.
function titleBar(m, status, e) {
  const what = status === "watched" ? `✓ Watched${e.r ? ` · ${esc(starText(e.r))}` : ""}` : status === "want" ? "✓ Marked" : esc(m.year || "");
  return `<div class="sh-bar" aria-hidden="true"><button class="sh-bar-in" data-sheet="top" tabindex="-1"
    title="Back to the top"><b>${esc(m.title)}</b><span>${what}</span></button></div>`;
}

// Beside the poster: title, year and length, director, genre tags, and the small lines.
function headInfo(ctx, m, details, guess) {
  const id = m.id;
  const decade = m.year ? decadeOf(m.year) : "";
  return `<div class="sh-info">
        <h2 id="sheet-title">${esc(m.title)}</h2>
        <p class="meta">${decade ? `<button class="plink" data-sheet="decade" data-v="${esc(decade)}"
          title="See movies from the ${esc(decade)} in Search">${esc(m.year)}</button>` : ""}${m.runtime ? ` · <span title="${m.runtime} minutes">${runtimeText(m.runtime)}</span>` : ""}</p>
        <p class="meta">Directed by ${directorLinks(ctx, m.director)}</p>
        <div class="tags">
          ${m.genres.map((g) => `<button class="chip sh-genre" data-sheet="genre" data-v="${esc(g)}" title="See ${esc(g)} movies in Search" style="--c:${genreColour(g)}">${esc(g)}</button>`).join("")}
          ${isShort(m) ? `<button class="chip" data-sheet="extra" data-v="short" title="See movies under 2 hours in Search">Under 2 hours</button>` : ""}
          ${isGem(m, catalogFame()) ? `<button class="chip" data-sheet="extra" data-v="gems" title="See hidden gems in Search">Hidden gem</button>` : ""}
          ${(details?.tags || []).map((t) => `<span class="tag mood">${esc(t)}</span>`).join("")}
        </div>
        ${tmdbLink(ctx, id)}
        ${sentLine(ctx, id)}
        ${friendsLine(ctx, id)}
        ${guess ? `<p class="guess">Markey thinks you'd give it about <b>${starText(guess)}</b></p>` : ""}
        ${triggersButton(ctx, id)}
      </div>`;
}

// I've seen it, Mark it, Watch trailer and Add to list.
function statusButtons(ctx, m, status, trailer) {
  const id = m.id;
  const { ui } = ctx;
  return `<div class="status${trailer ? " duo" : ""}">
      <button class="btn ${status === "watched" ? "pri" : ""}" data-status="watched" data-id="${esc(id)}" aria-pressed="${status === "watched"}"
        aria-keyshortcuts="W" title="${status === "watched" ? "Tap to take it off Watched" : "Tap once you've seen it. Shortcut: W"}">${status === "watched" ? "✓ Watched" : "I've seen it"}</button>
      ${status === "watched" ? "" : `<button class="btn ${status === "want" ? "pri" : ""} ${ui.flip === id ? "flip" : ""}" data-status="want"
        data-id="${esc(id)}" aria-pressed="${status === "want"}" aria-keyshortcuts="M"
        title="${status === "want" ? "Tap to unmark it" : "Shortcut: M"}">${status === "want" ? "✓ Marked" : "Mark it"}</button>`}
      ${trailer ? `<a class="btn ghost" href="https://www.youtube.com/watch?v=${esc(trailer)}" target="_blank" rel="noopener noreferrer" data-sheet="trailer"
        data-v="${esc(trailer)}" data-name="${esc(m.title)}" aria-keyshortcuts="T" title="Plays right here. Shortcut: T">${ICONS.play}<span>Watch trailer</span></a>` : ""}
      ${listButton(ctx, id)}
    </div>`;
}

// Once you've watched it: your stars and your review.
function ratingBlock(ctx, id, e) {
  const { state, ui } = ctx;
  const review = ui.drafts[id] ?? state.myReviews[id]?.text ?? "";
  const saved = state.myReviews[id]?.text ?? "";
  const fr = friendRatings(ctx, id);
  const vs = vsFriendsText(e.r, fr.avg, fr.n);
  const savedAt = state.myReviews[id] ? `Saved ${esc(timeAgo(state.myReviews[id].at))}` : "";
  return `<div class="blk">
      <h3>Your rating</h3>
      ${starInput(e.r, id, ui.pop?.id === id ? ui.pop.r : 0)}
      ${vs ? `<p class="meta vs">${esc(vs)}</p>` : ""}
      <p class="meta sh-keys">On a keyboard, press 1 to 5 to rate it.</p>
      <label for="review-${esc(id)}" class="h3">Your review</label>
      <textarea id="review-${esc(id)}" data-draft="${esc(id)}" data-saved="${esc(saved)}" rows="4" maxlength="${LIMITS.review.max}" data-cap="review" aria-keyshortcuts="Control+Enter Meta+Enter"
        placeholder="What did you think? Your friends can read this.">${esc(review)}</textarea>
      <div class="btns"><button class="btn sm see-through" id="rv-save" data-action="save-review"
        data-id="${esc(id)}" ${review === saved ? "disabled " : ""}title="Shortcut: Ctrl+Enter (⌘+Enter on a Mac)">${saved ? "Update review" : "Save review"}</button>
      <span class="meta" id="rv-state" aria-live="polite"
        data-when="${savedAt}">${review !== saved ? "Not saved yet" : savedAt}</span>
      <span class="meta rv-count${review.length >= REVIEW_NEAR ? " near" : ""}" id="rv-count">${review.length} / ${LIMITS.review.max}</span></div>
    </div>`;
}

// The movie itself: status, rating, review, details, friends, recommending.
function movieView(ctx, m) {
  const id = m.id;
  const { state, ui } = ctx;
  const e = state.me.entries[id];
  const status = e?.s || "";
  const details = state.details.get(id);
  const guess = !status || status === "want" ? ctx.guessFor(id) : null;
  const trailer = details?.trailer || "";
  const ends = status !== "watched" ? endsAround(m.runtime) : "";
  return `
    ${titleBar(m, status, e)}
    <div class="sh-head">
      ${poster(m, { size: "md" })}
      ${headInfo(ctx, m, details, guess)}
    </div>

    ${statusButtons(ctx, m, status, trailer)}
    ${listBlock(ctx, id)}
    ${removeConfirm(ctx, id, e)}
    ${status && e.at ? `<p class="meta when">${status === "watched" ? "You watched this" : "Marked"} ${esc(whenText(e.at))}</p>` : ""}
    ${status ? reactedLine(ctx, id) : ""}
    ${ends ? `<p class="meta when ends">Press play now and the credits roll around <b>${esc(ends)}</b></p>` : ""}

    ${status === "watched" ? ratingBlock(ctx, id, e) : ""}

    ${seriesStrip(ctx, id)}
    ${watchBlock(ctx, m)}
    ${details ? `<div class="blk">${detailsBlock(ctx, id, details)}</div>` : ""}
    ${friendsBlock(ctx, id, status)}
    ${ui.night?.id === id ? nightBlock(ctx, id) : ""}
    ${fullFor === m.id ? `${moreBlock(ctx, m)}${directorBlock(ctx, m)}` : later(m.id)}`;
}

// Where to watch, right on the page: the services showing this movie in the US, with
// their logos. The list is TMDB's, which gets it from JustWatch, so the JustWatch credit
// line must stay. Asked fresh when the movie opens (events.js) and saved nowhere.
// Until it arrives, or when there's nothing, the block isn't drawn and the
// "Where to watch" button above still opens JustWatch.
// The big-name services show first; repeats ("with Ads") are folded away and the rest
// wait under "View more" (logic/watch-links.js). Every logo is a link: the service's own
// search for this title where it has one, otherwise TMDB's watch page for the movie.
function watchBlock(ctx, m) {
  const w = ctx.state.watch?.get(m.id);
  if (!w) return "";
  const groups = tidyWatch(w);
  if (!groups.length) return "";
  const fallback = w.link || whereToWatchUrl(m);
  const tile = (p) => {
    const img = tmdbImage(p.logo, "w92")
      ? `<img src="${tmdbImage(p.logo, "w92")}" alt="" width="56" height="56" loading="lazy" decoding="async">`
      : `<span class="wt-none" aria-hidden="true">${esc(p.name.slice(0, 1))}</span>`;
    const how = opensSearch(p.name) ? `Search ${p.name} for ${m.title}` : `See ${m.title} on ${p.name} (through TMDB)`;
    return `<li><a class="wt-go" href="${esc(serviceLink(p.name, m, fallback))}" target="_blank" rel="noopener noreferrer" title="${esc(how)}"
      aria-label="${esc(`${p.name} (opens in a new tab)`)}">${img}<span>${esc(p.name)}</span></a></li>`;
  };
  const rows = (pick) => groups.filter((g) => pick(g).length).map((g) => `<div class="wt-row"><span class="wt-kind">${g.label}</span>
      <ul class="wt-list" aria-label="${g.label}">${pick(g).map(tile).join("")}</ul></div>`).join("");
  const more = groups.reduce((n, g) => n + g.more.length, 0);
  return `<div class="blk watch" id="watch-here">
    <h3 class="wt-head">Where to watch <a class="wt-jw" href="${esc(w.link || "https://www.justwatch.com/")}" target="_blank" rel="noopener noreferrer"
      title="Streaming data from JustWatch (opens in a new tab)">${JUSTWATCH_LOGO}</a></h3>
    ${rows((g) => g.top)}
    ${more ? `<details class="wt-more"><summary><span>View more</span> <span class="wt-n">${more}</span><span class="wt-arrow" aria-hidden="true"></span></summary>
      ${rows((g) => g.more)}</details>` : ""}
  </div>`;
}

// Not interested: a thumbs-down beside Share and ✕, only before you've Watched or Marked it.
// Lit once tapped; the movie stays open, and tapping it again undoes it.
function notInterestedButton(ctx, id) {
  if (ctx.state.me.entries[id]?.s) return "";
  const on = Boolean(ctx.state.me.hidden?.[id]);
  return `<button class="btn-icon sh-nope${on ? " on" : ""}" data-action="${on ? "unhide" : "hide"}" data-id="${esc(id)}" data-stay="1" aria-pressed="${on}"
    aria-label="Not interested" title="${on ? "Marked Not interested. Tap to undo" : "Not interested: Markey shows fewer like this"}">${ICONS.thumbDown}</button>`;
}

// Un-watching also wipes the rating and review, and there's no undo. Tapping the lit
// Watched button opens this box (events: sheet-events.js); only Confirm removes.
function lossOf(ctx, id, e) {
  const hasReview = Boolean(ctx.state.myReviews[id]);
  return e?.s === "watched" && (e.r || hasReview) ? (e.r && hasReview ? "rating and review" : e.r ? "rating" : "review") : "";
}
function removeConfirm(ctx, id, e) {
  if (ctx.ui.removeAsk !== id || e?.s !== "watched") return "";
  const loss = lossOf(ctx, id, e);
  return `<div class="sh-ask" role="alertdialog" aria-label="Remove from Watched">
    <p>${loss ? `Taking this off Watched also removes your ${loss}. There's no undo.` : "Take this movie off Watched?"}</p>
    <div class="btns"><button class="btn sm danger-btn" data-status="" data-id="${esc(id)}">Yes, take it off</button>
    <button class="btn sm ghost" data-sheet="remove-cancel" data-id="${esc(id)}">Keep it</button></div></div>`;
}

// More like this: up to 12 movies close to this one, in the same row and cards as Home
// and Search (ui/shelves.js). The picking is logic/for-you/rows.js: counting, no AI.
// Movies you marked Not interested, or that your exclude lists cover, never show here.
//
// Going through ~10,000 movies takes a moment, so each movie's row is worked out once
// and reused until your saved data changes (that's when ctx is rebuilt).
const moreCache = new WeakMap();
const SAME_DIRECTOR = 12; // posters in "More from this director"

// Opening a movie draws its page first WITHOUT the two rows at the bottom (More like this,
// More from this director), then adds them a moment later (ui/app/app.js asks sheetLater()).
// Those rows go through ~10,000 movies and add ~40 posters.
//
// If you do this: draw them in the first go again
// Then this happens: the movie page takes noticeably longer to appear after a tap on an
// old phone, for two rows you can't even see until you scroll down.
let fullFor = null;   // the movie whose page already has its bottom rows
let laterFor = null;  // the movie waiting for them
export const LATER_SPOT = `<div class="sh-later" aria-hidden="true"></div>`; // where the rows will go
function later(id) {
  laterFor = id;
  return LATER_SPOT;
}
// The movie whose bottom rows still need drawing (once), or null.
export function sheetLater() {
  const id = laterFor;
  laterFor = null;
  return id;
}
export function sheetFull(id) {
  fullFor = id;
}
// The two rows by themselves: exactly what a page drawn with them has where LATER_SPOT was,
// so they can be put into the page that's already showing (ui/movie-page/sheet-later.js).
// The slow half of the rows, by itself: finding the movies closest to this one (kept for
// sheetRows, which then only writes them out).
export function sheetWarm(ctx, id) {
  const m = ctx.byId.get(id);
  if (m) similarTo(ctx, m);
}
export function sheetRows(ctx, id) {
  const m = ctx.byId.get(id);
  return m ? `${moreBlock(ctx, m)}${directorBlock(ctx, m)}` : "";
}

function similarTo(ctx, m) {
  let byMovie = moreCache.get(ctx);
  if (!byMovie) moreCache.set(ctx, (byMovie = new Map()));
  if (!byMovie.has(m.id)) {
    const me = ctx.state.me;
    byMovie.set(m.id, moreLikeThis(m, ctx.allMovies, {
      skip: (x) => Boolean(me.hidden?.[x.id]) || ctx.isExcluded(x),
      // Ties go to the movie you'd like more: Markey's guess, or your own rating if you've seen it.
      liking: (id) => ctx.guessFor(id) ?? me.entries[id]?.r ?? 0,
    }));
  }
  return byMovie.get(m.id);
}

// The line under each poster: why it's here.
const whyText = (why) => (why.type === "director" ? "Same director"
  : why.type === "actor" ? `With ${why.actor}`
  : why.genres.join(" · "));

function moreBlock(ctx, m) {
  const items = similarTo(ctx, m);
  if (!items.length) return "";
  return shelf({ id: "row-more", title: "More like this", level: 3,
    cards: items.map((x) => card(ctx, x.movie, esc(whyText(x.why)), { quick: "mark", badge: ctx.badge(x.movie.id) })) });
}

// More from this director: their other movies, newest first. Movies already in
// "More like this" just above are left out, so no poster shows twice; with fewer than
// two left, the row isn't drawn.
function directorBlock(ctx, m) {
  if (!m.director) return "";
  const above = new Set(similarTo(ctx, m).map((x) => x.movie.id));
  const me = ctx.state.me;
  const theirs = ctx.allMovies.filter((x) => x.id !== m.id && x.director === m.director && !above.has(x.id) && !me.hidden?.[x.id] && !ctx.isExcluded(x))
    .sort((a, b) => (b.year || 0) - (a.year || 0)).slice(0, SAME_DIRECTOR);
  if (theirs.length < 2) return "";
  return shelf({ id: "row-director", title: `More from ${esc(m.director)}`, level: 3,
    cards: theirs.map((x) => card(ctx, x, esc(x.year || ""), { quick: "mark", badge: ctx.badge(x.id) })) });
}

// The way into the Triggers view, a small button under Markey's guess. The warning
// comes first, inside it.
function triggersButton(ctx, id) {
  return `<button class="btn sm sh-trig" data-action="triggers-open" data-id="${esc(id)}"
    title="Check for things like animal deaths or self-harm before you watch">${ICONS.alert}<span>Triggers</span></button>`;
}

function detailsBlock(ctx, id, d) {
  // Cast awards (Wikidata): asked for the first time this movie is drawn with its cast;
  // the page redraws when they arrive (events.js listens with onAwards).
  const wins = d.cast?.length ? wantAwards(ctx.state.tmdbIds.get(id)) : undefined;
  return `<h3>About this movie</h3>
    ${d.overview ? `<p>${esc(d.overview)}</p>` : `<p class="sub">Markey doesn't know this one well enough to describe it.</p>`}
    ${d.cast?.length ? `<h3>Key cast</h3><ul class="cast">${d.cast.map((c) => castRow(c, wins, personLink(ctx, c.name))).join("")}</ul>` : ""}
    <p class="meta">From TMDB.</p>`;
}

// The TMDB logo, linking to this movie's page on themoviedb.org.
function tmdbLink(ctx, id) {
  const url = tmdbPage(ctx.state.tmdbIds.get(id));
  return url ? `<a class="tmdb-link" href="${esc(url)}" target="_blank" rel="noopener" aria-label="See this movie on TMDB">${TMDB_LOGO}</a>` : "";
}


