// The streaming-site pieces Home and Search share: the big spotlight (hero), sideways rows
// of posters (shelves) and the poster cards in them. One copy, so both tabs look the same.
// Home stacks five heroes into its billboard (billboard, at the bottom of the hero).
//
// If you do this: copy these into a view and change the copy
// Then this happens: Home and Search drift apart again, which is what this file fixed.
import { esc, poster, posterUrl, markey, genreColour, ICONS } from "./dom.js";
import { nightQuick } from "./nights.js";
import { nameLinks } from "./person-link.js";
import { row as railRow } from "./later-rows.js";

const half = (x) => Math.round(x * 2) / 2;

// A movie's length the way a streaming site says it: 134 -> "2h 14m", 120 -> "2h", 45 -> "45m".
export function runtimeText(mins) {
  const n = Math.round(Number(mins));
  if (!(n > 0)) return "";
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

// What everyone thinks of a movie: TMDB's average score (0 to 10, src/data/scores.js)
// turned into stars out of 5, one decimal. 7.8 -> 3.9. Under Home's posters (NOD-474).
// Rotten Tomatoes has no free way to get its scores, so it's TMDB's (free, and already ours).
//
// If you do this: show it for a movie only a handful of people voted on
// Then this happens: an obscure movie with 3 votes shows ★ 5 and looks like a classic.
export const RATING_MIN_VOTES = 100;
export function outOfFive(movie) {
  const s = movie?.tmdbScore;
  if (typeof s !== "number" || !(s > 0) || !(movie.tmdbVotes >= RATING_MIN_VOTES)) return null;
  return Math.round(s * 5) / 10;
}

// The caption: "★ 3.9 TMDB" in white, so it never looks like Markey's gold guess.
// "" when the movie has no trusted score.
export function publicStars(movie) {
  const n = outOfFive(movie);
  if (n === null) return "";
  const t = n.toFixed(1);
  return `<span class="tm-rate" role="img" aria-label="Rated ${t} out of 5 on TMDB"><b aria-hidden="true">★ ${t}</b><small aria-hidden="true">TMDB</small></span>`;
}

// Markey's guess as a small gold rating: "★ 4.5"
export function fit(score) {
  return `<b class="fit">★ ${half(score).toFixed(1).replace(".0", "")}</b>`;
}

// The hero's buttons: Mark it (or "Marked"), Watched it, and Not interested (not on Search's
// compact hero). s is your status for the movie: "want", "watched" or nothing.
function heroButtons(m, s, compact) {
  const status = s === "want" ? `<span class="btn big pri done">${ICONS.check}<span>Marked</span></span>`
    : s === "watched" ? ""
    : `<button class="btn big pri" data-status="want" data-id="${esc(m.id)}">${ICONS.plus}<span>Mark it</span></button>`;
  // "Watched it": clear glass, same action as "I've seen it" on the movie page (tap again to take it off). The title and the poster open the movie page.
  const seen = `<button class="btn big bb-seen${s === "watched" ? " on" : ""}" data-status="watched" data-id="${esc(m.id)}" aria-pressed="${s === "watched"}"
    title="${s === "watched" ? "Tap to take it off Watched" : "Tap once you've seen it"}">${ICONS.check}<span>${s === "watched" ? "Watched" : "Watched it"}</span></button>`;
  return `${status}
          ${seen}
          ${compact ? "" : `<button class="btn-icon" data-action="hide" data-id="${esc(m.id)}" aria-label="Not interested in ${esc(m.title)}"
            title="Not interested">${ICONS.nope}</button>`}`;
}

// The big movie at the top. The poster, blurred and darkened, fills the background; on Home
// the movie's wide backdrop picture covers it once it arrives (ui/movie-art.js fills the
// empty .hero-backdrop box after the draw). With no picture at all, the genre colours glow.
//   score    Markey's guess, or null to leave it out
//   eyebrow  the small line above the title ("Markey's pick for you", "Top result")
//   id       the title's id: must be unique on the page
//   compact  a shorter version, for Search
//   slide    a pick on Home's billboard: { on } (true for the one showing). See billboard().
export function hero(ctx, { movie: m, score = null, why = "", eyebrow = "Markey's pick for you", id = "hero-title", compact = false, recs = false, slide = null }) {
  const bg = posterUrl(m.id, "w92"); // blurred beyond recognition, so the tiniest size does
  const a = genreColour(m.genres[0]);
  const b = genreColour(m.genres[1] || m.genres[0]);
  const len = m.title.length;
  const size = len > 40 ? "s" : len > 22 ? "m" : "";
  const cast = (m.cast || []).slice(0, 3);
  const s = ctx.state.me.entries[m.id]?.s;
  // A billboard pick that isn't showing is "inert": it can't be tabbed to, tapped or read out.
  const cls = `hero${compact ? " compact" : ""}${slide ? ` bb-slide${slide.on ? " on" : ""}` : ""}`;
  const asSlide = slide ? ` role="group" aria-roledescription="slide" data-pick="${esc(m.id)}"${slide.on ? "" : " inert"}` : "";
  return `<section class="${cls}"${recs ? " data-recs" : ""}${asSlide} aria-labelledby="${id}" style="--a:${a};--b:${b}">
    <div class="hero-bg" aria-hidden="true">${bg ? `<img src="${bg}" alt="" decoding="async">` : ""}${recs ? `<div class="hero-backdrop" data-id="${esc(m.id)}"></div>` : ""}</div>
    <div class="hero-in">
      <div class="hero-txt">
        <p class="eyebrow">${markey("happy", 22)}<span>${esc(eyebrow)}</span></p>
        <h1 id="${id}" class="hero-t ${size}"><button type="button" class="hero-t-go" data-open="${esc(m.id)}" title="Open ${esc(m.title)}">${esc(m.title)}</button></h1>
        <p class="hero-meta">${score != null ? fit(score) : ""}<span>${[m.year, runtimeText(m.runtime), m.genres.join(", ")].filter(Boolean).map(esc).join(" · ")}</span></p>
        <p class="hero-by">Directed by
          <span class="by-dir">${nameLinks(ctx.movies, m.director)}</span>${cast.length ? ` · With <span class="by-cast">${cast.map((c) => nameLinks(ctx.movies, c)).join(", ")}</span>` : ""}</p>
        ${why ? `<p class="hero-why glass">${esc(why)}</p>` : ""}
        <div class="hero-btns">
          ${heroButtons(m, s, compact)}
        </div>
      </div>
      <div class="hero-art">${poster(m, { size: "feat", later: Boolean(slide && !slide.on), first: !slide || slide.on })}</div>
    </div>
  </section>`;
}

// Home's billboard: Markey's top picks stacked in one spot, one showing at a time, with a
// dot for each. This only draws it; ui/billboard.js moves it along every few seconds.
//   picks  [{ movie, score, why }], best first
//   at     which one is showing (0 is the first)
// Each pick is a whole hero with its OWN buttons, so Mark it, More info and Not interested
// always act on the movie you're looking at.
//
// If you do this: draw one hero and swap the words inside it when the billboard moves
// Then this happens: for a moment the title says one movie while the buttons still carry
// the last one's id, and a quick tap Marks the wrong movie.
export function billboard(ctx, picks, at = 0) {
  if (!picks.length) return "";
  if (picks.length === 1) return hero(ctx, { ...picks[0], recs: true });
  const n = picks.length;
  return `<section class="billboard" aria-roledescription="carousel" aria-label="Markey's top ${n} picks for you">
    ${picks.map((p, i) => hero(ctx, { ...p, recs: true, id: `hero-title-${i}`, eyebrow: `Markey's #${i + 1} pick for you`, slide: { on: i === at } })).join("")}
    <div class="bb-arrows">
      <span class="bb-next" aria-hidden="true">Next: <b>${esc(picks[(at + 1) % n].movie.title)}</b></span>
      ${pauseButton(Boolean(ctx.ui.bbPaused))}
      <button class="btn-icon bb-arrow" data-bbstep="-1" aria-label="Previous pick" title="Previous pick">${ICONS.left}</button>
      <button class="btn-icon bb-arrow" data-bbstep="1" aria-label="Next pick" title="Next pick">${ICONS.right}</button>
    </div>
    <div class="bb-dots" role="group" aria-label="Choose a pick">${picks.map((p, i) =>
      `<button class="bb-dot${i === at ? " on" : ""}" id="bb-dot-${i}" data-bb="${i}" title="${esc(p.movie.title)}"
        aria-label="Pick ${i + 1} of ${n}: ${esc(p.movie.title)}"${i === at ? ` aria-current="true"` : ""}></button>`).join("")}</div>
  </section>`;
}

// The billboard's pause button. Anything that moves by itself needs a way to stop it.
// ui/billboard.js flips it in place when pressed (it never redraws the page).
const PAUSE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>`;
const PLAY = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>`;
function pauseButton(paused) {
  const label = paused ? "Start the billboard moving again" : "Stop the billboard moving";
  return `<button class="btn-icon bb-arrow bb-pause" data-bbpause aria-pressed="${paused}" aria-label="${label}"
    title="${paused ? "Play" : "Pause"}"><span class="ic-pause">${PAUSE}</span><span class="ic-play">${PLAY}</span></button>`;
}

// A titled row of posters that scrolls sideways. id must be unique: it keeps the row's
// scroll spot when the page redraws. more: an optional link or button beside the title.
// level: the title's heading level. 2 on a tab; 3 inside the movie sheet, where the
// movie's own title is the 2.
// note: one quiet line under the title that says what the row is (already escaped).
// later: true lets the posters wait until you scroll near the row (Home's lower rows, ui/later-rows.js).
export function shelf({ id, title, more = "", cards, recs = false, level = 2, note = "", later = false }) {
  const h = level === 3 ? "h3" : "h2";
  return `<section class="shelf"${recs ? " data-recs" : ""} aria-labelledby="${id}-h">
    <div class="shelf-h"><${h} id="${id}-h">${title}</${h}><span class="pages" aria-hidden="true"></span>${more}</div>
    ${note ? `<p class="shelf-note">${note}</p>` : ""}
    <div class="rail" data-start>
      <button class="rail-btn prev" data-scroll="-1" data-row="${id}" tabindex="-1" aria-label="Scroll left">${ICONS.left}</button>
      ${railRow(id, cards.join(""), later)}
      <button class="rail-btn next" data-scroll="1" data-row="${id}" tabindex="-1" aria-label="Scroll right">${ICONS.right}</button>
    </div>
  </section>`;
}

// One poster with a caption under it. capHtml must already be escaped.
//   quick  true: Mark it, Seen it (opens the movie so you can rate it) and Not interested show when you point at the poster;
//          "mark": Mark it only (Search, where Not interested would be confusing).
//          Computers only; phones use the movie sheet.
//          A small calendar joins them when you have friends: Plan a movie night (ui/nights.js).
//   badge  your status on the poster ("Marked", "★★★★")
export function card(ctx, movie, capHtml, { quick = false, badge = "" } = {}) {
  const id = esc(movie.id);
  const t = esc(movie.title);
  const marked = ctx.state.me.entries[movie.id]?.s === "want";
  const watched = ctx.state.me.entries[movie.id]?.s === "watched";
  const markBtn = marked ? `<span class="qbtn on" title="Marked">${ICONS.check}</span>`
    : `<button class="qbtn" data-status="want" data-id="${id}" aria-label="Mark ${t}" data-tip="Mark it">${ICONS.plus}</button>`;
  const qa = !quick || (quick === "mark" && watched) ? "" : `<div class="qa">${markBtn}
      ${quick === "mark" ? "" : `<button class="qbtn" data-open="${id}" aria-label="Seen ${t}? Rate it" data-tip="Seen it? Rate it">${EYE}</button>`}
      ${quick === "mark" ? "" : `<button class="qbtn" data-action="hide" data-id="${id}" aria-label="Not interested in ${t}" data-tip="Not interested">${ICONS.nope}</button>`}
      ${nightQuick(ctx, movie)}
    </div>`;
  return `<div class="card">${poster(movie, { badge })}${qa}
    ${capHtml ? `<p class="cap" title="${tooltip(capHtml)}">${capHtml}</p>` : ""}</div>`;
}

// The caption as a tooltip: the same words with the tags taken out.
//
// If you do this: run it through esc() here
// Then this happens: it's escaped twice (capHtml already is), and pointing at a caption
// shows "Joel &amp; Ethan Coen" instead of "Joel & Ethan Coen".
// Only a loose " still gets swapped, so the tooltip can never end early.
const tooltip = (capHtml) => capHtml.replace(/<[^>]*>/g, "").replace(/"/g, "&quot;");
