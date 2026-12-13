// The marathon planner (#marathon, NOD-431): pick a series, a director or your Marked
// list, set a start time and how long the breaks are, and get the whole schedule.
//   #marathon                     starts on a series you're partway through (or the best known)
//   #marathon/series/the-matrix   starts on that series (the Series page links here)
// Nothing is saved: the plan lives on the page until you leave (logic/marathon.js says why).
// The clicks are in ui/marathon-events.js.
import { esc, poster, markeySays, ICONS, emptyState } from "../dom.js";
import { runtimeText } from "../shelves.js";
import { seriesData } from "../series.js";
import { hasStoryOrder, franchiseById, lengthOf, ORDERS } from "../../logic/franchises.js";
import { SOURCES, BREAKS, LONG, directorList, marathonMovies, planMarathon, clockText } from "../../logic/marathon.js";
import { toLocalInput, whenText } from "../../logic/nights.js";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Which series, director or list the page is on. Fills in a sensible first pick.
export function marathonChoice(ctx) {
  const m = ctx.ui.marathon;
  if (m.kind === "series" && !franchiseById(m.id)) {
    const s = seriesData(ctx);
    m.id = (s.going[0] || s.fresh[0] || s.all[0])?.id || "";
  }
  if (m.kind === "director" && !m.id) m.id = directorList(ctx.allMovies)[0]?.name || "";
  return m;
}

export function marathonView(ctx) {
  const m = marathonChoice(ctx);
  const src = marathonMovies({ kind: m.kind, id: m.id, order: m.order, byId: ctx.byId, movies: ctx.allMovies, entries: ctx.state.me.entries });
  const plan = src ? planMarathon({ movies: src.movies, start: m.start, breakMins: m.breakMins, skip: m.skip }) : null;
  return `<section class="mt-head">
    <p class="eyebrow"><a href="#library">Library</a><span aria-hidden="true">›</span><a href="#series">Series</a><span aria-hidden="true">›</span><span>Marathon</span></p>
    <h1 class="lib-t mt-t">Plan a marathon</h1>
    <p class="sub mt-lead">Pick what to binge and when to start. You get every start time, the breaks, and when it all ends.</p>
    ${controls(ctx, m)}
  </section>
  ${src && plan ? schedule(ctx, m, src, plan) : empty(m)}`;
}

function controls(ctx, m) {
  const series = seriesData(ctx).all.slice().sort((a, b) => a.name.localeCompare(b.name));
  const f = m.kind === "series" ? franchiseById(m.id) : null;
  const pick = m.kind === "series"
    ? `<label class="mt-pick">Series<select id="mt-series" data-marathon-field="id">${series.map((p) =>
      `<option value="${esc(p.id)}"${p.id === m.id ? " selected" : ""}>${esc(p.name)} (${p.total})</option>`).join("")}</select></label>`
    : m.kind === "director"
      ? `<label class="mt-pick">Director<select id="mt-director" data-marathon-field="id">${directorList(ctx.allMovies).map((d) =>
        `<option value="${esc(d.name)}"${d.name === m.id ? " selected" : ""}>${esc(d.name)} (${d.count})</option>`).join("")}</select></label>`
      : "";
  return `<div class="mt-tools">
    <div class="seg" role="group" aria-label="Plan a marathon of">${Object.entries(SOURCES).map(([k, label]) =>
      `<button id="mt-kind-${k}" data-marathon="kind" data-v="${k}" aria-pressed="${m.kind === k}" aria-selected="${m.kind === k}">${label}</button>`).join("")}</div>
    <div class="form mt-fields">
      ${pick}
      ${f && hasStoryOrder(f) ? `<label class="mt-pick small">Order<select id="mt-order" data-marathon-field="order">${Object.entries(ORDERS).map(([k, label]) =>
        `<option value="${k}"${m.order === k ? " selected" : ""}>${label}</option>`).join("")}</select></label>` : ""}
      <label class="mt-pick small">Starts<input id="mt-start" type="datetime-local" data-marathon-field="start" value="${esc(toLocalInput(m.start))}"></label>
    </div>
    <div class="mt-breaks"><span class="meta" id="mt-break-l">Breaks between movies</span>
      <div class="chips" role="group" aria-labelledby="mt-break-l">${BREAKS.map((b) =>
        `<button class="chip${m.breakMins === b ? " on" : ""}" id="mt-break-${b}" data-marathon="break" data-v="${b}" aria-pressed="${m.breakMins === b}">${b ? `${b} min` : "None"}</button>`).join("")}</div>
    </div>
  </div>`;
}

function empty(m) {
  const marked = m.kind === "marked";
  return `<section class="sec mt-none">${emptyState({ mood: "think", title: marked ? "Your Marked list is empty" : "No marathon yet",
    text: marked ? "Mark a few movies and they can be a marathon." : "Pick something above to plan a marathon.",
    actions: marked ? `<a class="btn pri" href="#search">Find a movie</a>` : "" })}</section>`;
}

function schedule(ctx, m, src, plan) {
  const seen = src.movies.filter((x) => ctx.state.me.entries[x.id]?.s === "watched" && !m.skip[x.id]).length;
  const first = plan.slots[0];
  const nightsOn = ctx.state.nightsOn && ctx.state.mode === "shared" && ctx.friends.length;
  const sum = plan.count
    ? `<p class="mt-sum"><b>${plural(plan.count, "movie")}</b><span>${esc(lengthOf(plan.minutes))}${m.breakMins && plan.count > 1 ? " with breaks" : ""}</span>
        <span>${esc(whenText(first.start))} until <b>${esc(clockText(plan.end, first.start))}</b></span></p>`
    : `<p class="mt-sum"><b>Every movie is skipped.</b><span>Put one back to plan it.</span></p>`;
  const notes = [
    plan.minutes > LONG ? `That's ${esc(lengthOf(plan.minutes))} straight. Skip a few, or split it over more than one night.` : "",
    plan.guessed ? `${plural(plan.guessed, "movie")} has no running time here, so I planned ${plan.guessed === 1 ? "it" : "them"} as 2 hours.` : "",
    plan.skipped ? `${plural(plan.skipped, "movie")} skipped.` : "",
  ].filter(Boolean);
  return `<section class="mt-plan" aria-labelledby="mt-plan-h">
    <div class="mt-card">
      <h2 id="mt-plan-h" class="mt-name">${esc(src.title)}</h2>
      ${sum}
      ${notes.length ? `<ul class="mt-notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul>` : ""}
      <div class="btns">
        ${plan.count && nightsOn ? `<button class="btn pri" id="mt-night" data-marathon="night" data-open="${esc(first.movie.id)}">${ICONS.calendar}<span>Make it a movie night</span></button>` : ""}
        ${plan.count ? `<button class="btn" id="mt-copy" data-marathon="copy">${ICONS.send}<span>Copy the schedule</span></button>` : ""}
        ${seen ? `<button class="btn ghost" id="mt-skip-seen" data-marathon="skip-seen">Skip the ${seen === 1 ? "one" : seen} I've watched</button>` : ""}
        ${plan.skipped ? `<button class="btn ghost" id="mt-unskip" data-marathon="unskip">Put every movie back</button>` : ""}
      </div>
    </div>
    <ol class="mt-rows">${rows(ctx, src, plan, m)}</ol>
  </section>`;
}

// Movies and breaks in order. A skipped movie keeps its place, greyed, with "Put back".
function rows(ctx, src, plan, m) {
  const slotOf = new Map(plan.slots.filter((s) => s.kind === "movie").map((s) => [s.movie.id, s]));
  const breakAfter = new Map();
  plan.slots.forEach((s, i) => { if (s.kind === "break") breakAfter.set(plan.slots[i - 1].movie.id, s); });
  const first = plan.slots[0]?.start ?? m.start;
  return src.movies.map((movie) => {
    const s = slotOf.get(movie.id);
    const id = esc(movie.id);
    const watched = ctx.state.me.entries[movie.id]?.s === "watched";
    const meta = [movie.year, s?.guessed ? "about 2h" : runtimeText(movie.runtime), watched ? "you've seen it" : ""].filter(Boolean).map(esc).join(" · ");
    const row = s
      ? `<li class="mt-row" id="mt-row-${id}">
        <span class="mt-when"><b>${esc(clockText(s.start, first))}</b><span>to ${esc(clockText(s.end, first))}</span></span>
        ${poster(movie, { size: "sm" })}
        <div class="mt-row-txt"><button class="mt-title" data-open="${id}"><span class="sr">Movie ${s.n}: </span>${esc(movie.title)}</button><span class="meta">${meta}</span></div>
        <button class="btn sm ghost" data-marathon="skip" data-id="${id}" aria-label="Skip ${esc(movie.title)}">Skip</button>
      </li>`
      : `<li class="mt-row skipped" id="mt-row-${id}">
        <span class="mt-when"><span>Skipped</span></span>
        ${poster(movie, { size: "sm" })}
        <div class="mt-row-txt"><button class="mt-title" data-open="${id}">${esc(movie.title)}</button><span class="meta">${meta}</span></div>
        <button class="btn sm" data-marathon="unskip-one" data-id="${id}" aria-label="Put ${esc(movie.title)} back">${ICONS.plus}<span>Put back</span></button>
      </li>`;
    const b = breakAfter.get(movie.id);
    return row + (b ? `<li class="mt-break" aria-label="${b.mins} minute break"><span>${b.mins} min break</span></li>` : "");
  }).join("");
}
