// "Your year at the movies": the December recap. Math only, no AI, and it saves nothing:
// every number is worked out fresh from what's already stored (your Watched list, your
// ratings and your friends' ratings). Tested in tests/tabs/recap.test.js.
//
// What "this year" means: a movie's `at` is the moment you marked it Watched in
// MovieMarkey (changing the rating later doesn't move it). So the recap counts the
// movies you logged this year.
//
// The friends rule: the disagreement card starts from YOUR watched and rated movies and
// only then looks at what a friend gave the same movie. It never reads review text.
//
// If you do this: start from the friend's list instead of yours
// Then this happens: a movie you haven't watched could show up on your recap.

// How many movies unlock the recap. Fewer than this and the numbers say very little.
export const RECAP_MIN = 10;
// How far apart two ratings must be to count as a disagreement (in stars).
const MIN_GAP = 1;

// Which year the recap is for. In January it's still the year that just ended, so the
// recap doesn't vanish on New Year's Day.
export function recapYear(now = Date.now()) {
  const d = new Date(now);
  return d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear();
}

// Is it recap season (December and January)? The rest of the year it's "so far".
export function recapSeason(now = Date.now()) {
  const month = new Date(now).getMonth();
  return month === 11 || month === 0;
}

// entries: your { movieId: { s, r, at } }. moviesById: Map of every movie.
// friends: [{ id, entries }], only people you've BOTH added (ui/derive.js decides that).
export function yearRecap({ entries, moviesById, friends = [], year, min = RECAP_MIN }) {
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  const watched = Object.entries(entries || {})
    .filter(([, e]) => e?.s === "watched" && e.at >= start && e.at < end)
    .map(([id, e]) => ({ id, rating: typeof e.r === "number" ? e.r : null, at: e.at, movie: moviesById.get(id) }))
    .filter((x) => x.movie);
  const rated = watched.filter((x) => x.rating != null);

  const count = watched.length;
  const minutes = watched.reduce((sum, x) => sum + (x.movie.runtime || 0), 0);
  const avg = rated.length ? rated.reduce((sum, x) => sum + x.rating, 0) / rated.length : null;

  return {
    year,
    count,
    min,
    ready: count >= min,
    needed: Math.max(0, min - count),
    hours: Math.round(minutes / 60),
    ratedCount: rated.length,
    avg,
    topGenre: topGenre(watched),
    highest: highest(rated),
    busiest: busiestMonth(watched),
    ...disagreement(rated, friends),
  };
}

// The genre you watched most. A movie counts once for each of its genres.
// A tie goes to the genre you rated higher, then to the alphabet (so it never flips).
function topGenre(watched) {
  const groups = new Map();
  for (const x of watched) {
    for (const name of x.movie.genres || []) {
      const g = groups.get(name) || { name, count: 0, rated: 0, sum: 0 };
      g.count += 1;
      if (x.rating != null) {
        g.rated += 1;
        g.sum += x.rating;
      }
      groups.set(name, g);
    }
  }
  const avgOf = (g) => (g.rated ? g.sum / g.rated : 0);
  const [top] = [...groups.values()].sort((a, b) => b.count - a.count || avgOf(b) - avgOf(a) || a.name.localeCompare(b.name));
  return top ? { name: top.name, count: top.count } : null;
}

// Your highest rated movie of the year. A tie goes to the one you watched most recently.
// tied: how many movies share that top rating (this one included).
function highest(rated) {
  if (!rated.length) return null;
  const [top] = [...rated].sort((a, b) => b.rating - a.rating || b.at - a.at || a.id.localeCompare(b.id));
  return { id: top.id, rating: top.rating, tied: rated.filter((x) => x.rating === top.rating).length };
}

// The one movie where you and a friend were furthest apart.
// compared: how many of your movies a friend has also rated (0 = nothing to compare yet).
function disagreement(rated, friends) {
  let best = null;
  let compared = 0;
  for (const f of friends) {
    for (const x of rated) {
      const t = f.entries?.[x.id];
      if (t?.s !== "watched" || typeof t.r !== "number") continue;
      compared += 1;
      const gap = Math.abs(x.rating - t.r);
      if (gap < MIN_GAP) continue;
      const better = !best || gap > best.gap || (gap === best.gap && (x.at > best.at || (x.at === best.at && `${f.id}:${x.id}` < `${best.friendId}:${best.id}`)));
      if (better) best = { id: x.id, friendId: f.id, mine: x.rating, theirs: t.r, gap, at: x.at };
    }
  }
  if (best) delete best.at;
  return { disagreement: best, compared };
}

// The month you logged the most movies in: { month: 0-11, count }. A tie goes to the
// later month. null when there's nothing to count.
function busiestMonth(watched) {
  const counts = Array(12).fill(0);
  for (const x of watched) counts[new Date(x.at).getMonth()] += 1;
  let month = -1;
  for (let i = 0; i < 12; i++) if (counts[i] && (month < 0 || counts[i] >= counts[month])) month = i;
  return month < 0 ? null : { month, count: counts[month] };
}
