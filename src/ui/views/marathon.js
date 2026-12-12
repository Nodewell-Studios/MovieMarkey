// The marathon planner (NOD-431).
//   the list   #marathon                        ideas: series you're partway through, the
//                                               big series, and directors, with a find box
//   one plan   #marathon/series/the-matrix      the schedule: when each movie starts, the
//              #marathon/director/<name>        breaks, and when the last credits roll
// The math is logic/marathon.js; the clicks are ui/marathon-events.js.
// Nothing is saved anywhere. Every choice (start time, breaks, which movies) is written
// into the page's address, so Reload, Back and a copied link all bring the same plan back.
//
// If you do this: keep the choices in the page's memory (the `ui` object) instead
// Then this happens: reload the page halfway through planning and every choice is gone.
import { esc, poster, starText, markeySays, ICONS } from "../dom.js";
import { CATALOG } from "../../data/movies.js";
import { fit } from "../shelves.js";
import { seriesData, seriesHref } from "../series.js";
import {
  GAPS, DEFAULT_GAP, PACES, SIZES, FOOD_MINS, DIRECTOR_START,
  directorsOf, sourceFor, defaultOut, buildPlan, planStatus, planAdvice, marathonIdeas, findIdeas, startIdeas, writeHash,
  toStamp, clockText, dayText, longDayText, spanText, endText,
} from "../../logic/marathon.js";

export const IDEAS_PAGE = 12; // tiles per group before "Show more"
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const fame = new Map(CATALOG.map((m, i) => [m.id, i]));
const CLOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>`;
const FOOD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3v7a2.5 2.5 0 005 0V3M8.5 3v18M17 3c-2 1.5-3 4-3 7 0 1.500 1 2.500 3 2.500V21"/></svg>`;
const COPY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.500" y="8.500" width="12" height="12" rx="2"/><path d="M15.500 5.500v-1a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2h1"/></svg>`;

// The directors list is worked out once per movie list (it only changes when a movie is added).
let dirFor = null;
let dirList = [];
function directors(ctx) {
  if (dirFor !== ctx.allMovies) { dirFor = ctx.allMovies; dirList = directorsOf(ctx.allMovies); }
  return dirList;
}

export const marathonHref = (kind, id, opts) => writeHash(kind, id, opts);

// Everything about the plan the address names, worked out fresh: what it's made from, which
// movies are in and out, and the schedule. The view draws it; the events file reads it for
// Copy, Add to calendar and movie nights, so the two can never disagree.
export function currentPlan(ctx) {
  const at = ctx.ui.marathon;
  if (!at?.kind || at.kind === "unknown") return null;
  const o = at.opts || {};
  const source = sourceFor(at.kind, at.id, { byId: ctx.byId, directors: directors(ctx), order: o.order });
  if (!source) return null;
  const entries = ctx.state.me.entries;
  const usual = defaultOut(source, { entries, fame });
  const out = new Set((o.out ?? usual).filter((id) => source.ids.includes(id)));
  const picked = source.ids.filter((id) => !out.has(id)).map((id) => ctx.byId.get(id));
  const opts = {
    start: o.start ?? ctx.ui.marathonStart ?? Date.now(),
    gap: o.gap ?? DEFAULT_GAP,
    food: o.food ?? true,
    per: o.per ?? 0,
    order: source.order,
  };
  const plan = buildPlan({ movies: picked, ...opts });
  const seen = source.ids.filter((id) => entries[id]?.s === "watched");
  return { source, opts, raw: o, out, usual, picked, plan, seen, touched: Object.keys(o).length > 0 };
}

export function marathonView(ctx) {
  const at = ctx.ui.marathon;
  if (!at?.kind) return listView(ctx);
  const cur = currentPlan(ctx);
  return cur ? planView(ctx, cur) : notFound();
}

function notFound() {
  return `<section class="sec oops">${markeySays("I can't find that marathon. The link may be old or mistyped.", "think", 64)}
    <div class="btns"><a class="btn pri" href="#marathon">See marathon ideas</a></div></section>`;
}

// ---- the list ---------------------------------------------------------------------------

function fan(ctx, ids) {
  return `<div class="sr-fan" aria-hidden="true" inert>${ids.slice(0, 3).reverse().map((id) => poster(ctx.byId.get(id), { size: "sm" })).join("")}</div>`;
}

function tile(ctx, x) {
  const count = x.kind === "director"
    ? (x.total > x.ids.length ? `${x.ids.length} picked from ${x.total} movies` : plural(x.total, "movie"))
    : x.started ? `${x.ids.length} left of ${x.total}` : plural(x.total, "movie");
  const first = ctx.byId.get(x.ids[0]);
  return `<a class="sr-tile mt-tile" href="${marathonHref(x.kind, x.id)}" id="mt-${x.kind}-${esc(x.id)}">
    ${fan(ctx, x.ids)}
    <span class="sr-tile-txt">
      <b class="sr-name">${esc(x.name)}</b>
      <span class="sr-count">${count}</span>
      <span class="mt-len">${CLOCK}<b>${esc(spanText(x.minutes))}</b><span>${SIZES[x.size].toLowerCase()}</span></span>
      ${first ? `<span class="sr-next">Starts with ${esc(first.title)}</span>` : ""}
    </span>
  </a>`;
}

function group(ctx, key, title, note, list, shown) {
  if (!list.length) return "";
  const show = list.slice(0, shown);
  return `<section class="sr-group mt-group" aria-labelledby="mt-${key}-h">
    <div class="sec-h"><h2 id="mt-${key}-h">${title}</h2><span class="count">${list.length}</span></div>
    <p class="shelf-note">${note}</p>
    <div class="sr-grid">${show.map((x) => tile(ctx, x)).join("")}</div>
    ${list.length > show.length ? `<div class="btns sr-more"><button class="btn" id="mt-more-${key}" data-mt="more" data-v="${key}">Show ${Math.min(IDEAS_PAGE * 2, list.length - show.length)} more</button><span class="meta">Showing ${show.length} of ${list.length}</span></div>` : ""}
  </section>`;
}

function listView(ctx) {
  const { ui } = ctx;
  const loved = new Map((ctx.taste.directors || []).map((d, i, all) => [d.name, all.length - i]));
  const ideas = marathonIdeas({ series: seriesData(ctx).all, directors: directors(ctx), entries: ctx.state.me.entries, byId: ctx.byId, fame, loved });
  const q = (ui.mtQ || "").trim();
  const size = SIZES[ui.mtSize] ? ui.mtSize : "all";
  const pick = (list) => findIdeas(list, q, ctx.byId).filter((x) => size === "all" || x.size === size);
  const going = pick(ideas.going);
  const series = pick(ideas.series);
  const dirs = pick(ideas.directors);
  const shown = (key) => (q ? 48 : Math.max(IDEAS_PAGE, ui.mtShown?.[key] || 0));
  const none = !going.length && !series.length && !dirs.length;
  return `<section class="sr-head mt-head">
    <p class="eyebrow"><a href="#library">Library</a><span aria-hidden="true">›</span><a href="#series">Series</a><span aria-hidden="true">›</span><span>Marathon planner</span></p>
    <h1 class="lib-t sr-t">Marathon planner</h1>
    <p class="sub sr-lead">Pick a series or a director. You get a schedule with every start time, breaks to stretch, a food break, and the minute the last credits roll. Then make it a movie night or put it in your calendar.</p>
    <div class="sr-tools">
      <label class="search small" for="mt-q"><span class="sr">Find a series or a director</span>
        <input id="mt-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Find a series, a director or a movie" value="${esc(ui.mtQ || "")}"></label>
      <div class="chips sr-chips" role="group" aria-label="How long">
        <button class="chip${size === "all" ? " on" : ""}" id="mt-s-all" data-mt="size" data-v="all" aria-pressed="${size === "all"}">Any length</button>
        ${Object.entries(SIZES).map(([k, label]) => `<button class="chip${k === size ? " on" : ""}" id="mt-s-${k}" data-mt="size" data-v="${k}" aria-pressed="${k === size}">${label}</button>`).join("")}
      </div>
    </div>
  </section>
  ${none ? `<section class="sec sr-none mt-none">${markeySays(q ? `Nothing matches “${esc(q)}”. I can plan any series with two or more movies here, and any director with three or more.` : "No marathon is that size.", "think", 56)}
    <div class="btns"><button class="btn" data-mt="clear">Show every idea</button></div></section>` : ""}
  ${group(ctx, "going", "Finish what you started", "Series you're partway through. Each plan is only the movies you haven't seen, shortest first.", going, shown("going"))}
  ${group(ctx, "series", going.length ? "Start a series" : "Series", "The whole series, front to back. The best-known ones come first.", series, shown("series"))}
  ${group(ctx, "directors", "A director's night", `One director, back to back. A plan starts with their ${DIRECTOR_START} best-known movies you haven't seen. Directors you rate highly come first.`, dirs, shown("directors"))}`;
}

// ---- one plan ---------------------------------------------------------------------------

// A row of buttons where one is lit: breaks, pace, order.
function seg(id, label, key, options, now) {
  return `<div class="mt-opt"><span class="mt-opt-l" id="${id}-l">${label}</span>
    <div class="seg small" role="group" aria-labelledby="${id}-l">${options.map(([v, text]) =>
    `<button id="${id}-${v}" data-mt="set" data-k="${key}" data-v="${v}" aria-pressed="${String(v) === String(now)}" aria-selected="${String(v) === String(now)}">${text}</button>`).join("")}</div></div>`;
}

function controls(ctx, cur) {
  const { source, opts, out, seen, picked } = cur;
  const ideas = startIdeas(Date.now());
  const paceWord = (n) => (n === 0 ? "One sitting" : n === 1 ? "1 a day" : `${n} a day`);
  // Pace choices that would change nothing (4 a day for a 3 movie plan) are left out.
  const paces = PACES.filter((n) => n === 0 || n < picked.length || n === opts.per);
  const unseenOnly = seen.length > 0 && seen.every((id) => out.has(id)) && out.size === seen.length;
  const everything = out.size === 0;
  return `<aside class="mt-controls" aria-labelledby="mt-set-h">
    <h2 id="mt-set-h">Set it up</h2>
    <div class="mt-opt">
      <label class="mt-opt-l" for="mt-start">Starts</label>
      <input id="mt-start" type="datetime-local" value="${esc(toStamp(opts.start))}" step="300">
      <div class="mt-quick">${ideas.map((x) => `<button class="chip${x.at === opts.start ? " on" : ""}" id="mt-start-${x.id}" data-mt="start" data-v="${x.at}">${x.label}</button>`).join("")}</div>
    </div>
    ${seg("mt-gap", "Break between movies", "gap", GAPS.map((g) => [g, g === 0 ? "None" : `${g} min`]), opts.gap)}
    <div class="mt-opt">
      <span class="mt-opt-l" id="mt-food-l">Food break</span>
      <button class="mt-switch" id="mt-food" role="switch" aria-checked="${opts.food}" aria-labelledby="mt-food-l" data-mt="set" data-k="food" data-v="${opts.food ? 0 : 1}"><i></i><span>${opts.food ? `On: ${FOOD_MINS} minutes after about every 3½ hours of watching` : "Off"}</span></button>
    </div>
    ${paces.length > 1 ? seg("mt-per", "Pace", "per", paces.map((n) => [n, paceWord(n)]), opts.per) : ""}
    ${source.hasStory ? seg("mt-order", "Watch order", "order", [["release", "Release order"], ["story", "Story order"]], opts.order) : ""}
    ${source.kind === "director" ? seg("mt-order", "Watch order", "order", [["old", "Oldest first"], ["new", "Newest first"]], opts.order) : ""}
    ${seen.length || source.kind === "director" ? `<div class="mt-opt"><span class="mt-opt-l" id="mt-which-l">Which movies</span>
      <div class="mt-quick" role="group" aria-labelledby="mt-which-l">
        ${seen.length && seen.length < source.ids.length ? `<button class="chip${unseenOnly ? " on" : ""}" id="mt-which-new" data-mt="which" data-v="new" aria-pressed="${unseenOnly}">Only what I haven't seen</button>` : ""}
        <button class="chip${everything ? " on" : ""}" id="mt-which-all" data-mt="which" data-v="all" aria-pressed="${everything}">All ${source.ids.length}</button>
      </div></div>` : ""}
    ${cur.touched ? `<button class="link mt-reset" id="mt-reset" data-mt="reset">Start this plan over</button>` : ""}
    <p class="meta mt-private">Nothing here is saved. The plan lives in this page's address, so a reload keeps it and a copied link shares it.</p>
  </aside>`;
}

// One day's sitting as a bar: each movie's block is as wide as the movie is long.
function line(day) {
  return `<div class="mt-line" aria-hidden="true">
    <span class="mt-line-t">${esc(clockText(day.start))}</span>
    <div class="mt-line-bar">${day.items.map((x) => (x.type === "movie"
    ? `<i class="mv" style="flex:${x.mins}" title="${esc(x.movie.title)}, ${esc(clockText(x.start))}"><b>${x.n}</b></i>`
    : `<i class="${x.type}" style="flex:${x.mins}" title="${x.type === "food" ? "Food break" : "Break"}, ${x.mins} min"></i>`)).join("")}</div>
    <span class="mt-line-t end">${esc(clockText(day.end))}</span>
  </div>`;
}

function movieRow(ctx, x, status, canDrop) {
  const m = x.movie;
  const id = esc(m.id);
  const e = ctx.state.me.entries[m.id];
  const mine = e?.s === "watched" ? (e.r ? `<span class="sr-stars" aria-label="You gave it ${e.r} stars">${esc(starText(e.r))}</span>` : `<span class="mt-seen">${ICONS.check}Watched</span>`)
    : (() => { const g = ctx.guessFor(m.id); return g != null ? `<span class="sr-guess" title="Markey's guess for you">${fit(g)}</span>` : ""; })();
  const now = status.phase === "movie" && status.item.movie.id === m.id;
  return `<li class="mt-row${now ? " now" : ""}" id="mt-row-${id}">
    <span class="mt-time"><b>${esc(clockText(x.start))}</b><span>to ${esc(clockText(x.end))}</span></span>
    ${poster(m, { size: "sm" })}
    <div class="mt-row-txt">
      ${now ? `<span class="sr-up">On now</span>` : ""}
      <button class="sr-title" data-open="${id}"><span class="sr">Movie ${x.n}: </span>${esc(m.title)}</button>
      <span class="meta">${[m.year, x.guessed ? `about ${spanText(x.mins)} (length not on file)` : spanText(x.mins)].filter(Boolean).map(esc).join(" · ")}</span>
      ${mine}
    </div>
    ${canDrop ? `<button class="btn sm ghost mt-drop" data-mt="toggle" data-id="${id}" aria-label="Leave ${esc(m.title)} out of the marathon">${ICONS.close}<span>Leave out</span></button>` : ""}
  </li>`;
}

function gapRow(x, status) {
  const now = status.phase === "break" && status.item === x;
  return `<li class="mt-gap ${x.type}${now ? " now" : ""}"><span class="mt-time"><b>${esc(clockText(x.start))}</b></span>
    <span class="mt-gap-b">${x.type === "food" ? FOOD : CLOCK}<span><b>${x.type === "food" ? "Food break" : "Break"}</b> · ${x.mins} min${x.type === "food" ? ". Time for real food." : ""}</span></span></li>`;
}

function dayBlock(ctx, plan, day, status) {
  const many = plan.days.length > 1;
  return `<section class="mt-day" aria-labelledby="mt-day-${day.n}">
    <div class="mt-day-h">
      <h3 id="mt-day-${day.n}">${many ? `<span class="mt-day-n">Day ${day.n}</span>` : ""}${esc(longDayText(day.start))}</h3>
      <span class="meta">${esc(clockText(day.start))} to ${esc(endText(day.start, day.end))} · ${plural(day.count, "movie")} · ${esc(spanText((day.end - day.start) / 60000))}</span>
    </div>
    ${line(day)}
    <ol class="mt-rows">${day.items.map((x) => (x.type === "movie" ? movieRow(ctx, x, status, plan.count > 1) : gapRow(x, status))).join("")}</ol>
  </section>`;
}

function leftOut(ctx, cur) {
  const ids = cur.source.ids.filter((id) => cur.out.has(id));
  if (!ids.length) return "";
  const seen = new Set(cur.seen);
  return `<section class="mt-out" aria-labelledby="mt-out-h">
    <div class="sec-h"><h3 id="mt-out-h">Left out</h3><span class="count">${ids.length}</span></div>
    <p class="shelf-note">Tap one to put it back in the marathon.</p>
    <ul class="mt-out-list">${ids.map((id) => {
    const m = ctx.byId.get(id);
    return `<li><button class="mt-back" id="mt-back-${esc(id)}" data-mt="toggle" data-id="${esc(id)}" aria-label="Put ${esc(m.title)} back in the marathon">${ICONS.plus}<span><b>${esc(m.title)}</b> <span class="meta">${[m.year, spanText(m.runtime), seen.has(id) ? "watched" : ""].filter(Boolean).map(esc).join(" · ")}</span></span></button></li>`;
  }).join("")}</ul>
  </section>`;
}

// The line under the big finish time: what's happening if the marathon is on right now.
function statusLine(status, plan) {
  if (status.phase === "movie") return `<p class="mt-live"><i></i>On now: movie ${status.item.n} of ${plan.count}, <b>${esc(status.item.movie.title)}</b>, until ${esc(clockText(status.item.end))}</p>`;
  if (status.phase === "break") return `<p class="mt-live"><i></i>${status.item.type === "food" ? "Food break" : "Break"} until ${esc(clockText(status.item.end))}</p>`;
  if (status.phase === "between") return `<p class="mt-live"><i></i>Done for today. Day ${status.day.n} starts ${esc(dayText(status.day.start))} at ${esc(clockText(status.day.start))}</p>`;
  if (status.phase === "after") return `<p class="mt-live over">This start time has passed. Pick a new one below.</p>`;
  return "";
}

function planView(ctx, cur) {
  const { source, plan, opts, picked } = cur;
  const now = Date.now();
  const status = planStatus(plan, now);
  const advice = planAdvice(plan, opts, now);
  const canNight = ctx.state.nightsOn && ctx.state.mode === "shared";
  const lastDay = plan.days.at(-1);
  const facts = [plural(plan.count, "movie"), `${spanText(plan.watchMins)} of watching`, plan.breakMins ? `${spanText(plan.breakMins)} of breaks` : "no breaks",
    plan.days.length > 1 ? `${plan.days.length} days` : ""].filter(Boolean);
  const title = `${source.name} marathon`;
  const crumb = source.kind === "series" ? `<a href="${seriesHref(source.id)}">${esc(source.name)}</a>` : `<span>${esc(source.name)}</span>`;
  if (!plan.count) {
    return `<section class="sec oops">${markeySays("Every movie is left out, so there's nothing to schedule.", "think", 64)}
      <div class="btns"><button class="btn pri" data-mt="which" data-v="all">Put them all back</button><a class="btn" href="#marathon">Other marathons</a></div></section>`;
  }
  return `<section class="sr-hero mt-hero" aria-labelledby="mt-h">
    <div class="sr-hero-art" aria-hidden="true" inert>${picked.slice(0, 3).reverse().map((m) => poster(m, { size: "feat" })).join("")}</div>
    <div class="sr-hero-txt">
      <p class="eyebrow"><a href="#marathon">Marathon planner</a><span aria-hidden="true">›</span>${crumb}</p>
      <h1 id="mt-h" class="hero-t ${title.length > 26 ? "s" : "m"}">${esc(title)}</h1>
      <p class="hero-meta"><span>${facts.map(esc).join(" · ")}</span></p>
      <div class="mt-finish">
        <div class="mt-finish-a"><span>Starts</span><b>${esc(clockText(plan.start))}</b><span>${esc(dayText(plan.start))}</span></div>
        <div class="mt-finish-arrow" aria-hidden="true">${ICONS.right}</div>
        <div class="mt-finish-b"><span>Credits roll</span><b id="mt-end">${esc(clockText(plan.end))}</b><span>${esc(dayText(plan.end))}</span></div>
      </div>
      ${statusLine(status, plan)}
      ${advice ? `<p class="mt-advice" id="mt-advice">${ICONS.alert}<span>${esc(advice.text)}</span>${advice.fix ? `<button class="btn sm" id="mt-fix" data-mt="fix" data-k="${Object.keys(advice.fix)[0]}" data-v="${Object.values(advice.fix)[0]}">${esc(advice.fixLabel)}</button>` : ""}</p>` : ""}
      <div class="hero-btns">
        ${canNight ? `<button class="btn big pri" id="mt-night" data-mt="night">${ICONS.calendar}<span>Make it a movie night</span></button>` : ""}
        <button class="btn big ${canNight ? "glass" : "pri"}" id="mt-ics" data-mt="ics">${ICONS.download}<span>Add to calendar</span></button>
        <button class="btn big glass" id="mt-copy" data-mt="copy">${COPY}<span>Copy the schedule</span></button>
      </div>
      ${canNight ? `<p class="meta mt-night-note">A movie night invites friends to ${plan.days.length > 1 ? "day 1" : "the first movie"}, with the whole line-up in its note.${lastDay && !ctx.friends.length ? " You'll need a friend on MovieMarkey first." : ""}</p>` : ""}
    </div>
  </section>
  <div class="mt-body">
    ${controls(ctx, cur)}
    <div class="mt-plan">
      <div class="sec-h"><h2 id="mt-plan-h">The schedule</h2></div>
      ${source.kind === "director" && source.ids.length > picked.length && !cur.raw.out ? `<p class="shelf-note">${esc(source.name)} has ${source.ids.length} movies here, so this starts with the ${picked.length} best known${cur.seen.length ? " you haven't seen" : ""}. Add or drop any below.</p>` : ""}
      ${plan.unknown ? `<p class="shelf-note">${plural(plan.unknown, "movie")} here ${plan.unknown === 1 ? "has" : "have"} no length on file, so ${plan.unknown === 1 ? "it's" : "they're"} counted as about 1h 50m.</p>` : ""}
      ${plan.days.map((d) => dayBlock(ctx, plan, d, status)).join("")}
      ${leftOut(ctx, cur)}
      <div class="btns mt-foot"><a class="btn" href="#marathon">${ICONS.left}<span>Other marathons</span></a>
        ${source.kind === "series" ? `<a class="btn" href="${seriesHref(source.id)}">${ICONS.library}<span>See the series</span></a>` : ""}</div>
    </div>
  </div>`;
}

// ---- the ways in, on other screens ------------------------------------------------------

// On a series' page: "Plan a marathon". Shown while 2 or more of its movies are unwatched,
// or all of them are watched (a rewatch).
export function marathonButton(p) {
  if (p.left === 1) return "";
  return `<a class="btn big glass" id="sr-marathon" href="${marathonHref("series", p.id)}">${CLOCK}<span>${p.done ? "Plan a rewatch marathon" : "Plan a marathon"}</span></a>`;
}
// On the Series list: the door to the planner's front page.
export function marathonDoor() {
  return `<a class="btn mt-door" id="mt-door" href="#marathon">${CLOCK}<span>Marathon planner</span></a>`;
}
