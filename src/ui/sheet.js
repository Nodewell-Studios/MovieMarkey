// The movie sheet: opens over any tab when you tap a poster.
// Status (Watched / Mark it), rating, review, details, where to watch,
// friends' reviews (through the privacy gate), More like this, and
// recommending to a friend.
import { esc, avatar, poster, posterUrl, starInput, starText, genreColour, timeAgo, runtimeText, ICONS, whoLink } from "./dom.js";
import { reactBar, reactedLine } from "./reactions.js";
import { canReadReview } from "../logic/privacy.js";
import { whereToWatchUrl } from "../logic/links.js";
import { tmdbPage, posterUrl as tmdbImage } from "../v2/tmdb.js";
import { tidyWatch, serviceLink, opensSearch } from "../logic/watch-links.js";
import TMDB_LOGO from "../assets/tmdb-logo.svg";
import { titleStyle } from "../logic/look.js";
import { lookOf } from "./look.js";
import { triggersView } from "./triggers.js";
import { shelf, card } from "./shelves.js";
import { moreLikeThis } from "../logic/rows.js";
import { nightBlock } from "./nights.js";
import { listBlock, listButton } from "./lists.js";
import { isShort, isGem } from "../logic/filter.js";
import { hasPage } from "../logic/person.js";
import { decadeOf } from "../logic/catalog.js";
import { vsFriendsText, endsAround } from "../logic/sheet-text.js";
import { CATALOG } from "../data/movies.js";
import { seriesStrip } from "./series.js";
import { wantAwards } from "./awards.js";
import { castRow } from "./cast-awards.js";

// Each catalog movie's place in the fame order: what "hidden gem" is measured with,
// the same way Home and Search do it.
const fame = new Map(CATALOG.map((m, i) => [m.id, i]));

// "today", "3 days ago", or "on Mar 3, 2026" for anything older than a month.
const whenText = (ms) => { const t = timeAgo(ms); return /^\d|^today|^yesterday/.test(t) ? t : `on ${t}`; };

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

// A friend sent you this movie: say who, and what they wrote, at the top of its page.
function sentLine(ctx, id) {
  const sent = ctx.friends.flatMap((f) => (ctx.state.people.get(f.id)?.sentToMe || []).filter((r) => r.movieId === id).map((r) => ({ f, r })))
    .sort((a, b) => (b.r.at || 0) - (a.r.at || 0));
  if (!sent.length) return "";
  const { f, r } = sent[0];
  return `<p class="guess sent">${whoLink(ctx, f.id, avatar(ctx.profileOf(f.id)))}<span><b>${whoLink(ctx, f.id, esc(ctx.nameOf(f.id)))}</b> sent you this${r.note ? `: “${esc(r.note)}”` : ""}${sent.length > 1 ? ` <span class="meta">and ${sent.length - 1} more ${sent.length === 2 ? "friend" : "friends"} did too</span>` : ""}</span></p>`;
}

export function sheetView(ctx, id) {
  const m = ctx.byId.get(id);
  if (!m) return "";
  // The card takes on the movie's look: title style from its genre, colours from its poster (v2).
  const look = lookOf(id);
  const lookStyle = look ? ` style="--mm-bg:${look.bg};--mm-glow:${look.glow};--mm-accent:${look.accent};--mm-on:${look.onAccent}"` : "";
  return `<div class="sheet-bg" data-action="close"></div>
  <article id="movie-sheet" tabindex="-1" class="sheet t-${titleStyle(m.genres)}${look ? " themed" : ""}"${lookStyle} role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="sh-bg" aria-hidden="true" style="--a:${genreColour(m.genres[0])};--b:${genreColour(m.genres[1] || m.genres[0])}">${posterUrl(id) ? `<img src="${posterUrl(id)}" alt="">` : ""}</div>
    <div class="sh-tools${notInterestedButton(ctx, id) ? " trio" : ""}">${notInterestedButton(ctx, id)}${ctx.state.platform === "web" ? `<button class="x" data-sheet="share" data-id="${esc(id)}" aria-label="Share this movie" title="Share this movie: a link that opens MovieMarkey on it">${ICONS.share}</button>` : ""}
    <button class="x" data-action="close" aria-label="Close" title="Close (Esc)">${ICONS.close}</button></div>
    ${ctx.ui.triggers?.id === id ? triggersView(ctx, m) : movieView(ctx, m)}
  </article>`;
}

// The movie itself: status, rating, review, details, friends, recommending.
function movieView(ctx, m) {
  const id = m.id;
  const { state, ui } = ctx;
  const e = state.me.entries[id];
  const status = e?.s || "";
  const details = state.details.get(id);
  const review = ui.drafts[id] ?? state.myReviews[id]?.text ?? "";
  const guess = !status || status === "want" ? ctx.guessFor(id) : null;
  const trailer = details?.trailer || "";
  const saved = state.myReviews[id]?.text ?? "";
  const web = state.platform === "web";
  const fr = friendRatings(ctx, id);
  const vs = status === "watched" ? vsFriendsText(e.r, fr.avg, fr.n) : "";
  const ends = status !== "watched" ? endsAround(m.runtime) : "";
  const decade = m.year ? decadeOf(m.year) : "";
  return `
    <div class="sh-bar" aria-hidden="true"><button class="sh-bar-in" data-sheet="top" tabindex="-1" title="Back to the top"><b>${esc(m.title)}</b><span>${status === "watched" ? `✓ Watched${e.r ? ` · ${esc(starText(e.r))}` : ""}` : status === "want" ? "✓ Marked" : esc(m.year || "")}</span></button></div>
    <header class="sh-head">
      ${poster(m, { size: "md" })}
      <div class="sh-info">
        <h2 id="sheet-title">${esc(m.title)}</h2>
        <p class="meta">${decade ? `<button class="plink" data-sheet="decade" data-v="${esc(decade)}" title="See movies from the ${esc(decade)} in Search">${esc(m.year)}</button>` : ""}${m.runtime ? ` · <span title="${m.runtime} minutes">${runtimeText(m.runtime)}</span>` : ""}</p>
        <p class="meta">Directed by ${directorLinks(ctx, m.director)}</p>
        <div class="tags">
          ${m.genres.map((g) => `<button class="tag" data-sheet="genre" data-v="${esc(g)}" title="See ${esc(g)} movies in Search" style="--c:${genreColour(g)}">${esc(g)}</button>`).join("")}
          ${isShort(m) ? `<button class="tag extra" data-sheet="extra" data-v="short" title="See movies under 2 hours in Search">Under 2 hours</button>` : ""}
          ${isGem(m, fame) ? `<button class="tag extra" data-sheet="extra" data-v="gems" title="See hidden gems in Search">Hidden gem</button>` : ""}
          ${(details?.tags || []).map((t) => `<span class="tag mood">${esc(t)}</span>`).join("")}
        </div>
        ${tmdbLink(ctx, id)}
        ${sentLine(ctx, id)}
        ${friendsLine(ctx, id)}
        ${guess ? `<p class="guess">Markey thinks you'd give it about <b>${starText(guess)}</b></p>` : ""}
        ${triggersButton(ctx, id)}
      </div>
    </header>

    <div class="status${trailer ? " duo" : ""}">
      <button class="btn ${status === "watched" ? "pri" : ""}" data-status="watched" data-id="${esc(id)}" aria-pressed="${status === "watched"}" aria-keyshortcuts="W" title="${status === "watched" ? "Tap to take it off Watched" : "Tap once you've seen it. Shortcut: W"}">${status === "watched" ? "✓ Watched" : "I've seen it"}</button>
      ${status === "watched" ? "" : `<button class="btn ${status === "want" ? "pri" : ""} ${ui.flip === id ? "flip" : ""}" data-status="want" data-id="${esc(id)}" aria-pressed="${status === "want"}" aria-keyshortcuts="M" title="${status === "want" ? "Tap to unmark it" : "Shortcut: M"}">${status === "want" ? "✓ Marked" : "Mark it"}</button>`}
      ${trailer ? `<a class="btn ghost" href="https://www.youtube.com/watch?v=${esc(trailer)}" target="_blank" rel="noopener noreferrer" data-sheet="trailer" data-v="${esc(trailer)}" data-name="${esc(m.title)}" aria-keyshortcuts="T" title="Plays right here. Shortcut: T">${ICONS.play}<span>Watch trailer</span></a>` : ""}
      ${listButton(ctx, id)}
    </div>
    ${listBlock(ctx, id)}
    ${removeConfirm(ctx, id, e)}
    ${status && e.at ? `<p class="meta when">${status === "watched" ? "You watched this" : "Marked"} ${esc(whenText(e.at))}</p>` : ""}
    ${status ? reactedLine(ctx, id) : ""}
    ${ends ? `<p class="meta when ends">Press play now and the credits roll around <b>${esc(ends)}</b></p>` : ""}

    ${status === "watched" ? `<div class="blk">
      <h3>Your rating</h3>
      ${starInput(e.r, id, ui.pop?.id === id ? ui.pop.r : 0)}
      ${vs ? `<p class="meta vs">${esc(vs)}</p>` : ""}
      <p class="meta keys">On a keyboard, press 1 to 5 to rate it.</p>
      <label for="review-${esc(id)}" class="h3">Your review</label>
      <textarea id="review-${esc(id)}" data-draft="${esc(id)}" data-saved="${esc(saved)}" rows="4" maxlength="4000" aria-keyshortcuts="Control+Enter Meta+Enter" placeholder="What did you think? Friends only see this once they've watched it too.">${esc(review)}</textarea>
      <div class="btns"><button class="btn sm pri" id="rv-save" data-action="save-review" data-id="${esc(id)}" ${review === saved ? "disabled " : ""}title="Shortcut: Ctrl+Enter (⌘+Enter on a Mac)">${saved ? "Update review" : "Save review"}</button>
      <span class="meta" id="rv-state" aria-live="polite" data-when="${state.myReviews[id] ? `Saved ${esc(timeAgo(state.myReviews[id].at))}` : ""}">${review !== saved ? "Not saved yet" : state.myReviews[id] ? `Saved ${esc(timeAgo(state.myReviews[id].at))}` : ""}</span>
      <span class="meta rv-count${review.length >= 3600 ? " near" : ""}" id="rv-count">${review.length} / 4000</span></div>
    </div>` : ""}

    ${seriesStrip(ctx, id)}
    ${watchBlock(ctx, m)}
    ${details || ctx.ui.aiReady ? `<div class="blk">${detailsBlock(ctx, id, details)}</div>` : ""}
    ${friendsBlock(ctx, id, status)}
    ${ui.night?.id === id ? nightBlock(ctx, id) : ""}
    ${moreBlock(ctx, m)}
    ${directorBlock(ctx, m)}
    ${sendBlock(ctx, id)}`;
}

// Where to watch, right on the page (v2): the services showing this movie in the US, with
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
    return `<li><a class="wt-go" href="${esc(serviceLink(p.name, m, fallback))}" target="_blank" rel="noopener noreferrer" title="${esc(how)}" aria-label="${esc(`${p.name} (opens in a new tab)`)}">${img}<span>${esc(p.name)}</span></a></li>`;
  };
  const rows = (pick) => groups.filter((g) => pick(g).length).map((g) => `<div class="wt-row"><span class="wt-kind">${g.label}</span>
      <ul class="wt-list" aria-label="${g.label}">${pick(g).map(tile).join("")}</ul></div>`).join("");
  const more = groups.reduce((n, g) => n + g.more.length, 0);
  return `<div class="blk watch" id="watch-here">
    <h3>Where to watch</h3>
    ${rows((g) => g.top)}
    ${more ? `<details class="wt-more"><summary><span>View more</span> <span class="meta">${more}</span><span class="wt-arrow" aria-hidden="true"></span></summary>
      ${rows((g) => g.more)}</details>` : ""}
    <p class="meta">In the US. Streaming data from <a href="https://www.justwatch.com/" target="_blank" rel="noopener noreferrer">JustWatch</a>${w.link ? `. <a href="${esc(w.link)}" target="_blank" rel="noopener noreferrer">Prices and links</a>` : ""}</p>
  </div>`;
}

// Not interested: a thumbs-down beside Share and ✕, only before you've Watched or Marked it.
// Lit once tapped; the movie stays open, and tapping it again undoes it.
function notInterestedButton(ctx, id) {
  if (ctx.state.me.entries[id]?.s) return "";
  const on = Boolean(ctx.state.me.hidden?.[id]);
  return `<button class="x sh-nope${on ? " on" : ""}" data-action="${on ? "unhide" : "hide"}" data-id="${esc(id)}" data-stay="1" aria-pressed="${on}" aria-label="Not interested" title="${on ? "Marked Not interested. Tap to undo" : "Not interested: Markey shows fewer like this"}">${ICONS.thumbDown}</button>`;
}

// Un-watching also wipes the rating and review, and there's no undo. Tapping the lit
// Watched button opens this box (events: sheet-events.js); only Confirm removes.
export function lossOf(ctx, id, e) {
  const hasReview = Boolean(ctx.state.myReviews[id]);
  return e?.s === "watched" && (e.r || hasReview) ? (e.r && hasReview ? "rating and review" : e.r ? "rating" : "review") : "";
}
function removeConfirm(ctx, id, e) {
  if (ctx.ui.removeAsk !== id || e?.s !== "watched") return "";
  const loss = lossOf(ctx, id, e);
  return `<div class="rm-confirm" role="alertdialog" aria-label="Remove from Watched">
    <p>${loss ? `Taking this off Watched also removes your ${loss}. There's no undo.` : "Take this movie off Watched?"}</p>
    <div class="btns"><button class="btn sm warn" data-status="" data-id="${esc(id)}">Confirm remove</button>
    <button class="btn sm ghost" data-sheet="remove-cancel" data-id="${esc(id)}">Keep it</button></div></div>`;
}

// More like this: up to 12 movies close to this one, in the same row and cards as Home
// and Search (ui/shelves.js). The picking is logic/rows.js: counting, no AI.
// Movies you marked Not interested, or that your exclude lists cover, never show here.
//
// Going through ~10,000 movies takes a moment, so each movie's row is worked out once
// and reused until your saved data changes (that's when ctx is rebuilt).
const moreCache = new WeakMap();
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
    .sort((a, b) => (b.year || 0) - (a.year || 0)).slice(0, 12);
  if (theirs.length < 2) return "";
  return shelf({ id: "row-director", title: `More from ${esc(m.director)}`, level: 3,
    cards: theirs.map((x) => card(ctx, x, esc(x.year || ""), { quick: "mark", badge: ctx.badge(x.id) })) });
}

// v2: the way into the Triggers view, a small button under Markey's guess. The warning
// comes first, inside it.
function triggersButton(ctx, id) {
  if (ctx.state.platform !== "web") return "";
  return `<button class="btn sm sh-trig" data-action="triggers-open" data-id="${esc(id)}" title="Check for things like animal deaths or self-harm before you watch">${ICONS.alert}<span>Triggers</span></button>`;
}

function detailsBlock(ctx, id, d) {
  const ui = ctx.ui;
  if (ui.detailsLoading === id) return `<p class="sub pulse">Markey is writing a spoiler-free overview…</p>`;
  if (!d) {
    return `<h3>About this movie</h3>
      <button class="btn sm" data-action="get-details" data-id="${esc(id)}">${ICONS.spark}<span>Get overview & cast</span></button>
      <p class="meta">Spoiler-free. Looked up once, then saved for everyone.</p>
      ${ui.detailsError ? `<p class="sub err">${esc(ui.detailsError)}</p>` : ""}`;
  }
  // Cast awards (Wikidata): asked for the first time this movie is drawn with its cast;
  // the page redraws when they arrive (events.js listens with onAwards).
  const wins = ctx.state.platform === "web" && d.cast?.length ? wantAwards(ctx.state.tmdbIds.get(id)) : undefined;
  return `<h3>About this movie</h3>
    ${d.overview ? `<p>${esc(d.overview)}</p>` : `<p class="sub">Markey doesn't know this one well enough to describe it.</p>`}
    ${d.cast?.length ? `<h3>Key cast</h3><ul class="cast">${d.cast.map((c) => castRow(c, wins, personLink(ctx, c.name))).join("")}</ul>` : ""}
    <p class="meta">${ctx.state.platform === "web" ? "From TMDB." : "Written by AI. It can get details wrong."}</p>`;
}

// v2: the TMDB logo, linking to this movie's page on themoviedb.org.
function tmdbLink(ctx, id) {
  const url = ctx.state.platform === "web" ? tmdbPage(ctx.state.tmdbIds.get(id)) : null;
  return url ? `<a class="tmdb-link" href="${esc(url)}" target="_blank" rel="noopener" aria-label="See this movie on TMDB">${TMDB_LOGO}</a>` : "";
}

// Reactions under a friend's line: on their review when you can read it, otherwise on
// their rating. A review you can't read yet never gets a button (ui/reactions.js).
function friendBar(ctx, f, id, onReview) {
  const name = ctx.nameOf(f.id);
  const title = ctx.byId.get(id)?.title || "this movie";
  return onReview
    ? reactBar(ctx, { owner: f.id, movieId: id, target: "review", about: `${name}'s review of ${title}` })
    : reactBar(ctx, { owner: f.id, movieId: id, target: "mark", about: `${name}'s ${ctx.state.people.get(f.id)?.doc?.entries?.[id]?.r ? "rating" : "watch"} of ${title}` });
}

function friendsBlock(ctx, id, myStatus) {
  const all = ctx.friends.map((f) => ({ f, e: ctx.state.people.get(f.id)?.doc?.entries?.[id], rv: ctx.state.people.get(f.id)?.reviews?.[id] }));
  // Friends with something written come first, then the highest ratings.
  const seen = all.filter((x) => x.e?.s === "watched")
    .sort((a, b) => Boolean(b.rv?.text) - Boolean(a.rv?.text) || (b.e.r || 0) - (a.e.r || 0));
  const want = all.filter((x) => x.e?.s === "want");
  // None of them have this movie yet: say nothing (Titus: the empty Friends box was clutter).
  if (!seen.length && !want.length) return "";
  const mine = ctx.state.me.entries[id];
  const open = ctx.ui.sheetOpen;
  // A long review shows its first lines with "Read more", so one essay doesn't bury the rest.
  const reviewText = (f, rv) => {
    const long = rv.text.length > 420;
    const key = `${id}:${f.id}`;
    const isOpen = Boolean(open?.has(key));
    return `<p${long && !isOpen ? ` class="clamp"` : ""}>${esc(rv.text)}</p>${long ? `<button class="link more" data-sheet="more" data-v="${esc(key)}" aria-expanded="${isOpen}">${isOpen ? "Show less" : "Read more"}</button>` : ""}`;
  };
  const unlocked = canReadReview(ctx.state.me.entries, id);
  const written = seen.filter((x) => x.rv?.text).length;
  const names = want.map((x) => ctx.nameOf(x.f.id));
  const wantLine = names.length
    ? `<p class="also">${want.slice(0, 5).map((x) => whoLink(ctx, x.f.id, avatar(ctx.profileOf(x.f.id)))).join("")}<span>${esc(names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more want` : names.length === 2 ? `${names.join(" and ")} want` : `${names[0]} wants`)} to watch this too</span></p>`
    : "";
  if (!seen.length) return `<div class="blk"><h3>Friends</h3>${wantLine}</div>`;
  return `<div class="blk"><h3>Friends who've seen it <span class="h-n">${seen.length}</span></h3>
    <ul class="reviews">${seen.map(({ f, e, rv }) => `<li>
      ${whoLink(ctx, f.id, avatar(ctx.profileOf(f.id)))}
      <div class="rv"><strong>${whoLink(ctx, f.id, esc(ctx.nameOf(f.id)))}</strong> <span class="gold">${esc(starText(e.r))}</span>${mine?.s === "watched" && mine.r && mine.r === e.r ? ` <span class="meta same">same as you</span>` : ""}${rv?.text && rv.at ? ` <span class="meta rv-when">${esc(timeAgo(rv.at))}</span>` : ""}
        ${rv?.text ? (unlocked ? reviewText(f, rv) : `<p class="locked">${ICONS.lock}<span>Mark it Watched to read this review</span></p>`) : ""}
        ${friendBar(ctx, f, id, rv?.text && unlocked)}
      </div></li>`).join("")}</ul>
    ${!unlocked && myStatus !== "watched" && written ? `<p class="meta">${written === 1 ? "1 review is" : `${written} reviews are`} waiting for you. Reviews stay hidden until you've seen it, so nothing gets spoiled.</p>` : ""}
    ${wantLine}
  </div>`;
}

function sendBlock(ctx, id) {
  if (ctx.state.mode !== "shared" || !ctx.friends.length) return "";
  const s = ctx.ui.send;
  // Friends who don't have this movie yet come first. The rest say why they might not need it.
  const has = (f) => ctx.state.people.get(f.id)?.doc?.entries?.[id]?.s || "";
  const order = [...ctx.friends].sort((a, b) => Boolean(has(a)) - Boolean(has(b)));
  const note = (f) => (has(f) === "watched" ? " (seen it)" : has(f) === "want" ? " (already Marked it)" : "");
  return `<form class="blk form" data-form="send" data-id="${esc(id)}">
    <h3>Recommend to a friend</h3>
    <div class="two">
      <label>Friend<select id="send-to">${order.map((f) => `<option value="${esc(f.id)}">${esc(ctx.nameOf(f.id) + note(f))}</option>`).join("")}</select></label>
      <label>Note (optional) <span class="meta" id="send-count" hidden>0 / 280</span><input id="send-note" maxlength="280" placeholder="You'd love the ending"></label>
    </div>
    <div class="btns"><button class="btn sm pri" type="submit" ${s.sending ? "disabled" : ""}>${ICONS.send}<span>${s.sending ? "Sending…" : "Send"}</span></button>
    ${s.sentFor === id ? `<span class="meta">Sent!</span>` : ""}</div>
  </form>`;
}
