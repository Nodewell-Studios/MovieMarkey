// The group picker's screens. It only draws: the math is logic/group-pick.js, and the taps,
// keys, opening and closing are ui/group-pick-events.js.
//   groupPromo      the card on the Friends tab that opens it
//   groupWithButton "Pick a movie with <name>" on a friend's page
//   groupPickView   the full-screen picker: "Who's watching?", then the picks
//
// st (kept in ui/group-pick-events.js, never saved):
//   { stage: "who" | "picks", who: [friend ids], time, genre, source, skip, fx }
// data (worked out there too): { result, shared, common } from logic/group-pick.js
import { esc, avatar, poster, markey, markeySays, genreColour, ICONS } from "../dom.js";
import { fit, runtimeText } from "../shelves.js";
import { TIMES } from "../../logic/tonight.js";
import { MAX_FRIENDS } from "../../logic/group-pick.js";

const GRID = 12; // picks shown under the big one

// Three overlapping seats: the picker's own little mark.
const SEATS = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="7.5" r="3"/><path d="M6.5 20c.6-3.4 2.7-5.2 5.5-5.2s4.9 1.8 5.5 5.2"/><circle cx="4.8" cy="10" r="2.1"/><path d="M1.5 18.5c.3-2 1.3-3.3 2.9-3.8"/><circle cx="19.2" cy="10" r="2.1"/><path d="M22.5 18.5c-.3-2-1.3-3.3-2.9-3.8"/></svg>`;

// Your own face. The page never looks up your own name (it calls you "You"), so the picker
// asks for your photo once when it opens (ui/group-pick-events.js) and hands it in as ctx.gpMe.
const prof = (ctx, id) => (id === ctx.state.meId ? { name: "You", avatarUrl: ctx.gpMe?.avatarUrl || "" } : ctx.profileOf(id));

// ---- words ------------------------------------------------------------------------
// "You", "You and Maya", "You, Maya and Sam". You always come first.
export function namesOf(ctx, ids, { you = "You" } = {}) {
  const me = ctx.state.meId;
  const list = [...ids].sort((a, b) => (b === me) - (a === me)).map((id) => (id === me ? you : ctx.nameOf(id)));
  if (list.length <= 1) return list[0] || "";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}
// "likes" for one friend, "like" for you or for several people.
const s = (ctx, ids) => (ids.length === 1 && ids[0] !== ctx.state.meId ? "s" : "");

// One reason from logic/group-pick.js, in plain words.
export function groupReason(ctx, r, groupSize) {
  const title = (id) => ctx.byId.get(id)?.title || "a movie";
  switch (r.type) {
    case "marked": return r.all ? (groupSize === 2 ? "You both Marked it" : "On everyone's Marked list") : `${namesOf(ctx, r.who)} Marked it`;
    case "genre": return `You ${groupSize === 2 ? "both" : "all"} like ${r.genre}`;
    case "director": return `${namesOf(ctx, r.who)} loved ${title(r.movieId)}, from the same director`;
    case "similar": return `A lot like ${title(r.movieId)}, which ${namesOf(ctx, r.who, { you: "you" })} loved`;
    case "actor": return `${namesOf(ctx, r.who)} like${s(ctx, r.who)} ${r.actor}`;
    default: return "";
  }
}

// ---- the ways in --------------------------------------------------------------------
// On the Friends tab, once you have a friend.
export function groupPromo(ctx) {
  if (!ctx.friends.length || ctx.state.mode === "local") return "";
  const faces = ctx.friends.slice(0, 4).map((f) => avatar(ctx.profileOf(f.id))).join("");
  return `<div class="gp-promo">
    <span class="gp-promo-faces" aria-hidden="true">${faces}</span>
    <div class="gp-promo-b"><strong>Watching with friends?</strong>
      <span class="meta">Pick who's on the couch. Markey finds movies none of you have seen that fit everyone's taste.</span></div>
    <button class="btn pri" id="gp-open" data-gp="open">${SEATS}<span>Pick for the group</span></button>
  </div>`;
}

// On one friend's page: straight to picks for the two of you.
export function groupWithButton(ctx, id) {
  if (!ctx.friends.some((f) => f.id === id)) return "";
  return `<button class="btn sm gp-with" id="gp-with" data-gp="open" data-gp-with="${esc(id)}">${SEATS}<span>Pick a movie with ${esc(ctx.nameOf(id))}</span></button>`;
}

// ---- the picker ---------------------------------------------------------------------
const top = (where) => `<header class="gp-top">
    <span class="gp-logo">${SEATS}<b id="gp-title">Group pick</b></span>
    ${where ? `<span class="gp-where">${where}</span>` : ""}
    <button class="gp-x" data-gp="close" aria-label="Close the group picker" data-tip="Close (Esc)">${ICONS.close}</button>
  </header>`;

export function groupPickView(ctx, st, data) {
  if (!ctx.friends.length) return top("") + noFriends();
  return st.stage === "who" ? top("") + whoView(ctx, st) : top(esc(namesOf(ctx, [ctx.state.meId, ...st.who]))) + picksView(ctx, st, data);
}

function noFriends() {
  return `<div class="gp-empty">${markeySays("The group picker needs at least one friend. Add someone on the Friends tab, then come back.", "sleepy", 72)}
    <div class="btns"><button class="btn pri" data-gp="close">Back to Friends</button></div></div>`;
}

// "Who's watching?": big faces to tap, like choosing who's on the couch.
function whoView(ctx, st) {
  const picked = new Set(st.who);
  const full = picked.size >= MAX_FRIENDS;
  const face = (p, name, sub, attrs, on) => `<button class="gp-face${on ? " on" : ""}" ${attrs}>
      <span class="gp-face-pic">${avatar(p, true)}<i class="gp-tick" aria-hidden="true">${ICONS.check}</i></span>
      <b>${esc(name)}</b><span class="meta">${esc(sub)}</span></button>`;
  const friends = ctx.friends.map((f) => {
    const on = picked.has(f.id);
    const sub = f.match.score != null ? `${f.match.score}% match` : `${f.taste.watchedCount} watched`;
    return `<li>${face(ctx.profileOf(f.id), ctx.nameOf(f.id), sub, `data-gp-who="${esc(f.id)}" aria-pressed="${on}"${!on && full ? " disabled" : ""}`, on)}</li>`;
  }).join("");
  const count = picked.size;
  return `<div class="gp-who">
    <h2 class="gp-h">Who's watching?</h2>
    <p class="gp-sub">Tap the friends on the couch with you. Markey finds movies <b>none of you have seen</b> that fit <b>everyone's</b> taste.</p>
    <ul class="gp-faces">
      <li>${face(prof(ctx, ctx.state.meId), "You", "always in", `disabled aria-label="You, always in"`, true)}</li>
      ${friends}
    </ul>
    ${full ? `<p class="meta gp-full">That's the most for one group: you and ${MAX_FRIENDS} friends.</p>` : ""}
    <div class="gp-go">
      <button class="btn pri big" data-gp="go"${count ? "" : " disabled"}>${count ? `Find our movie` : "Pick at least one friend"}</button>
      <span class="meta">${count ? `You and ${count} friend${count === 1 ? "" : "s"}` : "Nothing is saved, and your friends aren't told."}</span>
    </div>
  </div>`;
}

// One person's line under the big pick: their face, a bar, and Markey's guess for them.
function personRow(ctx, p) {
  const you = p.id === ctx.state.meId;
  const name = you ? "You" : ctx.nameOf(p.id);
  const guess = p.guess == null ? null : Math.round(p.guess * 2) / 2;
  return `<li class="gp-person">
    ${avatar(prof(ctx, p.id))}
    <span class="gp-person-b"><b>${esc(name)}</b>${p.marked ? ` <span class="gp-tag">Marked it</span>` : ""}
      ${guess == null ? `<span class="meta">No guess yet: under 3 ratings</span>`
        : `<span class="gp-bar" aria-hidden="true"><span style="width:${Math.round((guess / 5) * 100)}%"></span></span>`}</span>
    ${guess == null ? "" : `<span class="gp-guess" aria-label="Markey's guess for ${esc(name)}: ${guess} stars">${fit(guess)}</span>`}
  </li>`;
}

const metaLine = (m) => [m.year, runtimeText(m.runtime), m.rating && m.rating !== "NR" ? m.rating : "", m.genres.slice(0, 3).join(", ")].filter(Boolean).map(esc).join(" · ");

function heroView(ctx, st, pick, total, at) {
  const m = pick.movie;
  const size = pick.people.length;
  const canPlan = ctx.state.nightsOn && ctx.state.mode === "shared";
  // "Everyone Marked it" already has its own gold badge, so it isn't said twice.
  const reasons = pick.reasons.filter((r) => !(r.type === "marked" && r.all)).map((r) => groupReason(ctx, r, size)).filter(Boolean);
  const stretch = pick.stretch ? `${pick.stretch === ctx.state.meId ? "A bit of a stretch for you" : `A bit of a stretch for ${ctx.nameOf(pick.stretch)}`}, going by the guesses.` : "";
  return `<article class="gp-hero${st.fx ? " gp-in" : ""}" style="--a:${genreColour(m.genres[0])};--b:${genreColour(m.genres[1] || m.genres[0])}" aria-live="polite">
    <div class="gp-art">${poster(m, { size: "feat" }).replace("<button", "<button data-gp-pass")}</div>
    <div class="gp-info">
      <p class="eyebrow">${markey("happy", 22)}<span>${at === 0 ? "Top pick for this group" : `Pick ${at + 1} of ${total}`}</span></p>
      <h2 class="gp-t" id="gp-pick-title">${esc(m.title)}</h2>
      <p class="gp-meta">${metaLine(m)}</p>
      <div class="gp-score">
        ${pick.fit != null ? `<span class="gp-fit"><b>${pick.fit}%</b><span>group fit</span></span>` : ""}
        ${pick.pleaser ? `<span class="gp-badge">Crowd-pleaser</span>` : ""}
        ${pick.marked.length === size ? `<span class="gp-badge gold">${size === 2 ? "You both Marked it" : "Everyone Marked it"}</span>` : ""}
      </div>
      ${reasons.length ? `<ul class="gp-why">${reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
      <ul class="gp-people" aria-label="Markey's guess for each of you">${pick.people.map((p) => personRow(ctx, p)).join("")}</ul>
      ${stretch ? `<p class="meta gp-stretch">${esc(stretch)}</p>` : ""}
      <div class="btns gp-btns">
        ${canPlan ? `<button class="btn pri big" data-gp-pass data-gp-plan="${esc(m.id)}" data-open="${esc(m.id)}" data-night-plan="${esc(m.id)}">${ICONS.calendar}<span>Plan a movie night</span></button>`
          : `<button class="btn pri big" data-gp-pass data-open="${esc(m.id)}">${ICONS.play}<span>Let's watch this</span></button>`}
        <button class="btn big glass" data-gp-pass data-open="${esc(m.id)}">${ICONS.info}<span>What's it about?</span></button>
        ${total > 1 ? `<button class="btn big ghost" data-gp="next">Not this one</button>` : ""}
      </div>
      ${canPlan ? `<p class="meta gp-hint">Plan a movie night opens the planner with ${esc(namesOf(ctx, st.who))} already invited.</p>` : ""}
    </div>
  </article>`;
}

// A smaller pick: tap the poster to see the movie, or "Make it the pick" to put it up top.
function tile(ctx, pick, at) {
  const m = pick.movie;
  const who = pick.marked.length ? `<span class="gp-tile-faces" aria-label="${esc(namesOf(ctx, pick.marked))} Marked it">${pick.marked.slice(0, 3).map((id) => avatar(prof(ctx, id))).join("")}</span>` : "";
  return `<li class="gp-tile">
    ${poster(m).replace("<button", "<button data-gp-pass")}${who}
    <p class="gp-tile-t">${esc(m.title)}</p>
    <p class="gp-tile-m">${pick.fit != null ? `<b>${pick.fit}%</b> fit` : esc(m.year || "")}</p>
    <button class="link gp-tile-go" data-gp-at="${at}" aria-label="Make ${esc(m.title)} the pick">Make it the pick</button>
  </li>`;
}

const SOURCES = [["all", "Every movie"], ["marked", "Only ones we Marked"]];
// Moods offered: the genres the group shares first, then these, without repeats.
const MOODS = ["Comedy", "Action", "Thriller", "Horror", "Sci-Fi", "Romance", "Drama", "Animation", "Family", "Mystery"];

function picksView(ctx, st, data) {
  const { result, shared, common } = data;
  const group = [ctx.state.meId, ...st.who];
  const size = group.length;
  const picks = result.picks;
  const at = picks.length ? ((st.skip % picks.length) + picks.length) % picks.length : 0;
  const moods = [...new Set([...common, ...MOODS])].slice(0, 10);
  const chip = (attr, value, label, on) => `<button class="chip${on ? " on" : ""}" ${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;

  const waiting = group.length - result.voters;
  const facts = [
    `<b>${result.unseen.toLocaleString("en-US")}</b> movies none of you have seen`,
    common.length ? `You ${size === 2 ? "both" : "all"} like <b>${common.slice(0, 3).map(esc).join(", ")}</b>` : "",
    shared.length ? `<b>${shared.length}</b> on more than one Marked list` : "",
  ].filter(Boolean);

  const rest = picks.map((p, i) => [p, i]).filter(([, i]) => i !== at).slice(0, GRID);
  const body = !picks.length
    ? `<div class="gp-none">${markeySays(st.source === "marked" ? "Nothing any of you Marked fits that. Try <b>Every movie</b>, or loosen the time or mood." : "Nothing fits all of that. Try a longer time or another mood.", "sleepy", 64)}</div>`
    : `${heroView(ctx, st, picks[at], picks.length, at)}
      ${rest.length ? `<section class="gp-more" aria-labelledby="gp-more-h">
        <h3 class="gp-h3" id="gp-more-h">More that fit ${size === 2 ? "you both" : "all of you"}</h3>
        <ul class="gp-grid">${rest.map(([p, i]) => tile(ctx, p, i)).join("")}</ul></section>` : ""}`;

  // Movies two or more of you already Marked: the surest movie night there is.
  const sharedRow = shared.length && st.source === "all" && !st.genre && st.time === "any"
    ? `<section class="gp-more" aria-labelledby="gp-shared-h">
        <h3 class="gp-h3" id="gp-shared-h">Already on more than one Marked list</h3>
        <ul class="gp-grid">${shared.slice(0, GRID).map((p) => {
          const i = picks.findIndex((x) => x.movie.id === p.movie.id);
          return i >= 0 ? tile(ctx, picks[i], i) : tile(ctx, p, -1).replace(/<button class="link gp-tile-go"[^]*?<\/button>/, "");
        }).join("")}</ul></section>` : "";

  return `<div class="gp-picks">
    <div class="gp-bar-top">
      <ul class="gp-seats" aria-label="Who's watching">${group.map((id) => `<li>${avatar(prof(ctx, id))}<span>${esc(id === ctx.state.meId ? "You" : ctx.nameOf(id))}</span></li>`).join("")}</ul>
      <button class="btn sm" data-gp="who">Change who's watching</button>
    </div>
    <p class="gp-facts">${facts.join(`<i aria-hidden="true"> · </i>`)}</p>
    <div class="gp-filters">
      <div class="gp-filter"><b>Time</b><div class="chips">${Object.entries(TIMES).map(([k, v]) => chip("data-gp-time", k, v.label, st.time === k)).join("")}</div></div>
      <div class="gp-filter"><b>Mood</b><div class="chips">${chip("data-gp-genre", "", "Any mood", !st.genre)}${moods.map((g) => chip("data-gp-genre", g, g, st.genre === g)).join("")}</div></div>
      <div class="gp-filter"><b>From</b><div class="chips">${SOURCES.map(([k, v]) => chip("data-gp-source", k, v, st.source === k)).join("")}</div></div>
    </div>
    ${waiting ? `<p class="gp-note">${ICONS.info}<span>${waiting === group.length ? "Nobody here has rated 3 movies yet, so these are well-known movies none of you have seen. Rate a few and the picks get personal."
      : `Markey can't guess yet for ${waiting === 1 ? "one of you" : `${waiting} of you`} (fewer than 3 ratings). What they watched and Marked still counts.`}</span></p>` : ""}
    ${body}
    ${sharedRow}
    <details class="gp-how"><summary>How does Markey pick?</summary>
      <p>Math only, no AI. For each of you, Markey guesses the stars you'd give a movie, the same way For You does, and compares that with your own usual rating. A movie climbs when the <b>average</b> is high and when the <b>least keen</b> person would still like it, so nobody gets dragged to a movie they'd hate. Movies somebody already Marked get a push. Movies any of you have watched are left out, and so are ones you marked Not interested.</p>
      <p>It only uses what friends already see of each other: what you've watched, your stars and your Marked lists. No reviews are read. Nothing here is saved, and your friends aren't told you looked.</p></details>
  </div>`;
}

// What a screen reader hears after a change.
export function groupPickSays(ctx, st, data) {
  if (st.stage === "who") return st.who.length ? `${namesOf(ctx, st.who)} picked.` : "";
  const picks = data.result.picks;
  if (!picks.length) return "Nothing fits.";
  const p = picks[((st.skip % picks.length) + picks.length) % picks.length];
  return `${p.movie.title}${p.fit != null ? `, ${p.fit} percent group fit` : ""}.`;
}
