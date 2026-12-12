// The marathon planner's math (NOD-431): pick a series or a director, and get a schedule
// with start times, breaks, a food break and the minute the last credits roll.
// Pure functions: no page code, no AI, and NOTHING is saved. The whole plan lives in the
// page's address (#marathon/series/the-matrix?start=...&gap=15), so reloading, the Back
// button and sending the link to a friend all keep the plan, with no database involved.
// The screens are ui/views/marathon.js; the clicks are ui/marathon-events.js.
// Tested in tests/marathon.test.js.
//
// If you do this: save marathon plans to the database
// Then this happens: it needs a new table, a privacy policy change and Titus's yes for a
// migration. The address already remembers everything a plan needs.
import { franchiseById, orderOf, hasStoryOrder } from "./franchises.js";

export const GAPS = [0, 10, 15, 20, 30];          // minutes between movies you can choose
export const DEFAULT_GAP = 15;
export const PACES = [0, 1, 2, 3, 4];             // movies per day; 0 = all in one sitting
export const FOOD_MINS = 45;                      // how long a food break is
export const FOOD_EVERY = 210;                    // a food break comes after this much watching (3.5 hours)
export const UNKNOWN_RUNTIME = 110;               // used when a movie has no length on file
export const DIRECTOR_MIN = 3;                    // a director needs this many movies here to get a marathon
export const DIRECTOR_START = 6;                  // a director's marathon starts with this many movies picked
export const STEP = 5;                            // movies start on a 5 minute mark (8:15, not 8:13)
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

// ---- who a marathon can be about ------------------------------------------------------

// "Christopher Nolan" -> "christopher-nolan", "Joel Coen & Ethan Coen" -> "joel-coen-ethan-coen".
// Accents are dropped so a link never needs odd characters ("Rønning" has no plain twin, so
// its ø is simply left out).
export function slugOf(name) {
  return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Every director with enough movies in the catalog, each with their movies oldest first.
// The director line is kept whole: "Joel Coen & Ethan Coen" is one entry, the way the
// catalog writes it.
export function directorsOf(movies, min = DIRECTOR_MIN) {
  const by = new Map();
  for (const m of movies) {
    if (!m?.director) continue;
    const id = slugOf(m.director);
    if (!id) continue;
    if (!by.has(id)) by.set(id, { id, name: m.director, movies: [] });
    by.get(id).movies.push(m);
  }
  return [...by.values()]
    .filter((d) => d.movies.length >= min)
    .map((d) => ({ id: d.id, name: d.name, movies: d.movies.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title)).map((m) => m.id) }));
}

// What a marathon is made from: { kind, id, name, ids (in the order asked for), hasStory }.
//   kind   "series" or "director"
//   order  series: "release" | "story";  director: "old" (oldest first) | "new"
// Returns null for a series or director MovieMarkey doesn't know.
export function sourceFor(kind, id, { byId, directors = [], order = "" } = {}) {
  if (kind === "series") {
    const f = franchiseById(id);
    if (!f) return null;
    const ids = orderOf(f, order === "story" ? "story" : "release").filter((x) => byId.has(x));
    return { kind, id: f.id, name: f.name, ids, hasStory: hasStoryOrder(f), order: order === "story" && hasStoryOrder(f) ? "story" : "release" };
  }
  if (kind === "director") {
    const d = directors.find((x) => x.id === id);
    if (!d) return null;
    const ids = d.movies.filter((x) => byId.has(x));
    return { kind, id: d.id, name: d.name, ids: order === "new" ? [...ids].reverse() : ids, hasStory: false, order: order === "new" ? "new" : "old" };
  }
  return null;
}

// Which movies start out LEFT OUT of a marathon, before you change anything:
//   - a series you're partway through: the ones you've watched (you're finishing it)
//   - a series you've finished or never started: none (the whole thing)
//   - a director: the ones you've watched, and then everything but the 6 best known,
//     because nobody means "all 46 Woody Allen movies" when they tap his name
//   fame  Map of movie id -> place in the catalog (0 = best known)
export function defaultOut(source, { entries = {}, fame = new Map() } = {}) {
  const seen = source.ids.filter((id) => entries[id]?.s === "watched");
  if (source.kind === "series") return seen.length && seen.length < source.ids.length ? seen : [];
  const fresh = source.ids.filter((id) => entries[id]?.s !== "watched");
  // Seen them all? Then it's a rewatch: the 6 best known.
  const pool = fresh.length ? fresh : source.ids;
  const keep = new Set([...pool].sort((a, b) => (fame.get(a) ?? 1e9) - (fame.get(b) ?? 1e9)).slice(0, DIRECTOR_START));
  return source.ids.filter((id) => !keep.has(id));
}

// ---- the address ------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");
// A time the way a date-and-time box writes it, in this device's time zone: "2026-12-12T18:00".
export function toStamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromStamp(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(text || ""));
  if (!m) return NaN;
  const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
  return Number.isFinite(t) ? t : NaN;
}

// Reads the address. Anything odd in it is dropped, never trusted: a hand-typed
// "gap=9999" becomes the normal 15 minutes.
//   "#marathon"                              -> { kind: null }  (the list)
//   "#marathon/series/the-matrix?gap=20"     -> { kind: "series", id: "the-matrix", opts: { gap: 20, ... } }
//   anything else                            -> null
export function readHash(hash) {
  const [path, query = ""] = String(hash || "").replace(/^#/, "").split("?");
  const [tab, kind, rawId] = path.split("/");
  if (tab !== "marathon") return null;
  if (!kind) return { kind: null, id: null, opts: {} };
  let id = rawId || "";
  try { id = decodeURIComponent(id); } catch { /* keep it as typed */ }
  if ((kind !== "series" && kind !== "director") || !/^[a-z0-9-]{1,120}$/.test(id)) return { kind: "unknown", id: null, opts: {} };
  const q = new URLSearchParams(query);
  const opts = {};
  const start = fromStamp(q.get("start"));
  if (Number.isFinite(start)) opts.start = start;
  const gap = Number(q.get("gap"));
  if (q.has("gap") && GAPS.includes(gap)) opts.gap = gap;
  if (q.has("food")) opts.food = q.get("food") !== "0";
  const per = Number(q.get("per"));
  if (q.has("per") && PACES.includes(per)) opts.per = per;
  if (["story", "new"].includes(q.get("order"))) opts.order = q.get("order");
  if (q.has("out")) opts.out = q.get("out").split(",").filter((x) => /^[a-z0-9-]{1,120}$/.test(x)).slice(0, 200);
  return { kind, id, opts };
}

// Writes the address for a plan. Only choices that differ from the usual are written, so
// an untouched plan has a short, clean link.
export function writeHash(kind, id, opts = {}) {
  if (!kind) return "#marathon";
  const q = [];
  if (Number.isFinite(opts.start)) q.push(`start=${toStamp(opts.start)}`);
  if (opts.gap != null && opts.gap !== DEFAULT_GAP) q.push(`gap=${opts.gap}`);
  if (opts.food === false) q.push("food=0");
  if (opts.per) q.push(`per=${opts.per}`);
  if (opts.order === "story" || opts.order === "new") q.push(`order=${opts.order}`);
  if (Array.isArray(opts.out)) q.push(`out=${opts.out.join(",")}`);
  return `#marathon/${kind}/${encodeURIComponent(id)}${q.length ? `?${q.join("&")}` : ""}`;
}

// ---- times ------------------------------------------------------------------------------

const roundUp = (ms, mins = STEP) => Math.ceil(ms / (mins * MIN)) * mins * MIN;

// When a new plan starts, until you pick: the next half hour that's at least 10 minutes
// away. Past 9:30 PM that's a silly time to begin, so it's 6 PM tomorrow.
export function defaultStart(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() * 60 + d.getMinutes() >= 21 * 60 + 30) {
    d.setDate(d.getDate() + 1);
    d.setHours(18, 0, 0, 0);
    return d.getTime();
  }
  return roundUp(now + 10 * MIN, 30);
}

// The quick picks next to the start box.
export function startIdeas(now = Date.now()) {
  const at = (addDays, h) => { const d = new Date(now); d.setDate(d.getDate() + addDays); d.setHours(h, 0, 0, 0); return d.getTime(); };
  const today = new Date(now);
  const tonight = today.getHours() < 19 ? at(0, 19) : at(1, 19);
  // This Saturday at noon; if that has passed (Saturday afternoon), next week's.
  let sat = at((6 - today.getDay() + 7) % 7, 12);
  if (sat <= now) sat = at(7, 12);
  return [
    { id: "now", label: "Right now", at: roundUp(now, STEP) },
    { id: "tonight", label: today.getHours() < 19 ? "Tonight, 7 PM" : "Tomorrow, 7 PM", at: tonight },
    { id: "sat", label: "Saturday, noon", at: sat },
  ];
}

// The same clock time, n days later. Done with the calendar, not by adding 24 hours, so a
// clock change in between doesn't shift day 2 by an hour.
function sameTimeLater(ms, n) {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

// ---- the schedule -----------------------------------------------------------------------

// Builds the schedule.
//   movies  the movies to watch, in order
//   start   when the first one starts (ms)
//   gap     minutes between movies (0 = straight through)
//   food    true: after about 3.5 hours of watching, the next break is a 45 minute food break
//   per     movies per day; 0 = all in one sitting. Each day starts at the same clock time.
// Returns { days: [{ n, start, end, items, count, watchMins }], start, end, count,
//           watchMins, breakMins, unknown } where each item is
//   { type: "movie", n, movie, start, end, mins, guessed }  or
//   { type: "break" | "food", start, end, mins }
export function buildPlan({ movies = [], start, gap = DEFAULT_GAP, food = true, per = 0 } = {}) {
  const list = movies.filter(Boolean);
  const size = per > 0 ? per : list.length || 1;
  const days = [];
  let n = 0;
  for (let i = 0; i < list.length; i += size) {
    const dayStart = sameTimeLater(start, days.length);
    const items = [];
    let t = dayStart;
    let sinceFood = 0;
    let watch = 0;
    list.slice(i, i + size).forEach((movie, k) => {
      if (k > 0) {
        const eat = food && sinceFood >= FOOD_EVERY;
        const want = eat ? FOOD_MINS : gap;
        if (want > 0) {
          const next = roundUp(t + want * MIN); // the next movie starts on a 5 minute mark
          items.push({ type: eat ? "food" : "break", start: t, end: next, mins: Math.round((next - t) / MIN) });
          t = next;
        }
        if (eat) sinceFood = 0;
      }
      const known = Number(movie.runtime) > 0;
      const mins = known ? Number(movie.runtime) : UNKNOWN_RUNTIME;
      n += 1;
      items.push({ type: "movie", n, movie, start: t, end: t + mins * MIN, mins, guessed: !known });
      t += mins * MIN;
      sinceFood += mins;
      watch += mins;
    });
    days.push({ n: days.length + 1, start: dayStart, end: t, items, count: items.filter((x) => x.type === "movie").length, watchMins: watch });
  }
  const all = days.flatMap((d) => d.items);
  return {
    days,
    start,
    end: days.length ? days.at(-1).end : start,
    count: list.length,
    watchMins: all.filter((x) => x.type === "movie").reduce((s, x) => s + x.mins, 0),
    breakMins: all.filter((x) => x.type !== "movie").reduce((s, x) => s + x.mins, 0),
    unknown: all.filter((x) => x.guessed).length,
  };
}

// Where a plan stands right now: not started, on a movie, on a break, between days, or over.
export function planStatus(plan, now = Date.now()) {
  if (!plan.count) return { phase: "empty" };
  if (now < plan.start) return { phase: "before", startsIn: plan.start - now };
  if (now >= plan.end) return { phase: "after" };
  for (const day of plan.days) {
    const item = day.items.find((x) => now >= x.start && now < x.end);
    if (item) return { phase: item.type === "movie" ? "movie" : "break", item, day };
    if (now < day.start) return { phase: "between", day };
  }
  return { phase: "between", day: plan.days.at(-1) };
}

// Honest advice about a plan that would hurt: one tip at most, the most useful one.
//   { kind, text, fix: { per } | { start } | null, fixLabel }
// A sitting "runs late" when it ends between 1 AM and 7 AM.
export function planAdvice(plan, { per = 0 } = {}, now = Date.now()) {
  if (plan.count < 2) return null;
  const longest = Math.max(...plan.days.map((d) => d.end - d.start));
  if (per === 0 && longest > 12 * HOUR) {
    const hours = Math.round(longest / HOUR);
    // Aim for sittings of about 6 hours of movie.
    const split = Math.min(4, Math.max(2, Math.round(360 / (plan.watchMins / plan.count))));
    return { kind: "long", text: `That's ${hours} hours in one sitting. Even popcorn has limits.`, fix: { per: split }, fixLabel: `Spread it out, ${split} a day` };
  }
  const late = plan.days.find((d) => { const h = new Date(d.end).getHours(); return h >= 1 && h < 7 && d.end - d.start < 24 * HOUR; });
  if (late) {
    const d = new Date(late.end);
    // Start early enough to finish by 11:30 PM the evening before, on a half hour.
    const target = new Date(late.end); target.setDate(target.getDate() - 1); target.setHours(23, 30, 0, 0);
    const shift = Math.ceil((late.end - target.getTime()) / (30 * MIN)) * 30 * MIN;
    const earlier = plan.start - shift;
    const okHour = new Date(earlier).getHours() >= 8;
    const clock = clockText(d.getTime());
    if (okHour && earlier > now) return { kind: "late", text: `${plan.days.length > 1 ? `Day ${late.n} ends` : "It ends"} at ${clock}. That's a late one.`, fix: { start: earlier }, fixLabel: `Start at ${clockText(earlier)} instead` };
    if (late.count > 1) return { kind: "late", text: `${plan.days.length > 1 ? `Day ${late.n} ends` : "It ends"} at ${clock}. That's a late one.`, fix: { per: Math.max(1, late.count - 1) }, fixLabel: late.count - 1 === 1 ? "Make it one a day" : `Make it ${late.count - 1} a day` };
    return { kind: "late", text: `It ends at ${clock}. That's a late one.`, fix: null, fixLabel: "" };
  }
  return null;
}

// ---- words ------------------------------------------------------------------------------

// "6:00 PM"
export const clockText = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
// "Sat, Dec 12"
export const dayText = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
// "Saturday, December 12"
export const longDayText = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
// "2h 16m", "45m", "31h 5m": exact, because a schedule is about minutes.
export function spanText(mins) {
  const n = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
// The end of a sitting, said the way a person would: "11:42 PM", or "2:40 AM (Sunday)"
// when it runs past midnight.
export function endText(start, end) {
  return sameDay(start, end) ? clockText(end) : `${clockText(end)} (${new Date(end).toLocaleDateString("en-US", { weekday: "long" })})`;
}

// How big a marathon is, for the list's chips.
export const SIZES = { evening: "An evening", day: "A full day", weekend: "A long weekend" };
export const sizeOf = (mins) => (mins <= 330 ? "evening" : mins <= 780 ? "day" : "weekend");

// The schedule as plain text, for "Copy the schedule" (paste it in any chat).
export function planText(plan, name) {
  const lines = [`${name} marathon`];
  for (const day of plan.days) {
    lines.push("", `${plan.days.length > 1 ? `Day ${day.n}: ` : ""}${dayText(day.start)}, ${clockText(day.start)} to ${endText(day.start, day.end)}`);
    for (const x of day.items) {
      if (x.type === "movie") lines.push(`${clockText(x.start)}  ${x.n}. ${x.movie.title} (${x.movie.year}), ${spanText(x.mins)}`);
      else lines.push(`${clockText(x.start)}  ${x.type === "food" ? "Food break" : "Break"}, ${x.mins} min`);
    }
  }
  lines.push("", `${plan.count} ${plan.count === 1 ? "movie" : "movies"}, ${spanText(plan.watchMins)} of watching. Credits roll at ${endText(plan.days.at(-1)?.start ?? plan.start, plan.end)}.`, "Planned on MovieMarkey");
  return lines.join("\n");
}

// The note a movie night gets when a marathon becomes one (movie nights hold one movie
// and a note of up to 280 characters, so the marathon rides in the note).
export function nightNote(plan, name, max = 280) {
  const day = plan.days[0];
  if (!day) return "";
  const titles = day.items.filter((x) => x.type === "movie").map((x) => x.movie.title);
  const head = `${name} marathon${plan.days.length > 1 ? `, day 1 of ${plan.days.length}` : ""}: `;
  const tail = `. Ends about ${endText(day.start, day.end)}.`;
  let body = titles.join(", ");
  if ((head + body + tail).length > max) body = `${titles.length} movies, starting with ${titles[0]}`;
  return (head + body + tail).slice(0, max);
}

// ---- a calendar file --------------------------------------------------------------------
// "Add to calendar" hands your calendar app a small .ics file: one entry per movie. It's
// made in the browser and goes straight to your device. MovieMarkey never sees your calendar.

const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
// Commas, semicolons and line breaks have special meaning in a calendar file.
const icsEsc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Calendar files want lines of 75 characters or fewer; longer ones continue on a line
// that starts with a space.
const fold = (line) => {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ` ${rest.slice(74)}`; }
  out.push(rest);
  return out.join("\r\n");
};
export function planIcs(plan, name, { now = Date.now(), link = "" } = {}) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MovieMarkey//Marathon planner//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const day of plan.days) {
    for (const x of day.items) {
      if (x.type !== "movie") continue;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${x.movie.id}-${icsTime(x.start)}@moviemarkey.com`,
        `DTSTAMP:${icsTime(now)}`,
        `DTSTART:${icsTime(x.start)}`,
        `DTEND:${icsTime(x.end)}`,
        `SUMMARY:${icsEsc(`${x.movie.title} (${name} marathon, ${x.n} of ${plan.count})`)}`,
        `DESCRIPTION:${icsEsc(`Movie ${x.n} of ${plan.count} in your ${name} marathon. ${spanText(x.mins)}.${link ? `\n${link}` : ""}`)}`,
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// ---- the list of ideas ------------------------------------------------------------------

// Everything the planner's front page offers, each as
//   { kind, id, name, ids (what the marathon would start with), total, seen, minutes, size }
//   series     allSeries().all from logic/franchises.js
//   directors  directorsOf()
//   loved      Map of director name -> how much you like them (from your taste), optional
// Returns { going, series, directors }:
//   going      series you're partway through: the fewest movies left first
//   series     every other series, best known first
//   directors  directors you rate highly first, then the best known
export function marathonIdeas({ series = [], directors = [], entries = {}, byId, fame = new Map(), loved = new Map() } = {}) {
  const mins = (ids) => ids.reduce((s, id) => s + (Number(byId.get(id)?.runtime) || UNKNOWN_RUNTIME), 0);
  const place = (ids) => Math.min(...ids.map((id) => fame.get(id) ?? 1e9));
  const fromSeries = series.map((p) => {
    const all = p.items.map((x) => x.movie.id);
    const out = new Set(defaultOut({ kind: "series", ids: all }, { entries }));
    const ids = all.filter((id) => !out.has(id));
    return { kind: "series", id: p.id, name: p.name, ids, all, total: p.total, seen: p.seen, started: p.started && !p.done, lastAt: p.lastAt, minutes: mins(ids), size: sizeOf(mins(ids)), place: place(all) };
  });
  const fromDirectors = directors.map((d) => {
    const all = d.movies.filter((id) => byId.has(id));
    const out = new Set(defaultOut({ kind: "director", ids: all }, { entries, fame }));
    const ids = all.filter((id) => !out.has(id));
    const seen = all.filter((id) => entries[id]?.s === "watched").length;
    return { kind: "director", id: d.id, name: d.name, ids, all, total: all.length, seen, started: false, minutes: mins(ids), size: sizeOf(mins(ids)), place: place(all), love: loved.get(d.name) || 0 };
  }).filter((d) => d.ids.length >= 2);
  return {
    going: fromSeries.filter((s) => s.started).sort((a, b) => a.ids.length - b.ids.length || b.lastAt - a.lastAt),
    series: fromSeries.filter((s) => !s.started).sort((a, b) => a.place - b.place || a.name.localeCompare(b.name)),
    directors: fromDirectors.sort((a, b) => b.love - a.love || b.seen - a.seen || a.place - b.place || a.name.localeCompare(b.name)),
  };
}

// The find box: every word typed must be in the name or in one of the movie titles.
export function findIdeas(list, q, byId) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((x) => {
    const hay = `${x.name} ${x.all.map((id) => byId.get(id)?.title || "").join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
