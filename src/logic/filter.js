// The Search tab's filters: several genres (any or all), actors and directors,
// decades, and your status. Pure functions, tested in tests/logic/filter.test.js.
import { decadeOf, searchMovies } from "./catalog.js";
import { isGem } from "./for-you/rows.js";
import { LIMITS } from "./limits.js";

export const EMPTY_FILTERS = Object.freeze({ genres: [], genreMode: "any", people: [], decades: [], status: "all", extras: [] });
export const SORTS = { newest: "Newest", oldest: "Oldest", title: "Title", shortest: "Shortest", longest: "Longest", guess: "Markey's guess" };
export const GUESS_PEEK = 60; // Search offers "Markey's guess" once one of the first this many movies has a guess

// The two "extra" filters (the `extras` list holds their keys):
//   short   under 2 hours. A movie with no runtime on file is left out: we can't promise it.
//   gems    a hidden gem, by the SAME rule as Home's "Hidden gems" row (logic/for-you/rows.js):
//           less famous, places 3,000 to 6,500 of the catalog's order. `fame` is the map
//           of movie id -> place. Home adds "and Markey thinks you'd like it" on top;
//           here you sort by Markey's guess for that.
//
// If you do this: give this file its own numbers for what a gem is
// Then this happens: a movie is a "hidden gem" on Home but not in Search (or the other way
// round). So the numbers are imported from rows.js, never typed again here.
//   fresh   a new release: out this year or last year
//   quick   under 90 minutes (a movie for a school night)
//   long    2½ hours or more (an epic for a free afternoon)
export const SHORT_UNDER_MIN = 120;
const QUICK_UNDER_MIN = 90;
const LONG_FROM_MIN = 150;
export const EXTRAS = { fresh: "New releases", quick: "Under 90 minutes", short: "Under 2 hours", long: "Over 2½ hours", gems: "Hidden gems" };
export const isShort = (m) => m.runtime > 0 && m.runtime < SHORT_UNDER_MIN;
export const isQuick = (m) => m.runtime > 0 && m.runtime < QUICK_UNDER_MIN;
export const isLong = (m) => m.runtime >= LONG_FROM_MIN;
// `thisYear` can be handed in so the tests don't change answer every January.
export const isFresh = (m, thisYear = new Date().getFullYear()) => m.year >= thisYear - 1;
// The picks that are about how long a movie is: the cards show the runtime for these.
export const LENGTH_EXTRAS = ["quick", "short", "long"];
export { isGem }; // one rule for every Hidden gems list, in rows.js

const lower = (s) => String(s || "").toLowerCase();

// Is this person in the movie, as cast or (one of the) directors?
export function hasPerson(movie, name) {
  const n = lower(name);
  return (movie.cast || []).some((c) => lower(c) === n) || lower(movie.director).split(/\s*(?:&|,| and )\s*/).includes(n)
    || lower(movie.director) === n;
}

export function activeCount(f) {
  return f.genres.length + f.people.length + f.decades.length + (f.status !== "all" ? 1 : 0) + (f.extras?.length || 0);
}

// The extra picks (Search's chips) a movie has to pass, by name. Unknown names are ignored.
const EXTRA_TESTS = {
  short: (m) => isShort(m),
  quick: (m) => isQuick(m),
  long: (m) => isLong(m),
  fresh: (m) => isFresh(m),
  gems: (m, fame) => isGem(m, fame),
};
const EXTRA_LIST = Object.entries(EXTRA_TESTS);
const passesExtras = (movie, extras, fame) => EXTRA_LIST.every(([name, ok]) => !extras.includes(name) || ok(movie, fame));

export function matches(movie, f, entries, fame) {
  if (f.genres.length) {
    const has = (g) => movie.genres.includes(g);
    if (f.genreMode === "all" ? !f.genres.every(has) : !f.genres.some(has)) return false;
  }
  if (f.people.length && !f.people.every((p) => hasPerson(movie, p))) return false;
  if (f.decades.length && !f.decades.includes(decadeOf(movie.year))) return false;
  if (f.extras?.length && !passesExtras(movie, f.extras, fame)) return false;
  const s = entries?.[movie.id]?.s;
  if (f.status === "unseen" && s === "watched") return false;
  if (f.status === "want" && s !== "want") return false;
  if (f.status === "watched" && s !== "watched") return false;
  return true;
}

// A title the way a shelf files it: "The Matrix" under M, "A Quiet Place" under Q.
//
// If you do this: sort by the title exactly as written (it used to)
// Then this happens: hundreds of movies pile up under T, just for starting with "The".
const sortTitles = new WeakMap();
function sortTitle(m) {
  let t = sortTitles.get(m);
  if (t === undefined) {
    t = String(m.title).replace(/^(the|an|a)\s+/i, "");
    sortTitles.set(m, t);
  }
  return t;
}

// "1h 52m", "45m", or "" when the runtime isn't on file.
export function runtimeText(min) {
  if (!(min > 0)) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

// The closest name to what was typed in the Filters panel's name box: the exact name,
// else a name that starts with it, else one that has it inside. People with the most
// movies win ties (`people` is peopleIndex(), already in that order). Needs 3 letters.
export function closestPerson(people, typed) {
  const q = lower(typed).trim();
  if (q.length < 3) return null;
  return people.find((p) => lower(p.name) === q) || people.find((p) => lower(p.name).startsWith(q))
    || people.find((p) => lower(p.name).includes(q)) || null;
}

// Search text first (ranked by relevance), then filters, then sort.
// With search text, "relevance" order is kept unless another sort is picked.
export function filterMovies(movies, { q = "", filters = EMPTY_FILTERS, sort = "newest", entries = {}, guessFor = () => null, fame } = {}) {
  const text = q.trim();
  let list = text ? searchMovies(movies, text, 500) : movies.slice();
  list = list.filter((m) => matches(m, filters, entries, fame));
  if (text && sort === "relevance") return list;
  const by = {
    newest: (a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title),
    oldest: (a, b) => (a.year || 9999) - (b.year || 9999) || a.title.localeCompare(b.title),
    title: (a, b) => sortTitle(a).localeCompare(sortTitle(b)),
    // No runtime on file goes last, not first.
    shortest: (a, b) => (a.runtime || 9999) - (b.runtime || 9999) || a.title.localeCompare(b.title),
    longest: (a, b) => (b.runtime || 0) - (a.runtime || 0) || a.title.localeCompare(b.title),
    guess: (a, b) => (guessFor(b.id) ?? -1) - (guessFor(a.id) ?? -1) || (b.year || 0) - (a.year || 0),
  };
  return Object.hasOwn(by, sort) ? list.sort(by[sort]) : list;
}

// Every actor and director, most movies first: for the "actor or director" suggestions.
export function peopleIndex(movies) {
  const count = new Map();
  for (const m of movies) {
    for (const name of new Set([...(m.cast || []), m.director])) {
      if (name && name !== "Unknown") count.set(name, (count.get(name) || 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));
}

// Decades that have at least one movie, newest first.
export function decadesIn(movies) {
  return [...new Set(movies.filter((m) => m.year).map((m) => decadeOf(m.year)))].sort().reverse();
}

// ---- shortcuts from what was typed ------------------------------------------------------
// Typing a genre's name ("horror", "sci-fi") or a decade ("90s", "1990s", "the 90s") is
// really asking for a filter. This says which one, so Search can offer it in one tap.
//   { kind: "genre", value: "Horror" }   { kind: "decade", value: "1990s" }   or null
//
// If you do this: switch the filter on by itself as soon as the word is typed
// Then this happens: nobody can search for the movie "Western" or "Drama" any more. So it
// is only ever offered, never forced.
const squash = (s) => lower(s).replace(/[^a-z0-9]+/g, "");
export function typedFilter(q, genres, decades) {
  const text = lower(q).trim().replace(/^the\s+/, "");
  if (!text) return null;
  const g = genres.find((x) => squash(x) === squash(text) || squash(x) + "s" === squash(text));
  if (g) return { kind: "genre", value: g };
  const d = /^(\d{2})?(\d)0'?s$/.exec(text);
  if (d) {
    // "90s" is the 1990s; "00s", "10s" and "20s" are this century.
    const century = d[1] || (Number(d[2]) <= 2 ? "20" : "19");
    const decade = `${century}${d[2]}0s`;
    if (decades.includes(decade)) return { kind: "decade", value: decade };
  }
  return null;
}

// ---- a way out when the filters fit nothing ---------------------------------------------
// For each filter that is on: how many movies fit if only THAT one is taken off.
// The ones that open up results come back, most movies first (up to `max`).
//   { kind: "genre" | "person" | "decade" | "extra" | "status", value, label, n }
export function waysOut(movies, { q = "", filters, entries = {}, fame } = {}, max = 3) {
  const f = filters;
  const tries = [
    ...f.genres.map((g) => ["genre", g, g, { ...f, genres: f.genres.filter((x) => x !== g) }]),
    ...f.people.map((p) => ["person", p, p, { ...f, people: f.people.filter((x) => x !== p) }]),
    ...f.decades.map((d) => ["decade", d, d, { ...f, decades: f.decades.filter((x) => x !== d) }]),
    ...(f.extras || []).map((k) => ["extra", k, EXTRAS[k] || k, { ...f, extras: f.extras.filter((x) => x !== k) }]),
    ...(f.status !== "all" ? [["status", f.status, "your status filter", { ...f, status: "all" }]] : []),
  ];
  if (tries.length < 2) return []; // with 1 filter, "Clear filters" already says it
  const base = q.trim() ? searchMovies(movies, q.trim(), 500) : movies;
  return tries.map(([kind, value, label, without]) => ({
    kind, value, label, n: base.filter((m) => matches(m, without, entries, fame)).length,
  })).filter((w) => w.n > 0).sort((a, b) => b.n - a.n).slice(0, max);
}

// One more on an exclude list (Settings): the longer list, nothing when it's already there, or
// the words for why not. Genres have no cap: there are only so many.
const EXCLUDE_CAPS = { people: LIMITS.excludePeople, movies: LIMITS.excludeMovies };
export function excludeMore(list, kind, value) {
  if (list.includes(value)) return {};
  const cap = EXCLUDE_CAPS[kind];
  if (cap && list.length >= cap.max) return { error: cap.says };
  return { list: [...list, value] };
}
