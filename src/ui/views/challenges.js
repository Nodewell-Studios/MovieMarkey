// The Challenges page (#challenges, NOD-442) and the short list on the Friends tab.
//   challengesView    the page: quick starts, the "Make your own" form, invites, then each
//                     challenge with its leaderboard (running, starting soon, finished)
//   challengesStrip   on the Friends tab: invites to answer and how you're doing, in brief
// The thinking is logic/challenges.js; the taps, typing and saving are ui/challenges.js.
import { esc, avatar, poster, markeySays, ICONS } from "../dom.js";
import { GENRES } from "../../data/genres.js";
import { FRANCHISES } from "../../data/franchises.js";
import { allSeries } from "../../logic/franchises.js";
import {
  KINDS, DECADES, MAX_GOAL, MAX_FRIENDS, NAME_MAX, standings, progressOf, phaseOf, daysLeft, daysToStart,
  ruleText, windowText, titleOf, quickStarts, counts, startOf, endOf, dayOf, addDays,
} from "../../logic/challenges.js";

const KIND_ICON = { any: "🎬", genre: "🎭", decade: "📼", series: "🎞️" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => { const s = ["th", "st", "nd", "rd"]; const v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const shortDay = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const SERIES_SORTED = FRANCHISES.slice().sort((a, b) => a.name.localeCompare(b.name));

// Challenges work on the website when signed in, once the database has them.
const on = (ctx) => ctx.state.challengesOn && ctx.state.mode === "shared";
export const chalUi = (ui) => (ui.chal ??= { form: null, confirm: null, showOver: false });

// ---- the page -------------------------------------------------------------------
export function challengesView(ctx) {
  const ch = chalUi(ctx.ui);
  const head = `<section class="ch-head">
    <p class="eyebrow ch-crumbs"><a href="#friends">Friends</a><span aria-hidden="true">›</span><span>Challenges</span></p>
    <div class="ch-hero">
      <div><h1 class="ch-t">Challenges</h1>
        <p class="sub ch-lead">Set a goal, race your friends. Every movie you mark Watched while a challenge runs counts by itself.</p></div>
      ${on(ctx) && !ch.form ? `<button class="btn pri" data-ch="new">${ICONS.plus}<span>Start a challenge</span></button>` : ""}
    </div>
  </section>`;
  if (!on(ctx)) return `${head}${offNote(ctx)}`;
  const { invites, on: running, soon, over } = ctx.challenges;
  const nothing = !invites.length && !running.length && !soon.length && !over.length;
  // Your own challenges come first; quick starts lead only while there are none (or the
  // form is open, which always sits at the top where the button was).
  return `${head}
    ${ch.form ? form(ctx, ch.form) : nothing ? quick(ctx, true) : ""}
    ${invites.length ? `<h2 class="ch-h">Invites <span class="count">${invites.length}</span></h2><div class="ch-list">${invites.map((c) => card(ctx, c)).join("")}</div>` : ""}
    ${running.length ? `<h2 class="ch-h">Running now</h2><div class="ch-list">${running.map((c) => card(ctx, c)).join("")}</div>` : ""}
    ${soon.length ? `<h2 class="ch-h">Starting soon</h2><div class="ch-list">${soon.map((c) => card(ctx, c)).join("")}</div>` : ""}
    ${over.length ? finished(ctx, over) : ""}
    ${!ch.form && !nothing ? quick(ctx, false) : ""}`;
}

function offNote(ctx) {
  const why = ctx.state.mode === "local" ? "Challenges work on the published page when you're signed in. Right now your movies are saved on this device only."
    : ctx.state.mode === "loading" ? "Loading your challenges…"
    : ctx.state.mode === "offline" ? "You're offline. Challenges come back when you're connected."
    : "Challenges aren't switched on here yet. They will be soon.";
  return `<div class="ch-off">${markeySays(why, ctx.state.mode === "loading" ? "happy" : "sleepy", 64)}<a class="btn" href="#friends">Back to Friends</a></div>`;
}

// Quick starts: one tap fills the form. With nothing on the page yet, they're the welcome.
function quick(ctx, nothing) {
  const going = allSeries({ entries: ctx.state.me.entries, byId: ctx.byId }).going;
  return `<section class="ch-quick-wrap" aria-labelledby="ch-quick-h">
    <h2 class="ch-h" id="ch-quick-h">${nothing ? "Pick your first challenge" : "Start another"}</h2>
    ${nothing ? `<p class="sub">Take one on alone, or challenge friends and see who gets there first. Finish one to earn a badge.</p>` : ""}
    <div class="ch-quick">
      ${quickStarts(Date.now(), { going }).map((q) => `<button class="ch-tile" data-ch="quick" data-v="${esc(q.key)}">
        <span class="ch-tile-i" aria-hidden="true">${q.icon}</span><b>${esc(q.label)}</b><span>${esc(q.blurb)}</span></button>`).join("")}
      <button class="ch-tile own" data-ch="new"><span class="ch-tile-i" aria-hidden="true">✏️</span><b>Make your own</b><span>Any genre, decade or series, any dates</span></button>
    </div>
  </section>`;
}

// ---- the form ---------------------------------------------------------------------
function form(ctx, f) {
  const picked = new Set(f.invite);
  const series = f.kind === "series" ? FRANCHISES.find((s) => s.id === f.target) : null;
  const maxGoal = series ? Math.min(MAX_GOAL, series.movies.length) : MAX_GOAL;
  const preview = { ...f, goal: Math.max(1, Math.min(maxGoal, Number(f.goal) || 1)) };
  const target = f.kind === "genre"
    ? `<label class="ch-wide">Genre<select id="ch-target" data-ch-field="target">${GENRES.map((g) => `<option${g === f.target ? " selected" : ""}>${esc(g)}</option>`).join("")}</select></label>`
    : f.kind === "decade"
      ? `<label class="ch-wide">Decade<select id="ch-target" data-ch-field="target">${DECADES.map((d) => `<option${d === f.target ? " selected" : ""}>${d}</option>`).join("")}</select></label>`
      : f.kind === "series"
        ? `<label class="ch-wide">Series<select id="ch-target" data-ch-field="target">${SERIES_SORTED.map((s) => `<option value="${esc(s.id)}"${s.id === f.target ? " selected" : ""}>${esc(s.name)} (${s.movies.length})</option>`).join("")}</select></label>`
        : "";
  const today = dayOf(Date.now());
  const d = new Date();
  const monthEnd = dayOf(new Date(d.getFullYear(), d.getMonth() + 1, 0).getTime());
  const presets = [["Next 7 days", today, addDays(today, 6)], ["Rest of this month", today, monthEnd], ["Next 30 days", today, addDays(today, 29)], ["Next 3 months", today, addDays(today, 89)]];
  const ok = f.start && f.end && f.end >= f.start;
  return `<form class="ch-form" id="ch-form" data-ch-form novalidate aria-labelledby="ch-form-h">
    <div class="ch-form-top"><h2 id="ch-form-h">Start a challenge</h2>
      <button type="button" class="ch-x" data-ch="close" aria-label="Close the form">${ICONS.close}</button></div>
    <fieldset class="ch-set"><legend>What counts</legend>
      <div class="seg" role="group" aria-label="What counts">${Object.entries(KINDS).map(([k, label]) =>
        `<button type="button" id="ch-kind-${k}" data-ch="kind" data-v="${k}" aria-pressed="${f.kind === k}" aria-selected="${f.kind === k}"><span aria-hidden="true">${KIND_ICON[k]}</span> ${label}</button>`).join("")}</div>
    </fieldset>
    <div class="ch-grid">
      ${target}
      <label>How many movies<input id="ch-goal" type="number" inputmode="numeric" min="1" max="${maxGoal}" step="1" data-ch-field="goal" value="${esc(f.goal)}" required></label>
      <label>First day<input id="ch-start" type="date" data-ch-field="start" value="${esc(f.start)}" required></label>
      <label>Last day<input id="ch-end" type="date" data-ch-field="end" value="${esc(f.end)}" min="${esc(f.start || today)}" required></label>
    </div>
    <div class="chips ch-presets" role="group" aria-label="Quick dates">${presets.map(([label, a, b]) =>
      `<button type="button" class="chip${f.start === a && f.end === b ? " on" : ""}" data-ch="dates" data-a="${a}" data-b="${b}" aria-pressed="${f.start === a && f.end === b}">${label}</button>`).join("")}</div>
    <label class="ch-name">Name it (optional)<input id="ch-name" data-ch-field="name" maxlength="${NAME_MAX}" value="${esc(f.name)}" placeholder="${esc(ok ? titleOf({ ...preview, name: "" }) : "Spooky season")}" autocomplete="off"></label>
    <fieldset class="night-pick ch-who"><legend>Challenge friends</legend>
      ${ctx.friends.length ? ctx.friends.slice(0, 60).map((fr) => `<label class="night-friend"><input type="checkbox" data-ch-invite="${esc(fr.id)}"${picked.has(fr.id) ? " checked" : ""}>${avatar(ctx.profileOf(fr.id))}<span>${esc(ctx.nameOf(fr.id))}</span></label>`).join("")
        : `<p class="sub">Just you for now. <a href="#friends">Add a friend</a> to race them.</p>`}
    </fieldset>
    ${ok ? `<p class="ch-preview" aria-live="polite"><span aria-hidden="true">${KIND_ICON[f.kind]}</span> <b>${esc(ruleText(preview))}</b> ${esc(windowText(preview))}${picked.size ? ` · with ${plural(picked.size, "friend")}` : " · just you"}</p>` : ""}
    ${f.error ? `<p class="sub err" role="alert">${esc(f.error)}</p>` : ""}
    <div class="btns"><button class="btn pri" type="submit"${f.saving ? " disabled" : ""}>${f.saving ? "Starting…" : "Start the challenge"}</button>
      <button class="btn" type="button" data-ch="close">Never mind</button></div>
    <p class="meta">Only you and the friends you invite can see this challenge. Up to ${MAX_FRIENDS} friends. Movies count when you mark them Watched between the first and last day.</p>
  </form>`;
}

// ---- one challenge ------------------------------------------------------------------
function clock(c, phase) {
  if (phase === "soon") { const n = daysToStart(c); return n <= 1 ? "Starts tomorrow" : `Starts in ${n} days`; }
  if (phase === "over") return `Ended ${shortDay(endOf(c.end) - 1)}`;
  const n = daysLeft(c);
  return n <= 1 ? "Last day!" : `${n} days left`;
}

function card(ctx, c) {
  const ch = chalUi(ctx.ui);
  const me = ctx.state.meId;
  const s = standings(c, { meId: me, entriesOf: ctx.challenges.entriesOf, byId: ctx.byId });
  const phase = phaseOf(c);
  const invited = s.me?.status === "invited";
  const hosting = c.host === me;
  const id = esc(c.id);
  const title = titleOf(c);
  const confirm = ch.confirm === c.id;
  const kindLine = `${KIND_ICON[c.kind]} ${c.kind === "any" ? "Any movie" : c.kind === "series" ? "Series" : esc(c.target)}`;
  const actions = invited
    ? `<button class="btn sm pri" data-ch="join" data-id="${id}">Join the challenge</button><button class="btn sm" data-ch="leave" data-id="${id}">Not now</button>`
    : hosting ? `<button class="btn sm" data-ch="ask" data-id="${id}">Delete challenge</button>`
    : `<button class="btn sm" data-ch="ask" data-id="${id}">Leave</button>`;
  const ask = hosting ? "Delete it for everyone? The leaderboard goes too." : "Leave this challenge? You'll drop off the leaderboard.";
  return `<article class="ch-card ${phase}${invited ? " invite" : ""}${s.me?.done ? " won-it" : ""}" aria-labelledby="ch-t-${id}">
    <div class="ch-top"><span class="ch-kind">${kindLine}</span><span class="ch-clock${phase === "on" && daysLeft(c) <= 3 ? " hot" : ""}">${clock(c, phase)}</span></div>
    <h3 class="ch-name" id="ch-t-${id}">${esc(title)}</h3>
    <p class="ch-rule">${esc(ruleText(c))} ${esc(windowText(c))}${!hosting ? ` · <span class="meta">from ${esc(ctx.nameOf(c.host))}</span>` : ""}</p>
    ${invited ? `<p class="ch-ask">${avatar(ctx.profileOf(c.host))}<span><b>${esc(ctx.nameOf(c.host))}</b> challenged you. Join to get on the leaderboard.</span></p>` : mine(ctx, c, s, phase)}
    ${board(ctx, c, s, phase)}
    ${!invited && phase !== "over" && !s.me?.done ? picks(ctx, c) : ""}
    ${confirm ? `<div class="btns ch-confirm" role="group" aria-label="${esc(ask)}"><span class="sub">${esc(ask)}</span>
        <button class="btn sm danger-btn" data-ch="${hosting ? "delete" : "leave"}" data-id="${id}">${hosting ? "Yes, delete it" : "Yes, leave"}</button>
        <button class="btn sm" data-ch="keep">Keep it</button></div>`
      : `<div class="btns">${actions}</div>`}
  </article>`;
}

// Your own progress: the big number and bar, and how it's going.
function mine(ctx, c, s, phase) {
  if (!s.me) return "";
  const n = Math.min(s.me.count, c.goal);
  const pct = Math.round((n / c.goal) * 100);
  let line;
  if (s.me.done) {
    const when = Number.isFinite(s.me.finishedAt) ? ` on ${shortDay(s.me.finishedAt)}` : "";
    line = s.winner === ctx.state.meId ? `🏆 <b>You won!</b> First to finish${when}.` : `🎉 <b>Done!</b> You finished${when}.`;
  } else if (phase === "soon") {
    line = `It starts ${esc(shortDay(startOf(c.start)))}. Movies count from then.`;
  } else if (phase === "over") {
    line = `Ended on ${plural(s.me.count, "movie")}. ${s.joined.length > 1 ? `You came ${ordinal(s.me.rank)} of ${s.joined.length}.` : ""}`;
  } else {
    const left = c.goal - s.me.count;
    const days = daysLeft(c);
    // The pace that gets you there: "one every 3 days", or "2 a day" when it's tight.
    const every = Math.floor(days / left);
    const pace = left <= days ? `About one ${every >= 2 ? `every ${every} days` : "a day"} gets you there.` : `That's ${Math.ceil(left / Math.max(1, days))} a day. Marathon time!`;
    line = `<b>${plural(left, "movie")} to go.</b> ${pace}${s.joined.length > 1 && s.joined[0].count > 0 ? ` ${place(s)}` : ""}`;
  }
  return `<div class="ch-me">
    <div class="ch-num"><b>${n}</b><span>/ ${c.goal}</span></div>
    <div class="ch-meter"><div class="ch-bar" role="progressbar" aria-label="Your progress" aria-valuemin="0" aria-valuemax="${c.goal}" aria-valuenow="${n}" aria-valuetext="${n} of ${c.goal} movies"><i style="width:${pct}%"></i></div>
    <p class="ch-say">${line}</p></div>
  </div>`;
}

// "You're 2nd of 4.", or "You're tied for 1st." when someone has the same count.
function place(s) {
  const tied = s.joined.some((r) => !r.me && r.rank === s.me.rank);
  return tied ? `You're tied for ${ordinal(s.me.rank)}.` : `You're ${ordinal(s.me.rank)} of ${s.joined.length}.`;
}

// The leaderboard. Alone in a challenge there's no board, just your own progress.
function board(ctx, c, s, phase) {
  if (s.joined.length + s.invited.length < 2) return "";
  const rows = s.joined.map((r) => {
    const n = Math.min(r.count, c.goal);
    const crown = r.done && r.person === s.winner;
    return `<li class="ch-row${r.me ? " me" : ""}${r.done ? " done" : ""}">
      <span class="ch-rank" aria-label="${crown ? "Winner" : `${ordinal(r.rank)} place`}">${crown ? "🏆" : r.rank}</span>
      ${avatar(r.me ? { ...ctx.profileOf(r.person), name: "You" } : ctx.profileOf(r.person))}
      <span class="ch-who"><b>${r.me ? "You" : esc(ctx.nameOf(r.person))}</b>${r.host ? ` <span class="meta">host</span>` : ""}${r.done && !crown ? ` <span class="meta">finished</span>` : ""}</span>
      <span class="ch-mini" aria-hidden="true"><i style="width:${Math.round((n / c.goal) * 100)}%"></i></span>
      <span class="ch-count">${r.count}<span class="meta">/${c.goal}</span></span>
    </li>`;
  }).join("");
  const waiting = s.invited.filter((r) => !r.me);
  return `<ol class="ch-board" aria-label="Leaderboard">${rows}</ol>
    ${waiting.length && phase !== "over" ? `<p class="meta ch-wait">Waiting on ${esc(waiting.map((r) => ctx.nameOf(r.person)).join(", "))} to join.</p>` : ""}`;
}

// Movies from your Marked list that would count. One tap opens the movie.
function picks(ctx, c) {
  const done = new Set(progressOf(c, ctx.state.me.entries, ctx.byId).ids);
  const list = Object.entries(ctx.state.me.entries)
    .filter(([id, e]) => e?.s === "want" && !done.has(id) && counts(c, id, ctx.byId.get(id)) && ctx.byId.has(id))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .slice(0, 8)
    .map(([id]) => ctx.byId.get(id));
  if (!list.length) return "";
  return `<div class="ch-picks"><p class="meta">From your Marked list, these count:</p>
    <div class="row ch-row-posters" id="ch-picks-${esc(c.id)}">${list.map((m) => poster(m, { size: "sm" })).join("")}</div></div>`;
}

function finished(ctx, over) {
  const ch = chalUi(ctx.ui);
  const shown = ch.showOver ? over : over.slice(0, 2);
  return `<h2 class="ch-h">Finished</h2><div class="ch-list over">${shown.map((c) => card(ctx, c)).join("")}</div>
    ${over.length > 2 ? `<button class="btn sm ch-more" data-ch="more" aria-expanded="${ch.showOver}">${ch.showOver ? "Show fewer" : `Show all ${over.length} finished`}</button>` : ""}`;
}

// ---- on the Friends tab ---------------------------------------------------------------
export function challengesStrip(ctx) {
  if (!on(ctx)) return "";
  const { invites, on: running } = ctx.challenges;
  if (!invites.length && !running.length) {
    return `<h3 class="h3" id="challenges">Challenges</h3>
      <p class="sub">Race friends to a goal.</p><a class="btn sm" href="#challenges">${ICONS.plus}<span>Start a challenge</span></a>`;
  }
  const mini = (c) => {
    const s = standings(c, { meId: ctx.state.meId, entriesOf: ctx.challenges.entriesOf, byId: ctx.byId });
    const invited = s.me?.status === "invited";
    const n = Math.min(s.me?.count || 0, c.goal);
    return `<li class="ch-mini-card${invited ? " invite" : ""}">
      <a href="#challenges" class="ch-mini-link"><b>${esc(titleOf(c))}</b>
        <span class="meta">${invited ? `${esc(ctx.nameOf(c.host))} challenged you` : `${n}/${c.goal}${s.joined.length > 1 ? ` · ${s.me.done && s.winner === ctx.state.meId ? "🏆 won" : `${ordinal(s.me.rank)} of ${s.joined.length}`}` : ""} · ${clock(c, "on")}`}</span></a>
      ${invited ? `<div class="btns"><button class="btn sm pri" data-ch="join" data-id="${esc(c.id)}">Join</button><button class="btn sm" data-ch="leave" data-id="${esc(c.id)}">Not now</button></div>`
        : `<span class="ch-mini" aria-hidden="true"><i style="width:${Math.round((n / c.goal) * 100)}%"></i></span>`}
    </li>`;
  };
  const list = [...invites, ...running].slice(0, 4);
  return `<div class="sec-h ch-strip-h"><h3 class="h3" id="challenges">Challenges</h3><a class="btn sm" href="#challenges">See all</a></div>
    <ul class="ch-strip">${list.map(mini).join("")}</ul>`;
}
