// Taste math: turns a person's ratings and watches into a taste profile and compares two people.
// "entries" is one person's map of { movieId: { s: "watched" | "want", r: 0.5..5 | null, at } }.
//
// How a group (a genre, decade, director or actor) is scored:
//   1. Ratings, recent ones counting more (tastes change: a rating halves in weight each
//      HALF_LIFE_DAYS, but never drops below MIN_WEIGHT).
//   2. "Shrunk" toward your own average, so one 5-star movie doesn't beat ten 4.5-star ones.
//      PRIOR = how many average-rated movies every group is assumed to already have.
//   3. How much more of it you watch than the catalog has (genres and decades only), so a
//      genre you keep coming back to counts even when you don't rate everything.
import { decadeOf } from "./catalog.js";

const PRIOR = 2;
const HALF_LIFE_DAYS = 365;
const MIN_WEIGHT = 0.35;
const VOLUME_WEIGHT = 0.35;
const DAY = 864e5;

export function rated(entries) {
  return Object.entries(entries || {})
    .filter(([, e]) => e && e.s === "watched" && typeof e.r === "number")
    .map(([movieId, e]) => ({ movieId, rating: e.r, at: e.at || 0 }));
}

export function average(nums) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

const median = (nums) => {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// A rating's weight by age: 1 today, ½ after a year, never below MIN_WEIGHT.
export function recencyWeight(at, now = Date.now()) {
  if (!at) return MIN_WEIGHT;
  const days = Math.max(0, (now - at) / DAY);
  return Math.max(MIN_WEIGHT, 0.5 ** (days / HALF_LIFE_DAYS));
}

// How common each genre and decade is in the whole catalog, worked out once per catalog.
const baseCache = new WeakMap();
function catalogShares(moviesById) {
  if (baseCache.has(moviesById)) return baseCache.get(moviesById);
  const genre = new Map();
  const decade = new Map();
  let n = 0;
  for (const m of moviesById.values()) {
    n += 1;
    for (const g of m.genres || []) genre.set(g, (genre.get(g) || 0) + 1);
    const d = decadeOf(m.year);
    decade.set(d, (decade.get(d) || 0) + 1);
  }
  const share = (map) => new Map([...map].map(([k, v]) => [k, v / Math.max(1, n)]));
  const out = { genre: share(genre), decade: share(decade) };
  baseCache.set(moviesById, out);
  return out;
}

// Groups watched movies by a key and ranks the groups (see the top of this file).
// Each group: { name, count (watched), rated, avg (plain average of its ratings, or null),
// minutes, score }.
function rankGroups(watched, keysOf, { avg, now, base = null, totalWatched }) {
  const groups = new Map();
  for (const item of watched) {
    for (const key of keysOf(item)) {
      if (!key) continue;
      const g = groups.get(key) || { name: key, count: 0, rated: 0, sum: 0, wsum: 0, wtotal: 0, minutes: 0 };
      g.count += 1;
      g.minutes += item.movie.runtime || 0;
      if (typeof item.rating === "number") {
        const w = recencyWeight(item.at, now);
        g.rated += 1;
        g.sum += item.rating;
        g.wsum += w * item.rating;
        g.wtotal += w;
      }
      groups.set(key, g);
    }
  }
  return [...groups.values()]
    .map((g) => {
      const shrunk = (g.wsum + PRIOR * avg) / (g.wtotal + PRIOR);
      let volume = 0;
      if (base && totalWatched) {
        const over = Math.log2((g.count / totalWatched + 0.01) / ((base.get(g.name) || 0) + 0.01));
        volume = Math.max(-1, Math.min(2, over)) * Math.min(1, g.count / 5);
      }
      return {
        name: g.name,
        count: g.count,
        rated: g.rated,
        avg: g.rated ? g.sum / g.rated : null,
        minutes: g.minutes,
        score: shrunk - avg + VOLUME_WEIGHT * volume,
      };
    })
    .sort((a, b) => b.score - a.score || b.count - a.count || a.name.localeCompare(b.name));
}

export function criticStyle(avg, spread, ratedCount = 10) {
  if (avg == null || ratedCount < 3) return { label: "Just getting started", note: "Rate a few movies to see your style." };
  if (spread >= 1.3) return { label: "All or nothing", note: "You either love it or you don't." };
  if (avg >= 4) return { label: "Generous critic", note: "You find something to love in most movies." };
  if (avg <= 2.75) return { label: "Tough critic", note: "A high rating from you means something." };
  return { label: "Balanced critic", note: "You use the whole scale." };
}

// Short words for your taste, from what you watch most compared with the catalog.
const GENRE_WORD = {
  Action: "Action junkie", Adventure: "Adventurer", Animation: "Animation fan", Biography: "True-story fan",
  Comedy: "Comedy lover", Crime: "Crime buff", Documentary: "Doc nerd", Drama: "Drama devotee",
  Family: "Family-night pro", Fantasy: "Fantasy dreamer", History: "History buff", Horror: "Horror hound",
  Musical: "Musical lover", Mystery: "Mystery solver", Romance: "Romantic", "Sci-Fi": "Sci-fi head",
  Sport: "Sports-movie fan", Thriller: "Thrill seeker", War: "War-film buff", Western: "Western rider",
};
function tasteTags({ genres, runtime, year, watchedCount }) {
  if (watchedCount < 5) return [];
  const tags = genres.filter((g) => g.count >= 3 && g.score > 0).slice(0, 2).map((g) => GENRE_WORD[g.name] || `${g.name} fan`);
  if (year != null && year < 1985) tags.push("Classic soul");
  else if (year != null && year >= 2015) tags.push("Up to date");
  if (runtime != null && runtime >= 135) tags.push("Epic lover");
  else if (runtime != null && runtime < 95) tags.push("Short and sweet");
  return tags;
}

export function computeTaste(entries, moviesById, now = Date.now()) {
  const all = Object.entries(entries || {});
  const watched = all
    .filter(([, e]) => e?.s === "watched")
    .map(([id, e]) => ({ movieId: id, rating: typeof e.r === "number" ? e.r : null, at: e.at || 0, movie: moviesById.get(id) }))
    .filter((x) => x.movie);
  const want = all.filter(([, e]) => e?.s === "want").map(([id]) => id);
  const ratings = watched.filter((x) => x.rating != null).map((x) => x.rating);
  const avg = average(ratings);
  const spread = ratings.length > 1 ? Math.sqrt(average(ratings.map((r) => (r - avg) ** 2))) : 0;

  // Count of ratings per half star: index 0 = ½★ ... index 9 = 5★
  const histogram = Array(10).fill(0);
  for (const r of ratings) histogram[Math.round(r * 2) - 1] += 1;

  const shares = catalogShares(moviesById);
  const opts = { avg: avg ?? 3, now, totalWatched: watched.length };
  const genres = rankGroups(watched, (x) => x.movie.genres, { ...opts, base: shares.genre });
  // A movie with no year saved (one you added by hand) has no decade.
  //
  // If you do this: let decadeOf() file those under "Unknown"
  // Then this happens: add three movies without a year and "Unknown" shows under Favourite
  // decades, and can even rank first, since the catalog has almost none to compare with.
  const decades = rankGroups(watched.filter((x) => x.movie.year), (x) => [decadeOf(x.movie.year)], { ...opts, base: shares.decade });
  const directors = rankGroups(watched, (x) => [x.movie.director], opts).filter((d) => d.count >= 2 && d.name !== "Unknown");
  const actors = rankGroups(watched, (x) => (x.movie.cast || []).slice(0, 3), opts).filter((d) => d.count >= 2);

  const minutes = watched.reduce((sum, x) => sum + (x.movie.runtime || 0), 0);
  const yearStart = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  const minutesThisYear = watched.filter((x) => x.at >= yearStart).reduce((sum, x) => sum + (x.movie.runtime || 0), 0);
  const hoursByGenre = [...genres].filter((g) => g.minutes).sort((a, b) => b.minutes - a.minutes)
    .map((g) => ({ name: g.name, hours: Math.round(g.minutes / 6) / 10 }));
  const runtime = median(watched.map((x) => x.movie.runtime).filter(Boolean));
  const year = median(watched.map((x) => x.movie.year).filter(Boolean));
  const favourites = watched.filter((x) => x.rating != null)
    .sort((a, b) => b.rating - a.rating || b.at - a.at).slice(0, 6).map((x) => ({ id: x.movieId, rating: x.rating }));

  return {
    watchedCount: watched.length,
    wantCount: want.length,
    ratedCount: ratings.length,
    avg,
    spread,
    histogram,
    style: criticStyle(avg, spread, ratings.length),
    genres,
    decades,
    directors,
    actors,
    hours: Math.round(minutes / 60),
    hoursThisYear: Math.round(minutesThisYear / 60),
    hoursByGenre,
    runtime,
    year,
    tags: tasteTags({ genres, runtime, year, watchedCount: watched.length }),
    favourites,
  };
}

// How close two people's taste is, from movies they've BOTH rated.
// Same stars on everything = 100%. Every star apart on average costs 25%.
// Fewer than 3 shared ratings isn't enough to judge, so score is null.
export function tasteMatch(entriesA, entriesB) {
  const a = new Map(rated(entriesA).map((x) => [x.movieId, x.rating]));
  const shared = rated(entriesB).filter((x) => a.has(x.movieId));
  if (shared.length < 3) return { score: null, shared: shared.length };
  const gap = average(shared.map((x) => Math.abs(x.rating - a.get(x.movieId))));
  const score = Math.max(0, Math.min(100, Math.round(100 - gap * 25)));
  return { score, shared: shared.length };
}
