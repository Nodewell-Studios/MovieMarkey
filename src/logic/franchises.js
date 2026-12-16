// The franchise tracker's math (NOD-432): how far you are through each movie series,
// what's up next, and which movies go in Home's "Finish the series" row.
// Pure functions: no page code, no AI, nothing saved. It only reads your Watched list.
// The series themselves are in data/franchises.js. Tested in tests/tabs/franchises.test.js.
//
// Website only, on purpose.
// If you do this: move this into logic/for-you/rows.js (where the first plan had the Home row)
// Then this happens: nothing breaks, but rows.js is packed into the Roku app's server
// function, so the whole 55 KB series list would ride along and need a redeploy.
//
// Built to be reused: the marathon planner (NOD-431) can call seriesProgress() and
// orderOf() and never needs to know how the data file is laid out.
import { FRANCHISES } from "../data/franchises.js";

export const ORDERS = { release: "Release order", story: "Story order" };

const byMovie = new Map();
const bySeries = new Map();
for (const f of FRANCHISES) {
  bySeries.set(f.id, f);
  for (const id of f.movies) byMovie.set(id, f);
}

// The series a movie belongs to, or null. A movie is only ever in one.
export const franchiseOf = (movieId) => byMovie.get(movieId) || null;
export const franchiseById = (id) => bySeries.get(id) || null;
export const hasStoryOrder = (f) => Array.isArray(f?.story) && f.story.length === f.movies.length;

// A series' movie ids in the order asked for. "story" falls back to release order when
// the series has no separate story order.
export function orderOf(f, order = "release") {
  return order === "story" && hasStoryOrder(f) ? f.story : f.movies;
}

// Everything the screens need about one series, for one person.
//   entries   your saved movies ({ id: { s: "watched" | "want", r, at } })
//   byId      Map of movie id -> movie
//   order     "release" or "story": which order the list and "up next" follow
//   skip      (movie) => true for movies your Settings exclude: they stay in the list
//             but are never offered as "up next"
// Returns null when fewer than 2 of its movies are known (never happens with the checked
// data file; it keeps a half-loaded page from crashing).
export function seriesProgress(f, { entries = {}, byId, order = "release", skip = () => false } = {}) {
  const release = new Map(f.movies.map((id, i) => [id, i + 1]));
  const items = orderOf(f, order).map((id, i) => {
    const movie = byId.get(id);
    if (!movie) return null;
    const e = entries[id];
    return {
      movie,
      n: i + 1,                  // its place in the order being shown
      part: release.get(id),     // its place by release, whatever order is shown
      status: e?.s === "watched" ? "watched" : e?.s === "want" ? "want" : "",
      rating: e?.s === "watched" && typeof e.r === "number" ? e.r : null,
      at: e?.at || 0,
    };
  }).filter(Boolean);
  if (items.length < 2) return null;
  const watched = items.filter((x) => x.status === "watched");
  const left = items.filter((x) => x.status !== "watched");
  const rated = watched.filter((x) => x.rating != null);
  const mins = (list) => list.reduce((s, x) => s + (Number(x.movie.runtime) || 0), 0);
  const years = items.map((x) => x.movie.year).filter(Boolean);
  const next = left.find((x) => !skip(x.movie)) || null;
  const best = rated.length ? rated.reduce((a, b) => (b.rating > a.rating ? b : a)) : null;
  const worst = rated.length > 1 ? rated.reduce((a, b) => (b.rating < a.rating ? b : a)) : null;
  return {
    id: f.id,
    name: f.name,
    order: order === "story" && hasStoryOrder(f) ? "story" : "release",
    hasStory: hasStoryOrder(f),
    items,
    total: items.length,
    seen: watched.length,
    left: left.length,
    pct: Math.round((watched.length / items.length) * 100),
    started: watched.length > 0,
    done: left.length === 0,
    next,
    minutes: mins(items),
    minutesLeft: mins(left),
    avg: rated.length ? rated.reduce((s, x) => s + x.rating, 0) / rated.length : null,
    best,
    worst: worst && best && worst.rating < best.rating ? worst : null,
    lastAt: watched.reduce((t, x) => Math.max(t, x.at), 0),
    from: years.length ? Math.min(...years) : null,
    to: years.length ? Math.max(...years) : null,
  };
}

// Every series with your progress, sorted into the three shelves of the Series page:
//   going   started but not finished: the one you watched from most recently first
//   done    finished: most recently finished first
//   fresh   not started: best-known first (fame = Map of movie id -> place in the catalog,
//           0 is the best known; a series is as famous as its most famous movie)
export function allSeries({ entries = {}, byId, fame = new Map(), skip = () => false, franchises = FRANCHISES } = {}) {
  const all = franchises.map((f) => seriesProgress(f, { entries, byId, skip })).filter(Boolean);
  const place = (p) => Math.min(...p.items.map((x) => fame.get(x.movie.id) ?? 1e9));
  return {
    all,
    going: all.filter((p) => p.started && !p.done).sort((a, b) => b.lastAt - a.lastAt || b.pct - a.pct || a.name.localeCompare(b.name)),
    done: all.filter((p) => p.done).sort((a, b) => b.lastAt - a.lastAt || a.name.localeCompare(b.name)),
    fresh: all.filter((p) => !p.started).sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name)),
  };
}

// The headline numbers at the top of the Series page.
export function seriesTotals({ all = [], going = [], done = [] }) {
  return {
    series: all.length,
    going: going.length,
    done: done.length,
    seen: all.reduce((s, p) => s + p.seen, 0),
    movies: all.reduce((s, p) => s + p.total, 0),
  };
}

// Home's "Finish the series" row: the next movie of every series you're partway through.
// The ones closest to done come first (one movie left beats five left), then the series
// you watched from most recently.
//   going    allSeries().going
//   hidden   movies you pressed "Not interested" on: a series whose next movie is one of
//            those stays off the row (it's still on the Series page)
// Needs `min` series in progress to show at all; one poster alone isn't a row.
export function finishRow({ going = [], hidden = {}, per = 14, min = 2 } = {}) {
  const items = going
    .filter((p) => p.next && !hidden?.[p.next.movie.id])
    .sort((a, b) => a.left - b.left || b.lastAt - a.lastAt)
    .slice(0, per)
    .map((p) => ({ movie: p.next.movie, series: p, seen: p.seen, total: p.total, left: p.left }));
  return items.length >= min ? items : [];
}

// The strip on a movie's page: its series, where this movie sits in it, the movie before
// and after it (release order), and how far you are.
export function seriesOfMovie(movieId, { entries = {}, byId, skip = () => false } = {}) {
  const f = franchiseOf(movieId);
  if (!f) return null;
  const p = seriesProgress(f, { entries, byId, skip });
  if (!p) return null;
  const i = p.items.findIndex((x) => x.movie.id === movieId);
  if (i < 0) return null;
  return { series: p, part: i + 1, prev: p.items[i - 1] || null, next: p.items[i + 1] || null };
}

// Finding a series by name on the Series page. Every word typed must be in the series
// name or in one of its movie titles, so "azkaban" finds Wizarding World.
export function findSeries(list, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((p) => {
    const hay = `${p.name} ${p.items.map((x) => x.movie.title).join(" ")}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// How many of a series a friend has watched. Friends already see each other's Watched
// lists and stars (that's their taste); nothing here touches review text.
export function friendProgress(p, friendEntries = {}) {
  return p.items.filter((x) => friendEntries[x.movie.id]?.s === "watched").length;
}

// "3h 5m" / "45m" for totals, and "about 20 hours" once it's long enough that minutes are noise.
export function lengthOf(mins) {
  const n = Math.round(Number(mins) || 0);
  if (n <= 0) return "";
  if (n >= 600) return `${Math.round(n / 60)} hours`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}
