// "Guess the movie" (#game): the daily game's screen. The rules and the date math are in
// logic/daily-game.js; taps and typing are in ui/game-events.js; your guesses and streak
// are kept in this browser by ui/game-save.js. This file only draws.
//
//   the screen      a mystery poster that sharpens with every clue (the real poster, blurred,
//                   on the website; a "?" card where there are no real posters)
//   clues           six, opened one at a time
//   the guess box   type a title, pick it from the list, press Guess (or Skip for the next clue)
//   your guesses    each one says what it shares with the answer
//   the end         the movie, your numbers, a share button and a countdown to the next one
//
// Every class here starts with "gm" so it can't collide with another style.
import { esc, poster, posterUrl, markey, ICONS, oopsPage } from "../dom.js";
import { CATALOG } from "../../data/movies.js";
import { catalogFame } from "../../data/catalog-index.js";
import { searchMovies } from "../../logic/catalog.js";
import {
  MAX_GUESSES, SKIP, VERDICTS, gamePool, dayNumber, dayLabel, dailyMovie, cluesFor, cluesOpen, compare,
  gameState, gameStats, msToNext, clock,
} from "../../logic/daily-game.js";
import { getGame } from "../game-save.js";

export const SUGGESTIONS = 7;

let pool = null, poolFor = -1;
// Remade if the movie list changed (on the website it arrives after the page, data/movies-v2.js).
const thePool = () => { if (poolFor !== CATALOG.length) { poolFor = CATALOG.length; pool = gamePool(CATALOG); } return pool; };

// Today's game for this person: the day, the answer and where they stand.
export function todayGame(ctx, now = Date.now()) {
  const day = dayNumber(now);
  const state = gameState(getGame(), day);
  // A game already started keeps the movie it started with.
  const kept = state.answerId && thePool().find((m) => m.id === state.answerId);
  const answer = kept || dailyMovie(thePool(), day, (m) => !ctx.isExcluded(m)) || dailyMovie(thePool(), day);
  return { day, answer, ...state };
}

// The guess box wants TITLES, best known first. Search ranks newer movies first on a tie,
// which is right for browsing but wrong here: "godf" should offer The Godfather before
// Tokyo Godfathers.

const plain = (s) => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function rankTitles(found, text) {
  const q = plain(text);
  const score = (m) => {
    const t = plain(m.title);
    if (t === q || t === `the ${q}`) return 0;
    if (t.startsWith(q) || t.startsWith(`the ${q}`) || t.startsWith(`a ${q}`)) return 1;
    if (` ${t}`.includes(` ${q}`)) return 2; // starts a word inside the title
    return t.includes(q) ? 3 : 4;            // 4: matched a director, an actor or a genre instead
  };
  return found.map((m) => ({ m, s: score(m), f: catalogFame().get(m.id) ?? 1e9 })).sort((a, b) => a.s - b.s || a.f - b.f).map((x) => x.m);
}

export const yesterdayMovie = (ctx, day) => dailyMovie(thePool(), day - 1, (m) => !ctx.isExcluded(m));

const FLAME = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12.5 2c.6 3.2-1 5-2.6 6.7C8.3 10.5 6.5 12.4 6.5 15.5a5.5 5.5 0 0 0 11 0c0-2.1-.9-3.7-1.8-5-.3 1.2-.9 2-1.9 2.5.6-3.6-.2-7.6-1.3-11z"/></svg>`;

// What each square under the poster (and in the share text) means.
function squareKind(id, answer, byId) {
  if (id === SKIP) return "skip";
  if (id === answer.id) return "right";
  return compare(byId.get(id), answer)?.close ? "close" : "miss";
}
const SQUARE_WORDS = { right: "right", close: "close", miss: "miss", skip: "skipped" };

function squares(game, byId) {
  const cells = [];
  for (let i = 0; i < MAX_GUESSES; i++) {
    const id = game.guesses[i];
    const kind = id === undefined ? "" : squareKind(id, game.answer, byId);
    cells.push(`<i class="gm-sq${kind ? ` gm-${kind}` : ""}"></i>`);
  }
  const said = game.guesses.map((id, i) => `${i + 1}: ${SQUARE_WORDS[squareKind(id, game.answer, byId)]}`).join(", ");
  return `<div class="gm-sqs" role="img" aria-label="${game.guesses.length} of ${MAX_GUESSES} guesses used${said ? ` (${said})` : ""}">${cells.join("")}</div>`;
}

// The mystery poster. While you play it can't be tapped and carries no title.
function screen(ctx, game, open) {
  if (game.over) {
    return `<div class="gm-screen gm-revealed${ctx.ui.game?.fresh ? " gm-flip" : ""}">${poster(game.answer, { size: "feat", badge: ctx.badge(game.answer.id) })}</div>`;
  }
  const src = posterUrl(game.answer.id, "w342");
  return `<div class="gm-screen" style="--step:${open}" aria-hidden="true">
    <div class="gm-mystery${src ? " gm-has" : ""}">
      ${src ? `<img class="gm-blur" src="${src}" alt="" draggable="false">` : ""}
      <b class="gm-q">?</b>
      <span class="gm-reel">Clue ${open} of ${MAX_GUESSES}</span>
    </div>
  </div>`;
}

function clueList(game, open, fresh) {
  const clues = cluesFor(game.answer);
  return `<ol class="gm-clues" aria-label="Clues">${clues.map((c, i) => {
    if (i < open) {
      return `<li class="gm-clue gm-open${fresh && i === open - 1 && !game.over ? " gm-new" : ""}">
        <span class="gm-n" aria-hidden="true">${i + 1}</span>
        <div class="gm-ct"><span class="gm-k">${esc(c.label)}</span><b class="gm-v">${esc(c.value)}</b>${c.mask ? `<span class="gm-mask" aria-label="The title, with letters hidden">${esc(c.mask)}</span>` : ""}</div>
      </li>`;
    }
    return `<li class="gm-clue gm-locked">
      <span class="gm-n" aria-hidden="true">${ICONS.lock}</span>
      <div class="gm-ct"><span class="gm-k">Clue ${i + 1}</span><span class="gm-v">${i === open ? "Opens if your next guess misses" : "Locked"}</span></div>
    </li>`;
  }).join("")}</ol>`;
}

// The list under the guess box. Also drawn straight into the page by game-events.js while
// you type, so the rest of the screen (and the blurred poster) isn't redrawn on every key.
export function suggestionsHtml(ctx, game, q, at = 0) {
  const text = String(q || "").trim();
  if (!text) return "";
  const guessed = new Set(game.guesses);
  const found = rankTitles(searchMovies(ctx.movies, text, 60), text).filter((m) => !guessed.has(m.id)).slice(0, SUGGESTIONS);
  if (!found.length) return `<li class="gm-none" role="option" aria-disabled="true" aria-selected="false">No movie by that name. Check the spelling, or try fewer words.</li>`;
  return found.map((m, i) => `<li role="option" id="gm-opt-${i}" class="gm-opt${i === at ? " gm-on" : ""}" aria-selected="${i === at}" data-game-pick="${esc(m.id)}">
    <b>${esc(m.title)}</b><span>${esc(m.year || "")}</span></li>`).join("");
}

function guessBox(ctx, game) {
  const g = ctx.ui.game || {};
  const picked = g.pick && ctx.byId.get(g.pick);
  const list = picked ? "" : suggestionsHtml(ctx, game, g.q, g.at || 0);
  return `<div class="gm-box">
    <label class="gm-label" for="game-q">Guess ${game.guesses.length + 1} of ${MAX_GUESSES}</label>
    <div class="gm-row">
      <div class="gm-combo">
        <input id="game-q" class="gm-in${picked ? " gm-picked" : ""}" type="text" inputmode="search" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false"
          role="combobox" aria-autocomplete="list" aria-controls="game-sug" aria-expanded="${Boolean(list)}"${list && !list.includes("gm-none") ? ` aria-activedescendant="gm-opt-${g.at || 0}"` : ""}
          placeholder="Type a movie title" value="${esc(picked ? picked.title : g.q || "")}" maxlength="120">
        <ul id="game-sug" class="gm-sug" role="listbox" aria-label="Movies that match"${list ? "" : " hidden"}>${list}</ul>
      </div>
      <button class="btn pri gm-go" id="game-go" data-game="go"${picked ? "" : " disabled"}>Guess</button>
    </div>
    <div class="gm-under">
      <span class="meta" id="game-hint">${picked ? `<b>${esc(picked.title)}</b>${picked.year ? ` (${esc(picked.year)})` : ""}. Press Guess to lock it in.` : "Pick a movie from the list, then press Guess."}</span>
      <button class="link gm-skipbtn" data-game="skip">${game.left > 1 ? "Skip: use a guess to open the next clue" : "Give up and show the movie"}</button>
    </div>
  </div>`;
}

// What one guess shares with the answer, as small tags.
function guessRow(ctx, game, id, i, fresh) {
  const last = fresh && i === game.guesses.length - 1 ? " gm-new" : "";
  if (id === SKIP) return `<li class="gm-g gm-skip${last}"><span class="gm-gn" aria-hidden="true">${i + 1}</span><div class="gm-gt"><b class="gm-gtitle">Skipped</b></div></li>`;
  const m = ctx.byId.get(id);
  if (!m) return `<li class="gm-g gm-miss${last}"><span class="gm-gn" aria-hidden="true">${i + 1}</span><div class="gm-gt"><b class="gm-gtitle">A movie that isn't here any more</b></div></li>`;
  const c = compare(m, game.answer);
  if (c.right) {
    return `<li class="gm-g gm-right${last}"><span class="gm-gn" aria-hidden="true">${ICONS.check}</span><div class="gm-gt"><b class="gm-gtitle">${esc(m.title)}</b><span class="gm-gy">${esc(m.year || "")}</span><div class="gm-tags"><span class="gm-tag gm-hit">That's the one</span></div></div></li>`;
  }
  const tags = [];
  if (c.year === "same") tags.push(`<span class="gm-tag gm-hit">Same year</span>`);
  else if (c.year) tags.push(`<span class="gm-tag${c.near ? " gm-near" : ""}">${c.year === "later" ? "↑ After" : "↓ Before"} ${esc(m.year)}${c.near ? `<i>&nbsp;· within 5 years</i>` : ""}</span>`);
  if (c.director) tags.push(`<span class="gm-tag gm-hit">Same director</span>`);
  for (const name of c.cast) tags.push(`<span class="gm-tag gm-hit">Also has ${esc(name)}</span>`);
  for (const genre of c.genres) tags.push(`<span class="gm-tag gm-near">${esc(genre)}</span>`);
  if (!c.genres.length) tags.push(`<span class="gm-tag">No genre in common</span>`);
  return `<li class="gm-g ${c.close ? "gm-close" : "gm-miss"}${last}"><span class="gm-gn" aria-hidden="true">${i + 1}</span>
    <div class="gm-gt"><b class="gm-gtitle">${esc(m.title)}</b><span class="gm-gy">${esc(m.year || "")}</span><div class="gm-tags">${tags.join("")}</div></div></li>`;
}

function guessList(ctx, game, fresh) {
  if (!game.guesses.length) return "";
  // Newest first, so the guess you just made is right under the box.
  const rows = game.guesses.map((id, i) => guessRow(ctx, game, id, i, fresh)).reverse();
  return `<section class="gm-past" aria-label="Your guesses">
    <h3 class="gm-h3">Your guesses</h3>
    <ol class="gm-gs" reversed>${rows.join("")}</ol>
    <p class="meta gm-key"><span class="gm-tag gm-hit">Gold</span> matches the answer <span class="gm-tag gm-near">Outlined</span> a shared genre, or a close year</p>
  </section>`;
}

function statsBlock(game, now) {
  const s = gameStats(getGame(), game.day);
  const mine = game.won ? game.guesses.length : 0;
  return `<section class="gm-stats" aria-label="Your numbers">
    <dl class="gm-nums">
      <div><dt>Played</dt><dd>${s.played}</dd></div>
      <div><dt>Won</dt><dd>${s.winRate}<small>%</small></dd></div>
      <div><dt>Streak</dt><dd>${s.streak}</dd></div>
      <div><dt>Best streak</dt><dd>${s.best}</dd></div>
    </dl>
    <h3 class="gm-h3">Guesses it took you</h3>
    <ol class="gm-dist">${s.dist.map((n, i) => `<li class="${i + 1 === mine ? "gm-today" : ""}"><span class="gm-dn">${i + 1}</span><span class="gm-bar" style="--w:${Math.round((n / s.most) * 100)}%"><b>${n}</b></span></li>`).join("")}</ol>
    <p class="gm-next">Next movie in <b id="game-next" data-day="${game.day}">${clock(msToNext(now))}</b></p>
  </section>`;
}

function ending(ctx, game, now) {
  const g = ctx.ui.game || {};
  const m = game.answer;
  const line = game.won ? VERDICTS[game.guesses.length - 1] : "Not this time. The movie was:";
  const mine = ctx.state.me.entries[m.id]?.s;
  return `<section class="gm-end ${game.won ? "gm-won" : "gm-lost"}" aria-live="polite">
    <div class="gm-verdict">${markey(game.won ? "wow" : "sleepy", 54)}
      <div><p class="gm-line">${esc(line)}</p>
        <h3 class="gm-answer">${esc(m.title)}</h3>
        <p class="gm-about">${[m.year, m.director].filter(Boolean).map(esc).join(" · ")}</p></div>
    </div>
    <div class="btns gm-btns">
      <button class="btn pri" data-game="share">${ICONS.send}<span>Share my result</span></button>
      <button class="btn" data-open="${esc(m.id)}">${mine === "watched" ? "Open the movie" : mine === "want" ? "It's on your Marked list" : "Open the movie to Mark it"}</button>
    </div>
    ${g.shareText ? `<label class="h3" for="game-share">Couldn't copy by itself. Select it all and copy:</label>
      <textarea id="game-share" class="gm-share" rows="4" readonly>${esc(g.shareText)}</textarea>` : `<p class="meta">Sharing sends coloured squares only. It never names the movie.</p>`}
  </section>
  ${statsBlock(game, now)}`;
}

export function gameView(ctx, now = Date.now()) {
  const game = todayGame(ctx, now);
  if (!game.answer) {
    return oopsPage({ title: "No game today", text: "Every movie in the game is on your exclude list. Loosen it in Settings and today's movie appears.", actions: `<button class="btn pri" data-action="settings-open">Open Settings</button><a class="btn" href="#home">Go to Home</a>` });
  }
  const g = ctx.ui.game || {};
  const fresh = Boolean(g.fresh);
  const open = game.over ? MAX_GUESSES : cluesOpen(game.guesses.length);
  const streak = gameStats(getGame(), game.day).streak;
  const yesterday = yesterdayMovie(ctx, game.day);
  return `<section class="gm${game.over ? " gm-over" : ""}" data-game-day="${game.day}">
    <header class="gm-top">
      <div>
        <p class="gm-eyebrow">Daily game <span>No. ${game.day}</span> <span>${esc(dayLabel(game.day))}</span></p>
        <h2 class="gm-title">Guess the movie</h2>
        <p class="sub gm-sub">One mystery movie a day, the same for everyone. Six guesses. Every miss opens a new clue.</p>
      </div>
      <p class="gm-streak${streak ? " gm-lit" : ""}" title="Win on back-to-back days to build a streak">${FLAME}<b>${streak}</b><span>day${streak === 1 ? "" : "s"} in a row</span></p>
    </header>
    <div class="gm-stage">
      <aside class="gm-side">
        ${screen(ctx, game, open)}
        ${squares(game, ctx.byId)}
      </aside>
      <div class="gm-main">
        ${game.over ? ending(ctx, game, now) : ""}
        ${game.over ? "" : guessBox(ctx, game)}
        ${clueList(game, open, fresh)}
        ${guessList(ctx, game, fresh)}
      </div>
    </div>
    <footer class="gm-foot">
      <p class="meta">Your guesses and streak stay in this browser. Nothing about the game is saved to your account.</p>
      ${yesterday && game.day > 1 ? `<p class="meta">Yesterday's movie: <button class="link" data-open="${esc(yesterday.id)}">${esc(yesterday.title)}</button></p>` : ""}
    </footer>
  </section>`;
}

// The card on Home that leads to the game. One line of state: not started, halfway, done.
export function gameCard(ctx, now = Date.now()) {
  const game = todayGame(ctx, now);
  if (!game.answer || game.over) return ""; // done for today: the card goes, the game stays at #game
  const streak = gameStats(getGame(), game.day).streak;
  const text = game.won ? `Solved in ${game.guesses.length} of ${MAX_GUESSES}. A new movie arrives at midnight.`
    : game.lost ? "Today's movie got away. A new one arrives at midnight."
      : game.started ? `${game.guesses.length} guess${game.guesses.length === 1 ? "" : "es"} in, ${game.left} left. The next clue is waiting.`
        : "One mystery movie a day. Six guesses, and a new clue after every miss.";
  return `<section class="sec gm-card-sec" aria-label="Guess the movie, the daily game">
    <a class="gm-card${game.over ? " gm-done" : ""}" href="#game">
      <span class="gm-card-q" aria-hidden="true">${game.won ? ICONS.check : "?"}</span>
      <span class="gm-card-t"><span class="gm-card-k">Daily game · No. ${game.day}</span><b>Guess the movie</b><span class="gm-card-s">${text}</span></span>
      ${streak ? `<span class="gm-card-streak">${FLAME}<b>${streak}</b></span>` : ""}
      <span class="btn ${game.over ? "" : "pri"} gm-card-go">${game.over ? "See my result" : game.started ? "Keep going" : "Play"}</span>
    </a>
  </section>`;
}
