// Custom lists (NOD-393): the thinking behind them. No page code and nothing saved here.
// A list is { id, owner, name, at (ms, when it was made), movies: [{ id, at }] }.
//   movies are in the order they were added, oldest first. There's no ordering by hand.
//
// The database (supabase/migrations/0011_lists.sql) only hands over your own lists and
// your friends' lists, so everything here works on what the page already has.
//
// Reusing this somewhere else (a public profile, say)? listsOf() and listSummary() are
// all a page needs to show someone's lists; neither looks at who is looking.
import { wordProblem } from "./words.js";
import { isSafeId, text } from "./validate.js";
import { LIMITS } from "./limits.js";

export const NAME_MAX = LIMITS.listName.max;
export const MAX_LISTS = LIMITS.lists.max;   // per person (the database says the same)
export const MAX_MOVIES = LIMITS.listMovies.max;  // per list (the database says the same)

// A list name the way it's saved: spaces at the ends and runs of spaces tidied away.
export function cleanName(name) {
  return text(String(name ?? ""), 400).replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}

// Checks a name before it's saved. Returns "" when it's fine, or what's wrong in plain words.
//   mine      my lists (to spot a name I've already used)
//   exceptId  the list being renamed (its own name doesn't count as a double)
export function checkName(name, mine = [], exceptId = "") {
  const clean = cleanName(name);
  if (!clean) return "Give your list a name.";
  if (String(name).trim().length > NAME_MAX) return LIMITS.listName.says;
  const same = clean.toLowerCase();
  if (mine.some((l) => l.id !== exceptId && l.name.toLowerCase() === same)) return `You already have a list called “${clean}”.`;
  return wordProblem(clean, true);
}

// The checkpoint for a list that came from the database: anything odd is dropped, and a
// list with no owner or name is refused.
export function validateList(raw, id) {
  if (!raw || !isSafeId(id) || !isSafeId(raw.owner)) return null;
  const name = cleanName(raw.name);
  if (!name) return null;
  const seen = new Set();
  const movies = (Array.isArray(raw.movies) ? raw.movies : [])
    .filter((m) => m && isSafeId(m.id) && !seen.has(m.id) && seen.add(m.id))
    .map((m) => ({ id: m.id, at: when(m.at) }))
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_MOVIES);
  return { id, owner: raw.owner, name, at: when(raw.at), movies };
}
const when = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 8.64e15 ? v : 0);

// When a list last changed: made, or a movie added.
const changedAt = (list) => Math.max(list.at, ...list.movies.map((m) => m.at));

// One person's lists, the one changed most recently first.
export function listsOf(lists, ownerId) {
  return (lists || []).filter((l) => l.owner === ownerId)
    .sort((a, b) => changedAt(b) - changedAt(a) || a.name.localeCompare(b.name));
}

// Which of my lists already hold this movie.
export function listsWith(lists, ownerId, movieId) {
  return new Set(listsOf(lists, ownerId).filter((l) => l.movies.some((m) => m.id === movieId)).map((l) => l.id));
}

// What a list card shows: up to four covers (the newest additions, which are the ones
// you'd recognise), how many movies, and for a viewer, how many of them they've seen.
// Movies no longer in the catalog are skipped, so a cover never shows a blank.
//   byId     movie id -> movie
//   entries  the viewer's own movies (to count "seen"), or {} to skip
export function listSummary(list, byId, entries = {}) {
  const movies = list.movies.map((m) => byId.get(m.id)).filter(Boolean);
  const minutes = movies.reduce((sum, m) => sum + (m.runtime || 0), 0);
  return {
    count: movies.length,
    covers: movies.slice(-4).reverse(),
    seen: movies.filter((m) => entries[m.id]?.s === "watched").length,
    minutes,
  };
}

// "#list/<id>" -> the id; anything else -> null.
export function listFromHash(hash) {
  const [tab, id] = String(hash || "").replace(/^#/, "").split("/");
  return tab === "list" && isSafeId(id) ? id : null;
}

// "1 movie", "12 movies"
export const movieCount = (n) => `${n} movie${n === 1 ? "" : "s"}`;
