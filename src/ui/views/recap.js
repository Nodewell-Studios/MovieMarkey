// "Your year at the movies": the recap card at the top of the Stats page (it sat on Taste until NOD-476). One card, made to
// be screenshotted: movies watched, top genre, highest rated, biggest disagreement.
// The numbers come from logic/recap.js (math only, nothing saved). Only you see it:
// it is drawn in meView (views/profile.js), never on a friend's page.
//
// Every class here starts with "recap" so it can't collide with another style.
import { esc, poster, starText, genreColour, markey } from "../dom.js";
import { yearRecap, recapYear, recapSeason } from "../../logic/recap.js";

// 1.5 -> "1½", 0.5 -> "½", 2 -> "2"
const halves = (n) => `${Math.floor(n) || ""}${n % 1 ? "½" : ""}`;
const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function countCard(r) {
  const facts = [
    r.hours ? plural(r.hours, "hour") : "",
    r.avg != null ? `${r.avg.toFixed(1)}★ average` : "",
  ].filter(Boolean);
  return `<div class="recap-card recap-count">
    <b class="recap-big">${r.count.toLocaleString("en-US")}</b>
    <div class="recap-col"><span class="recap-k">Movies watched</span>
      ${facts.length ? `<span class="recap-s">${facts.join(" · ")}</span>` : ""}
      ${r.busiest ? `<span class="recap-s recap-month">Biggest month: <b>${MONTHS[r.busiest.month]}</b> (${r.busiest.count})</span>` : ""}</div>
  </div>`;
}

function genreCard(r) {
  const g = r.topGenre;
  if (!g) return `<div class="recap-card"><span class="recap-k">Top genre</span><span class="recap-s">Shows up once your movies have genres.</span></div>`;
  return `<div class="recap-card recap-genre" style="--gc:${genreColour(g.name)}">
    <span class="recap-k">Top genre</span>
    <b class="recap-word" style="--n:${Math.max(6, g.name.length)}">${esc(g.name)}</b>
    <span class="recap-s">${g.count} of your ${r.count} movies</span>
  </div>`;
}

function bestCard(ctx, r) {
  const m = r.highest && ctx.byId.get(r.highest.id);
  if (!m) return `<div class="recap-card"><span class="recap-k">Highest rated</span><span class="recap-s">Rate a movie you watched this year to crown a favourite.</span></div>`;
  const more = r.highest.tied - 1;
  return `<div class="recap-card recap-best">
    <div class="recap-poster">${poster(m, { size: "md" })}</div>
    <div class="recap-col"><span class="recap-k">Highest rated</span>
      <b class="recap-title">${esc(m.title)}</b>
      <span class="recap-stars">${esc(starText(r.highest.rating))}</span>
      ${more > 0 ? `<span class="recap-s">and ${plural(more, "more movie")} you rated this high</span>` : ""}</div>
  </div>`;
}

function vsCard(ctx, r) {
  const d = r.disagreement;
  const m = d && ctx.byId.get(d.id);
  if (!m) {
    const why = !ctx.friends.length ? "Add a friend and rate the same movies to find out where you clash."
      : !r.compared ? "None of your friends have rated a movie from your year yet."
        : "No clashes. You and your friends never landed a full star apart.";
    return `<div class="recap-card recap-vs"><span class="recap-k">Biggest disagreement</span><span class="recap-s">${why}</span></div>`;
  }
  return `<div class="recap-card recap-vs">
    <div class="recap-poster">${poster(m, { size: "md" })}</div>
    <div class="recap-col"><span class="recap-k">Biggest disagreement</span>
      <b class="recap-title">${esc(m.title)}</b>
      <dl class="recap-duel">
        <dt>You</dt><dd>${esc(starText(d.mine))}</dd>
        <dt>${esc(ctx.nameOf(d.friendId))}</dt><dd>${esc(starText(d.theirs))}</dd>
      </dl>
      <span class="recap-gap">${halves(d.gap)} star${d.gap === 1 ? "" : "s"} apart</span></div>
  </div>`;
}

export function recapBlock(ctx, now = Date.now()) {
  const year = recapYear(now);
  const r = yearRecap({ entries: ctx.state.me.entries, moviesById: ctx.byId, friends: ctx.friends, year });
  const head = `<header class="recap-h">
      <p class="recap-eyebrow">${recapSeason(now) ? "The year in review" : "Your year so far"}</p>
      <h3 class="recap-t">Your <b>${year}</b> at the movies</h3>
    </header>`;

  // Not enough movies yet: Markey says how many to go.
  if (!r.ready) {
    return `<div class="recap recap-wait" id="recap">
      ${head}
      <div class="recap-nudge">${markey("think", 52)}
        <div class="recap-col"><p class="recap-say">${r.count
          ? `You've watched ${plural(r.count, "movie")} this year. <b>${r.needed} more</b> and your recap lights up.`
          : `Mark <b>${r.min} movies</b> as Watched this year and your recap lights up.`}</p>
          <span class="recap-meter" role="img" aria-label="${r.count} of ${r.min} movies"><span style="width:${Math.round((r.count / r.min) * 100)}%"></span></span></div>
      </div>
    </div>`;
  }

  return `<div class="recap" id="recap">
    ${head}
    <div class="recap-grid">
      ${countCard(r)}
      ${genreCard(r)}
      ${bestCard(ctx, r)}
      ${vsCard(ctx, r)}
    </div>
    <p class="recap-f">${markey("happy", 20)}<b>MovieMarkey</b><span>All from your ratings. No AI.</span></p>
  </div>
  <p class="meta recap-tip">Only you see this card. Screenshot it to show your friends.</p>`;
}
