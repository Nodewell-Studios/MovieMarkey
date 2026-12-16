// Seven more Home rows (NOD-424), on top of the ones in logic/for-you/rows.js:
//   "With actors you love"            unseen movies with actors you rate 4 stars or more
//   "New and recent for you"          good guesses from the last three years
//   "The big ones you haven't seen"   the best-known movies still missing from your list
//   "Settle in: over 2½ hours"        long movies for a free evening
//   "Something different: Western"    good guesses from a genre you've barely tried
//   "You watched these. How were they?"  movies you marked Watched but never rated
//   "Worth a rewatch"                 movies you gave 4½ or 5 stars over a year ago
// Pure functions: no page code, no AI, just counting. Tested in tests/tabs/home-extra-rows.test.js.
//
// The first five pick from `ranked` (recommend()'s list, best guess first) and follow the
// same two rules as rows.js: skip movies already on the page (`used`), and don't show a
// row with too few movies in it.
//
// If you do this: put these inside logic/for-you/rows.js
// Then this happens: nothing breaks, but rows.js is also packed into the Roku app's server
// function, so every edit there asks for a redeploy. This file is website only.
import { GENRES } from "../../data/genres.js";

const LOOK_AT = 800;         // only the best-guess movies are considered, like rows.js
const ACTOR_LOVED = 4;
const PER_ACTOR = 4;
const RECENT_YEARS = 3;
export const BIG_ONES = 400; // the first 400 places in the catalog are the best-known movies
export const EPIC_FROM = 150;
const REWATCH_AFTER = 365 * 86400000;
const YEAR = (now) => new Date(now).getFullYear();

function take(key, title, picks, used, per, min, extra = {}) {
  const items = picks.slice(0, per);
  if (items.length < min) return null;
  items.forEach((r) => used.add(r.movie.id));
  return { key, title, items, ...extra };
}

// Voice actors don't count (same rule as the For You math): loving Toy Story doesn't
// mean you want every Tom Hanks drama.
const actorsOf = (m) => ((m.genres || []).includes("Animation") ? [] : (m.cast || []).slice(0, 3));

// actors: computeTaste().actors. Each item gets `actor`, the loved actor who is in it.
export function actorRow({ actors = [], ranked, used = new Set(), per = 14, min = 6 }) {
  const loved = new Set(actors.filter((a) => a.avg != null && a.avg >= ACTOR_LOVED).map((a) => a.name));
  if (!loved.size) return null;
  const count = new Map();
  const picks = [];
  for (const r of ranked.slice(0, LOOK_AT * 2)) {
    if (used.has(r.movie.id)) continue;
    const actor = actorsOf(r.movie).find((c) => loved.has(c) && (count.get(c) || 0) < PER_ACTOR);
    if (!actor) continue;
    count.set(actor, (count.get(actor) || 0) + 1);
    picks.push({ ...r, actor });
  }
  return take("actors", "With actors you love", picks, used, per, min);
}

// The genre for "Something different": one you've rated at most once, that you didn't say
// you skip, with the best average guess over its top movies. Returns { genre, picks } or null.
export function freshGenre({ ranked, counts = new Map(), skip = [], used = new Set(), min = 6 }) {
  const pool = ranked.slice(0, LOOK_AT).filter((r) => !used.has(r.movie.id));
  let best = null;
  for (const genre of GENRES) {
    if ((counts.get(genre) || 0) > 1 || skip.includes(genre)) continue;
    const picks = pool.filter((r) => r.movie.genres.includes(genre));
    if (picks.length < min) continue;
    const top = picks.slice(0, min);
    const avg = top.reduce((s, r) => s + r.score, 0) / top.length;
    if (!best || avg > best.avg) best = { genre, picks, avg };
  }
  return best && { genre: best.genre, picks: best.picks };
}

//   ranked   recommend()'s list of movies you haven't watched, best guess first
//   taste    computeTaste()
//   fame     Map of movie id -> place in the catalog (0 = best known)
//   skip     genres the person said they skip (the taste starter)
// Returns [{ key, title, items }] in the order Home shows them.
export function pickRows({ ranked, taste, fame = new Map(), skip = [], used = new Set(), now = Date.now(), per = 14, min = 6 }) {
  const out = [];
  const push = (row) => {
    if (row) out.push(row);
  };
  push(actorRow({ actors: taste.actors, ranked, used, per, min }));
  const pool = () => ranked.slice(0, LOOK_AT).filter((r) => !used.has(r.movie.id));
  const since = YEAR(now) - (RECENT_YEARS - 1);
  push(take("recent", "New and recent for you", pool().filter((r) => r.movie.year >= since), used, per, min));
  // Not from the top 800 guesses: these are famous first, and only then your taste.
  push(take("big", "The big ones you haven't seen",
    ranked.filter((r) => !used.has(r.movie.id) && fame.get(r.movie.id) < BIG_ONES), used, per, min));
  push(take("epic", "Settle in: over 2½ hours", pool().filter((r) => r.movie.runtime >= EPIC_FROM), used, per, min));
  const counts = new Map((taste.genres || []).map((g) => [g.name, g.count]));
  const fresh = freshGenre({ ranked, counts, skip, used, min });
  if (fresh) push(take("fresh", `Something different: ${fresh.genre}`, fresh.picks, used, per, min, { genre: fresh.genre }));
  return out;
}

// Rows made from movies you HAVE watched. entries: your saved movies; byId: Map of movies.
//   unrated   marked Watched with no stars yet, newest first (needs 3)
//   rewatch   4½ or 5 stars, rated over a year ago, best first (needs 4)
// Items are { movie, rating, at }.
export function watchedRows({ entries = {}, byId, now = Date.now(), per = 14 }) {
  const watched = Object.entries(entries)
    .filter(([, e]) => e?.s === "watched")
    .map(([id, e]) => ({ movie: byId.get(id), rating: typeof e.r === "number" ? e.r : null, at: e.at || 0 }))
    .filter((x) => x.movie);
  const out = [];
  const unrated = watched.filter((x) => x.rating == null).sort((a, b) => b.at - a.at).slice(0, per);
  if (unrated.length >= 3) out.push({ key: "unrated", title: "You watched these. How were they?", items: unrated });
  const again = watched
    .filter((x) => x.rating >= 4.5 && x.at > 0 && now - x.at > REWATCH_AFTER)
    .sort((a, b) => b.rating - a.rating || a.at - b.at).slice(0, per);
  if (again.length >= 4) out.push({ key: "rewatch", title: "Worth a rewatch", items: again });
  return out;
}

// Rows you don't have yet and how to get them: Home's last section shows up to two.
//   has   the keys of the rows on the page
export function lockedRows({ has = new Set(), friendCount = 0, shared = false }) {
  const tips = [];
  if (!has.has("directors")) tips.push({ row: "From directors you love", how: "Rate two movies by the same director 4 stars or more." });
  if (!has.has("actors")) tips.push({ row: "With actors you love", how: "Rate two movies with the same actor 4 stars or more." });
  if (shared && !friendCount) tips.push({ row: "Your friends loved these", how: "Add a friend who rates movies." });
  if (!has.has("decade")) tips.push({ row: "Your best decade", how: "Watch three movies from one decade." });
  if (!has.has("rewatch")) tips.push({ row: "Worth a rewatch", how: "It fills up a year after you give a movie 4½ or 5 stars." });
  return tips.slice(0, 2);
}

// The next batch for "Top picks for you" when you press Shuffle. page 0 is the usual row.
//   pickAll(n)  the first n picks, mixed (diversify)
//   taken       ids on the page in other rows
export const SHUFFLE_PAGES = 4;
export function shuffledPicks({ pickAll, page = 0, skipFirst = 5, per = 14, taken = new Set() }) {
  const need = per * (page + 1);
  let free = [];
  // The rows below take most of the next-best picks, so look further down the list until
  // there are enough free ones (it stops at 2,000: past that they aren't "picks" any more).
  for (let n = skipFirst + need + taken.size; ; n *= 2) {
    free = pickAll(n).slice(skipFirst).filter((r) => !taken.has(r.movie.id));
    if (free.length >= need || n >= 2000) break;
  }
  return free.slice(per * page, need);
}
