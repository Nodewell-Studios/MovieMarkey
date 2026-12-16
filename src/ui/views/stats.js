// The Stats page (#stats, opened from the Taste tab): your watching as real charts.
// A calendar of the days you logged a movie, movies per month, genres over time, genre
// share, ratings, top directors and actors, lengths, decades, weekdays and age ratings.
// The math is logic/stats.js; this file only draws what it returns. Taps are in
// ui/stats-events.js, the look is styles/stats.css. Nothing here is saved, and only you
// ever see this page.
//
// The charts are plain HTML and a little SVG, drawn by hand: no chart library, so the
// page stays small and free.
//
// Colour rules (so the charts read the same everywhere):
//   gold           "how many" (one colour for amounts)
//   a genre colour that genre, always the same one (dom.js genreColour)
//   words and numbers stay in the normal text colours, never in a chart colour
import { esc, genreColour, starText, markeySays } from "../dom.js";
import { recapBlock } from "./recap.js"; // "Your year at the movies": the top card here (it used to sit on Taste)
import { lengthText } from "../../logic/library.js";
import { computeStats, statsHighlights, statsYears, dayLabel, STATS_MIN } from "../../logic/stats.js";

const OTHER = "#7c6470"; // "Other" in the genre charts: a quiet grey-pink that is nobody's genre colour
const AGE_COLOURS = { G: "#ffe9a3", PG: "#ffd23f", "PG-13": "#f08a2e", R: "#e8343e", "NC-17": "#9a1b30", NR: OTHER };
const AGE_WORDS = { NR: "Not rated" };

const num = (n) => Number(n).toLocaleString("en-US");
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
const pct = (share) => `${Math.round(share * 100)}%`;
// A chart piece you can point at or Tab to. role="img" + aria-label make a screen reader read the same words the hover bubble shows.
const tip = (text) => `data-tip="${esc(text)}" tabindex="0" role="img" aria-label="${esc(text)}"`;

// The same answer for the same data: switching charts or hovering shouldn't redo the math.
let memo = null;
function statsFor(ctx, year, now = Date.now()) {
  const day = Math.floor(now / 864e5);
  if (memo && memo.entries === ctx.state.me.entries && memo.byId === ctx.byId && memo.year === year && memo.day === day) return memo.stats;
  const stats = computeStats(ctx.state.me.entries, ctx.byId, { now, year });
  memo = { entries: ctx.state.me.entries, byId: ctx.byId, year, day, stats };
  return stats;
}

const panel = (title, body, { wide = false, sub = "", id = "" } = {}) => `<div class="panel st-panel${wide ? " wide" : ""}"${id ? ` id="${id}"` : ""}>
  <h3>${title}</h3>${sub ? `<p class="meta st-sub">${sub}</p>` : ""}${body}</div>`;

// "See the numbers": the same chart as a table, for screen readers and the curious.
function table(head, rows) {
  return `<details class="st-table"><summary>See the numbers</summary><div class="st-table-in"><table>
    <thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join("")}</tr>`).join("")}</tbody>
  </table></div></details>`;
}

// ---- the big numbers --------------------------------------------------------
function tiles(s) {
  const tile = (value, label, note = "") => `<div class="st-tile"><b>${value}</b><span>${label}</span>${note ? `<i>${note}</i>` : ""}</div>`;
  return `<div class="st-tiles">
    ${tile(num(s.count), s.count === 1 ? "movie" : "movies", s.ratedCount < s.count ? `${num(s.ratedCount)} rated` : "all rated")}
    ${tile(num(s.hours), "hours", s.days >= 1 ? `${s.days} days back to back` : "")}
    ${tile(s.avg != null ? s.avg.toFixed(2) : "–", "average ★", s.avg != null ? esc(starText(Math.round(s.avg * 2) / 2)) : "nothing rated yet")}
    ${s.pace != null ? tile(s.pace, "a month", "since your first log here") : ""}
    ${tile(num(s.directorCount), s.directorCount === 1 ? "director" : "directors", s.runtimes.avg ? `${lengthText(s.runtimes.avg)} average length` : "")}
  </div>`;
}

function headlines(s) {
  const list = statsHighlights(s);
  if (!list.length) return "";
  return `<h3 class="h3 st-h">The headlines</h3>
    <ul class="st-heads" tabindex="0"
      aria-label="Your headline numbers">${list.map((h) => `<li data-head="${h.key}"><span>${esc(h.label)}</span><b>${esc(h.value)}</b><i>${esc(h.note)}</i></li>`).join("")}</ul>`;
}

// ---- the calendar -------------------------------------------------------------
function calendarPanel(s) {
  const c = s.calendar;
  const longest = s.streak.best >= 2 ? ` · longest streak <b>${s.streak.best} weeks</b> in a row` : "";
  const running = s.streak.current >= 2 ? ` · <b>${s.streak.current} weeks</b> running right now` : "";
  const level = (n) => Math.min(4, n);
  const cells = c.weeks.map((col) => col.map((d) => {
    if (!d) return `<i class="st-day off"></i>`;
    if (d.future) return `<i class="st-day soon"></i>`;
    // Only days with a movie are Tab stops, and each one says its day out loud.
    // If you do this: make every square a Tab stop
    // Then this happens: a keyboard user has to press Tab 365 times to get past the calendar.
    const say = `${dayLabel(d.date)}: ${d.count ? plural(d.count, "movie") : "no movies"}`;
    return d.count ? `<i class="st-day l${level(d.count)}" ${tip(say)}></i>` : `<i class="st-day l0" data-tip="${esc(say)}"></i>`;
  }).join("")).join("");
  const marks = c.monthMarks.map((m) => `<span style="grid-column:${m.week + 1}">${m.label}</span>`).join("");
  return panel(s.year != null ? `${s.year}, day by day` : "The last 12 months, day by day", `
    <div class="st-cal-scroll" id="st-cal"><div class="st-cal" style="--weeks:${c.weeks.length}">
      <div class="st-cal-months" aria-hidden="true">${marks}</div>
      <div class="st-cal-days" aria-hidden="true"><span>Mon</span><span>Wed</span><span>Fri</span><span>Sun</span></div>
      <div class="st-cal-grid" role="group"
        aria-label="A calendar with one square per day. ${plural(c.activeDays, "day")} with a movie logged${c.max > 1 ? `, the most in one day is ${c.max}` : ""}.">${cells}</div>
    </div></div>
    <div class="st-cal-foot"><p class="meta"><b>${plural(c.activeDays, "day")}</b> with a movie logged${longest}${running}</p>
      <p class="st-scale"
        aria-hidden="true"><span>0</span><i class="st-day l0"></i><i class="st-day l1"></i><i class="st-day l2"></i><i class="st-day l3"></i><i class="st-day l4"></i><span>4+</span></p></div>`,
  { wide: true, sub: "One square per day. Brighter means more movies logged that day." });
}

// ---- upright bars (months, ratings, weekdays) ---------------------------------
// cols: [{ label, value, tip, dim (drawn faint), text (above the bar; default the value) }]
function columns(cols, { label, colour = "var(--gold)", cls = "" }) {
  const most = Math.max(1, ...cols.map((c) => c.value));
  const height = (c) => (c.value ? Math.max(0.02, c.value / most).toFixed(3) : 0);
  return `<div class="st-cols ${cls}" style="--n:${cols.length}" role="group" aria-label="${esc(label)}">${cols.map((c) => `
    <div class="st-col${c.dim ? " dim" : ""}${c.value === most && c.value > 0 ? " peak" : ""}" ${c.tip ? tip(c.tip) : ""}>
      <span class="st-colbar"><em>${c.value ? esc(c.text ?? num(c.value)) : ""}</em><i style="--h:${height(c)};background:${c.colour || colour}"></i></span>
      <span class="st-x">${esc(c.label)}</span>
    </div>`).join("")}</div>`;
}

function monthsPanel(s, unit) {
  const hours = unit === "hours";
  const val = (m) => (hours ? Math.round(m.minutes / 60) : m.count);
  const total = s.months.reduce((n, m) => n + m.count, 0);
  const cols = s.months.map((m) => ({
    label: m.label, value: val(m), dim: m.future,
    tip: m.future ? `${m.name}: not here yet` : `${m.name}: ${plural(m.count, "movie")}, ${plural(Math.round(m.minutes / 60), "hour")}${m.avg != null ? `, ${m.avg.toFixed(1)}★ average` : ""}`,
  }));
  const best = [...s.months].sort((a, b) => b.count - a.count)[0];
  return panel(hours ? "Hours per month" : "Movies per month", `
    <div class="seg small st-unit" role="group" aria-label="What the bars count">
      <button data-st-unit="count" aria-pressed="${!hours}">Movies</button>
      <button data-st-unit="hours" aria-pressed="${hours}">Hours</button>
    </div>
    ${columns(cols, { label: `${hours ? "Hours" : "Movies"} logged in each month. ${best?.count ? `The biggest month is ${best.name} with ${plural(best.count, "movie")}.` : ""}` })}
    ${total ? "" : `<p class="mm-none">Nothing logged in these months.</p>`}
    ${table(["Month", "Movies", "Hours", "Average ★"], s.months.filter((m) => !m.future).map((m) => [m.name, num(m.count), num(Math.round(m.minutes / 60)), m.avg != null ? m.avg.toFixed(1) : "–"]))}`,
  { wide: true, id: "st-months",
    sub: s.year != null ? `Counted in the month you marked each movie Watched.` : `The last 12 months, counted in the month you marked each movie Watched.` });
}

// ---- genres over time (stacked bars) ------------------------------------------
function genreTimePanel(s) {
  const g = s.genreTime;
  if (!g.keys.length) return "";
  const most = Math.max(1, ...g.periods.map((p) => p.total));
  const series = [...g.keys.map((k) => ({ name: k, colour: genreColour(k), of: (p) => p.parts[k] })), ...(g.hasOther ? [{ name: "Other", colour: OTHER, of: (p) => p.other }] : [])];
  const cols = g.periods.map((p) => {
    const parts = series.map((sr) => ({ ...sr, v: sr.of(p) })).filter((x) => x.v > 0.001);
    const mix = parts.slice().sort((a, b) => b.v - a.v).map((x) => `${x.name} ${pct(x.v / p.total)}`).join(", ");
    return `<div class="st-col${p.future ? " dim" : ""}" ${tip(p.total ? `${p.name}: ${plural(p.total, "movie")}. ${mix}` : `${p.name}: ${p.future ? "not here yet" : "no movies"}`)}>
      <span class="st-colbar"><em>${p.total ? num(p.total) : ""}</em><i class="st-stack"
        style="--h:${p.total ? Math.max(0.03, p.total / most).toFixed(3) : 0}">${parts.map((x) => `<b style="flex:${x.v.toFixed(3)};background:${x.colour}"></b>`).join("")}</i></span>
      <span class="st-x">${esc(p.label)}</span></div>`;
  }).join("");
  const legend = `<ul class="st-legend">${series.map((sr) => `<li><i style="background:${sr.colour}"></i>${esc(sr.name)}</li>`).join("")}</ul>`;
  return panel("Genres over time", `${legend}
    <div class="st-cols" style="--n:${g.periods.length}" role="group" aria-label="Each month's movies split by genre: ${esc(g.keys.join(", "))}${g.hasOther ? " and other genres" : ""}.">${cols}</div>
    ${table(["Month", ...series.map((x) => x.name)], g.periods.filter((p) => !p.future).map((p) => [p.name, ...series.map((x) => (p.total ? pct(x.of(p) / p.total) : "–"))]))}`,
  { wide: true, id: "st-genretime", sub: `Your ${g.keys.length} most watched genres, month by month. A movie with two genres counts half toward each, so a bar is as tall as that month's movies.` });
}

// ---- genre share (donut) -------------------------------------------------------
function genrePanel(s) {
  if (!s.genres.length) return "";
  const top = s.genres.slice().sort((a, b) => b.share - a.share).slice(0, 6);
  const rest = 1 - top.reduce((n, g) => n + g.share, 0);
  const slices = [...top.map((g) => ({ name: g.name, share: g.share, colour: genreColour(g.name),
      note: `${plural(g.count, "movie")}${g.avg != null ? `, ${g.avg.toFixed(1)}★` : ""}`, genre: true })),
    ...(rest > 0.005 ? [{ name: "Other", share: rest, colour: OTHER, note: `${plural(s.genres.length - top.length, "more genre")}` }] : [])];
  const R = 42;
  const C = 2 * Math.PI * R;
  let at = 0;
  const arcs = slices.map((x) => {
    const len = Math.max(0, x.share * C - (slices.length > 1 ? 1.6 : 0)); // a small gap between slices
    const arc = `<circle r="${R}" cx="60" cy="60" fill="none" stroke="${x.colour}" stroke-width="16"
      stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-at * C).toFixed(2)}"><title>${esc(x.name)}: ${pct(x.share)}</title></circle>`;
    at += x.share;
    return arc;
  }).join("");
  return panel("Genre share", `<div class="st-donut">
    <svg viewBox="0 0 120 120" role="img" aria-label="Your watching split by genre. ${esc(slices.map((x) => `${x.name} ${pct(x.share)}`).join(", "))}."><g transform="rotate(-90 60 60)">${arcs}</g>
      <text x="60" y="58" text-anchor="middle" class="st-donut-n">${s.genres.length}</text><text x="60" y="74" text-anchor="middle"
        class="st-donut-l">genre${s.genres.length === 1 ? "" : "s"}</text></svg>
    <ul class="st-keys">${slices.map((x) => `<li><i style="background:${x.colour}"></i>
      ${x.genre ? `<button class="link st-name" data-libgo data-genre="${esc(x.name)}" title="See these in your Library">${esc(x.name)}</button>` : `<span class="st-name">${esc(x.name)}</span>`}
      <b>${pct(x.share)}</b><span class="meta">${esc(x.note)}</span></li>`).join("")}</ul>
  </div>`, { id: "st-genres", sub: "How your watching splits up. A movie with two genres counts half toward each." });
}

// ---- ratings ----------------------------------------------------------------------
function ratingsPanel(s) {
  const r = s.ratings;
  if (!s.ratedCount) return panel("How you rate",
    `<p class="mm-none">Nothing rated ${s.year != null ? `in ${s.year}` : "yet"}. Give a watched movie some stars and this fills in.</p>`, { id: "st-ratings" });
  const cols = r.histogram.map((n, i) => {
    const stars = (i + 1) / 2;
    return { label: i % 2 ? String(stars) : `${Math.floor(stars) || ""}½`, value: n, tip: `${starText(stars)}: ${plural(n, "movie")}` };
  });
  return panel("How you rate", `
    ${columns(cols, { cls: "tight", label: `How often you give each rating, from half a star to 5 stars. Your average is ${r.avg.toFixed(2)}.` })}
    <p class="st-axis" aria-hidden="true">stars</p>
    <ul class="st-facts">
      <li><span>Average</span><b>${r.avg.toFixed(2)}★</b><i>over ${plural(s.ratedCount, "rating")}</i></li>
      ${r.kindest ? `<li><span>Kindest to</span><b>${esc(r.kindest.name)}</b><i>${r.kindest.avg.toFixed(1)}★ over ${num(r.kindest.rated)}</i></li>` : ""}
      ${r.toughest ? `<li><span>Toughest on</span><b>${esc(r.toughest.name)}</b><i>${r.toughest.avg.toFixed(1)}★ over ${num(r.toughest.rated)}</i></li>` : ""}
    </ul>`, { id: "st-ratings" });
}

// ---- ranked names (directors, actors) -------------------------------------------
function rankPanel(title, list, { id, empty }) {
  const top = list.filter((x) => x.count >= 2).slice(0, 8);
  if (!top.length) return panel(title, `<p class="sub">${empty}</p>`, { id });
  const most = top[0].count;
  return panel(title, `<ol class="st-rank">${top.map((x, i) => `<li>
    <span class="st-pos">${i + 1}</span>
    <button class="link st-name" data-libgo data-q="${esc(x.name)}" title="See these in your Library">${esc(x.name)}</button>
    <span class="st-track"><i style="width:${Math.max(4, (x.count / most) * 100)}%"></i></span>
    <span class="st-v"><b>${num(x.count)}</b>${x.avg != null ? ` · ${x.avg.toFixed(1)}★` : ""}</span>
  </li>`).join("")}</ol>
  <p class="meta">Movies watched, then your average rating for them. ${list.length > top.length ? `${num(list.length)} in all.` : ""}</p>`, { id });
}

// ---- sideways bars (lengths, decades, years) ------------------------------------
// rows: [{ label, value, note }]
function hbars(rows, label) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return `<ul class="st-hbars" aria-label="${esc(label)}">${rows.map((r) => `<li>
    <span class="st-hl">${esc(r.label)}</span>
    <span class="st-track"><i style="width:${r.value ? Math.max(2, (r.value / most) * 100) : 0}%"></i></span>
    <span class="st-v"><b>${num(r.value)}</b>${r.note ? ` · ${esc(r.note)}` : ""}</span></li>`).join("")}</ul>`;
}

function runtimePanel(s) {
  const r = s.runtimes;
  if (!r.avg) return "";
  const movie = (label, m) => (m ? `<li><span>${label}</span><button class="link st-fact-m" data-open="${esc(m.id)}">${esc(m.title)}</button><i>${esc(lengthText(m.runtime))}</i></li>` : "");
  return panel("How long your movies run", `
    ${hbars(r.buckets.map((b) => ({ label: b.label, value: b.count })), "How many of your movies fall in each length")}
    <ul class="st-facts">
      <li><span>Average</span><b>${esc(lengthText(r.avg))}</b><i>typical: ${esc(lengthText(Math.round(r.median)))}</i></li>
      ${movie("Longest", r.longest)}${movie("Shortest", r.shortest)}
    </ul>`, { id: "st-runtimes" });
}

function decadesPanel(s) {
  if (!s.decades.length) return "";
  return panel("Decades", hbars(s.decades.map((d) => ({ label: d.name, value: d.count, note: d.avg != null ? `${d.avg.toFixed(1)}★` : "" })),
    "How many of your movies come from each decade, with your average rating")
    + (s.movieAge != null ? `<p class="meta">A movie is usually <b>${s.movieAge === 0 ? "brand new" : `${s.movieAge} year${s.movieAge === 1 ? "" : "s"} old`}</b> when you log it.</p>` : ""),
  { id: "st-decades", sub: "When your movies were made, oldest first." });
}

function weekdayPanel(s) {
  if (!s.datedCount) return "";
  const cols = s.weekdays.map((d) => ({ label: d.name.slice(0, 3), value: d.count, tip: `${d.name}: ${plural(d.count, "movie")} (${pct(d.count / s.datedCount)})` }));
  const weekend = s.weekdays.slice(4).reduce((n, d) => n + d.count, 0);
  return panel("Days of the week", `${columns(cols, { label: "How many movies you logged on each day of the week." })}
    <p class="meta"><b>${pct(weekend / s.datedCount)}</b> of your movies are logged Friday to Sunday.</p>`, { id: "st-weekdays" });
}

function agePanel(s) {
  if (!s.ages.length) return "";
  const word = (a) => AGE_WORDS[a.name] || a.name;
  const share = (a) => pct(a.count / s.count);
  const bar = (a) => `<i style="flex:${a.count};background:${AGE_COLOURS[a.name] || OTHER}" ${tip(`${word(a)}: ${plural(a.count, "movie")} (${share(a)})`)}></i>`;
  const key = (a) => `<li><i style="background:${AGE_COLOURS[a.name] || OTHER}"></i><span class="st-name">${esc(word(a))}</span><b>${share(a)}</b><span class="meta">${num(a.count)}</span></li>`;
  return panel("Age ratings", `
    <div class="st-split" role="img"
      aria-label="${esc(s.ages.map((a) => `${word(a)}: ${share(a)}`).join(", "))}">${s.ages.map(bar).join("")}</div>
    <ul class="st-keys cols">${s.ages.map(key).join("")}</ul>`,
  { id: "st-ages" });
}

function yearsPanel(s) {
  if (s.year != null || s.years.length < 2) return "";
  return panel("Year by year", hbars(s.years.slice().reverse().map((y) => ({ label: String(y.year), value: y.count,
    note: `${num(Math.round(y.minutes / 60))} h` })), "Movies logged in each year, with the hours they add up to"), { id: "st-years" });
}

export function statsView(ctx) {
  const { ui, state } = ctx;
  const now = Date.now();
  const years = statsYears(state.me.entries);
  const picked = ui.stats?.year ?? null;
  const year = years.includes(picked) ? picked : null; // a year with nothing in it falls back to all time
  const unit = ui.stats?.unit === "hours" ? "hours" : "count";
  const all = statsFor(ctx, null, now);
  const head = `<a class="st-back" href="#taste"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Taste</a>
    <div class="sec-h"><h2>Your stats</h2>${all.count >= STATS_MIN ? `<a class="btn sm" href="#share" title="A picture of your taste to save or send">Share card</a>` : ""}</div>`;

  if (all.count < STATS_MIN) {
    const left = STATS_MIN - all.count;
    return `<section class="sec stats-page">${head}
      <div class="taste-empty">${markeySays(`Charts need something to chart. Mark <b>${left} more movie${left === 1 ? "" : "s"}</b> as Watched and this page comes alive.`, "think", 56)}
      <a class="btn pri" href="#search">Find a movie</a></div></section>`;
  }

  const s = year == null ? all : statsFor(ctx, year, now);
  const chip = (value, text) => `<button class="chip${(value === "all" ? year == null : year === value) ? " on" : ""}" data-st-year="${value}"
    aria-pressed="${value === "all" ? year == null : year === value}">${text}</button>`;
  const noDates = !s.datedCount;
  return `<section class="sec stats-page">${head}
    <p class="sub">Every number is worked out from your Watched list, on your device. Nothing extra is saved, and only you see this page.</p>
    ${recapBlock(ctx, now)}
    ${years.length ? `<div class="chips st-range" role="group" aria-label="Which time to show">${chip("all", "All time")}${years.map((y) => chip(y, String(y))).join("")}</div>` : ""}
    ${tiles(s)}
    ${headlines(s)}
    <div class="st-grid">
      ${noDates ? "" : calendarPanel(s)}
      ${noDates ? "" : monthsPanel(s, unit)}
      ${noDates ? "" : genreTimePanel(s)}
      ${genrePanel(s)}
      ${ratingsPanel(s)}
      ${rankPanel("Top directors", s.directors, { id: "st-directors", empty: "Shows up once you've watched 2 movies by the same director." })}
      ${rankPanel("Top actors", s.actors, { id: "st-actors", empty: "Shows up once you've watched 2 movies with the same actor." })}
      ${runtimePanel(s)}
      ${decadesPanel(s)}
      ${weekdayPanel(s)}
      ${agePanel(s)}
      ${yearsPanel(s)}
    </div>
    <p class="meta st-foot">Dates are the day you marked a movie Watched in MovieMarkey, so movies you logged later than you saw them count on the day you logged them.</p>
  </section>`;
}

// The Stats page as a part (ui/app/parts.js): the page is one element, so it's one part. The app writes it
// in a step of its own, then puts it on the page a few pieces per frame, top first (NOD-517).
//
// If you do this: take it out of the `parts` list in ui/app/app.js
// Then this happens: the page still works, but it's built in one go again: a freeze of a
// quarter to a third of a second on an old iPhone when it opens.
export const statsParts = (ctx) => [{ key: "page", html: statsView(ctx) }];
