// The marathon planner's math (NOD-431): pick a series, a director or your Marked list,
// and get a schedule: when each movie starts, the breaks between them, and when it ends.
// Pure functions: no page code, no AI, nothing saved. The page is ui/views/marathon.js.
// Tested in tests/tabs/marathon.test.js.
//
// If you do this: save the plan in your account
// Then this happens: it becomes new stored data, so the privacy policy and "What we store"
// would have to change too. Kept on the page only, it vanishes on reload and needs neither.
import { franchiseById, orderOf } from "./franchises.js";

export const SOURCES = { series: "A series", director: "A director", marked: "My Marked list" };
export const BREAKS = [0, 10, 15, 30];       // minutes between movies, the choices on the page
export const DEFAULT_BREAK = 15;
export const GUESS_RUNTIME = 120;            // a movie with no runtime is planned as 2 hours
export const LONG = 12 * 60;                 // past this many minutes the page suggests splitting it
const MIN_DIRECTOR = 3;               // a director needs this many movies to be on the list
const MIN = 60 * 1000;

// One movie's directors: "Joel Coen & Ethan Coen" is two people; "& others" is nobody.
export const directorsOf = (movie) => String(movie?.director || "")
  .split(/\s*(?:&|,| and )\s*/).map((s) => s.trim()).filter((s) => s && s !== "Unknown" && s !== "others");

// Every director with at least `min` movies here, most movies first.
export function directorList(movies, min = MIN_DIRECTOR) {
  const count = new Map();
  for (const m of movies || []) for (const d of directorsOf(m)) count.set(d, (count.get(d) || 0) + 1);
  return [...count].filter(([, n]) => n >= min)
    .map(([name, n]) => ({ name, count: n }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// The movies a marathon is made of, in the order they'll play.
//   kind     "series" | "director" | "marked"
//   id       the series id, or the director's name (not used for "marked")
//   order    "release" or "story" (series only)
// Returns { title, movies } or null when there's nothing to plan.
export function marathonMovies({ kind, id, order = "release", byId, movies = [], entries = {} }) {
  if (kind === "series") {
    const f = franchiseById(id);
    if (!f) return null;
    return { title: f.name, movies: orderOf(f, order).map((x) => byId.get(x)).filter(Boolean) };
  }
  if (kind === "director") {
    if (!id) return null;
    const list = movies.filter((m) => directorsOf(m).includes(id));
    return list.length ? { title: id, movies: byYear(list) } : null;
  }
  if (kind === "marked") {
    const list = Object.entries(entries).filter(([, e]) => e?.s === "want").map(([x]) => byId.get(x)).filter(Boolean);
    return list.length ? { title: "My Marked list", movies: byYear(list) } : null;
  }
  return null;
}
const byYear = (list) => [...list].sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.title.localeCompare(b.title));

// The schedule.
//   movies     in play order
//   start      when the first movie starts (ms)
//   breakMins  minutes between movies (none after the last one)
//   skip       { movieId: true } for movies you said you've seen enough of: they stay out
// Returns { slots, count, minutes, end, skipped, guessed } where slots is movies and breaks
// in order: { kind: "movie", movie, start, end, n, guessed } or { kind: "break", start, end }.
export function planMarathon({ movies = [], start, breakMins = DEFAULT_BREAK, skip = {} }) {
  const playing = movies.filter((m) => !skip[m.id]);
  const gap = Math.max(0, Number(breakMins) || 0);
  const slots = [];
  let t = start;
  let guessed = 0;
  playing.forEach((movie, i) => {
    if (i > 0 && gap) {
      slots.push({ kind: "break", start: t, end: t + gap * MIN, mins: gap });
      t += gap * MIN;
    }
    const known = Number(movie.runtime) > 0;
    if (!known) guessed++;
    const mins = known ? Number(movie.runtime) : GUESS_RUNTIME;
    slots.push({ kind: "movie", movie, start: t, end: t + mins * MIN, mins, n: i + 1, guessed: !known });
    t += mins * MIN;
  });
  return {
    slots,
    count: playing.length,
    minutes: Math.round((t - start) / MIN),
    end: t,
    skipped: movies.length - playing.length,
    guessed,
  };
}

// "7:30 PM", plus the day when it's not the day the marathon starts:
// "1:40 AM (next day)", "9:00 AM (day 3)".
export function clockText(at, start) {
  const time = new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = (ms) => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((day(at) - day(start)) / 86400000);
  return days <= 0 ? time : days === 1 ? `${time} (next day)` : `${time} (day ${days + 1})`;
}

// What the start box opens on: the next 5 PM, so a 4-movie marathon ends before 2 AM.
// After 4 PM it's tomorrow's.
export function defaultStart(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() >= 16) d.setDate(d.getDate() + 1);
  d.setHours(17, 0, 0, 0);
  return d.getTime();
}

// The plan as plain text, for copying into a message.
export function planText(title, plan) {
  const lines = plan.slots.filter((s) => s.kind === "movie")
    .map((s) => `${clockText(s.start, plan.slots[0].start)}  ${s.movie.title}${s.movie.year ? ` (${s.movie.year})` : ""}`);
  return [`${title} marathon`, ...lines, `Ends about ${clockText(plan.end, plan.slots[0]?.start ?? plan.end)}`].join("\n");
}

// A short version for a movie night's note, which holds at most `max` letters.
// "Marathon: The Matrix, then The Matrix Reloaded at 9:31 PM, … Ends about 3:40 AM."
export function nightNote(title, plan, max = 280) {
  const movies = plan.slots.filter((s) => s.kind === "movie");
  const first = movies[0]?.start ?? plan.end;
  const tail = ` Ends about ${clockText(plan.end, first)}.`;
  let text = `${title} marathon, ${movies.length} movies:`;
  for (const s of movies) {
    const bit = ` ${s.n === 1 ? "" : `${clockText(s.start, first)} `}${s.movie.title};`;
    if ((text + bit + tail).length > max - 2) {
      text = `${text.replace(/;$/, "")} …`;
      break;
    }
    text += bit;
  }
  return (text.replace(/;$/, ".") + tail).slice(0, max);
}
