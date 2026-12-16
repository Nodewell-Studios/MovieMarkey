// The Library tab's thinking: which orders you can sort by, the quick filters, the find
// box, and the "Did you watch it?" check-ins. Pure functions (no screen, nothing saved),
// tested in tests/logic/library-logic.test.js. views/library.js draws what these return.
//
// Every list here is [{ movie, e }]: the movie, and your saved entry for it
// (e.s "watched" or "want", e.r your stars, e.at when you added it).

// The sort menu for each list. The first one is what you get when you open the tab.
export const SORTS = {
  watched: {
    recent: "Recently watched",
    oldest: "First watched",
    rating: "Your rating: high to low",
    "rating-low": "Your rating: low to high",
    title: "Title (A to Z)",
    year: "Newest release",
    "year-old": "Oldest release",
    short: "Shortest first",
    long: "Longest first",
  },
  want: {
    recent: "Recently Marked",
    oldest: "Marked longest ago",
    guess: "Markey's guess",
    title: "Title (A to Z)",
    year: "Newest release",
    "year-old": "Oldest release",
    short: "Shortest first",
    long: "Longest first",
  },
};

// The order to use: what you chose if this list has it, otherwise the first one.
export const sortFor = (tab, chosen) => (Object.hasOwn(SORTS[tab] || {}, chosen) ? chosen : "recent");

// "The Godfather" files under G, like a video shop shelf.
//
// If you do this: sort by the raw title
// Then this happens: every "The ..." movie piles up under T and "A Quiet Place" sits at
// the very top, so A to Z stops being useful for finding anything.
export const titleKey = (title) => String(title || "").replace(/^(the|an|a)\s+(?=\S)/i, "").toLowerCase();

const byTitle = (a, b) => titleKey(a.movie.title).localeCompare(titleKey(b.movie.title)) || a.movie.title.localeCompare(b.movie.title);
const newest = (a, b) => (b.e.at || 0) - (a.e.at || 0);
// A movie with no length saved goes last: we can't promise it's short.
const mins = (x) => (Number.isFinite(x.movie.runtime) && x.movie.runtime > 0 ? x.movie.runtime : Infinity);

// Sorts the list (a new one, the one you pass in is left alone).
//   guessFor  (movie id) => Markey's guess or null, only needed for "guess"
//
// Every order ends with a tie-breaker.
// If you do this: sort by stars alone
// Then this happens: your forty 4-star movies come out in whatever order they were saved
// in, which looks random and can shuffle between visits.
export function sortList(list, sort, guessFor = () => null) {
  const g = (x) => guessFor(x.movie.id) ?? -1;
  const by = {
    recent: (a, b) => newest(a, b) || byTitle(a, b),
    oldest: (a, b) => newest(b, a) || byTitle(a, b),
    rating: (a, b) => (b.e.r || 0) - (a.e.r || 0) || newest(a, b) || byTitle(a, b),
    // Unrated movies go last here too, not first.
    "rating-low": (a, b) => (a.e.r || 9) - (b.e.r || 9) || newest(a, b) || byTitle(a, b),
    title: byTitle,
    year: (a, b) => (b.movie.year || 0) - (a.movie.year || 0) || byTitle(a, b),
    // A movie with no year saved goes last, like one with no length.
    "year-old": (a, b) => (a.movie.year || 9999) - (b.movie.year || 9999) || byTitle(a, b),
    short: (a, b) => mins(a) - mins(b) || byTitle(a, b),
    long: (a, b) => (Number.isFinite(mins(b)) ? mins(b) : 0) - (Number.isFinite(mins(a)) ? mins(a) : 0) || byTitle(a, b),
    guess: (a, b) => g(b) - g(a) || newest(a, b) || byTitle(a, b),
  };
  return list.slice().sort(by[sort] || by.recent);
}

// Quick filters for the Watched list. `reviews` is your reviews by movie id, `now` a time.
const LOVED = 4.5;
const NOT_FOR_ME = 2; // 2 stars or fewer
const sameMonth = (a, b) => new Date(a).getFullYear() === new Date(b).getFullYear() && new Date(a).getMonth() === new Date(b).getMonth();
const FILTERS = {
  all: { label: "All", test: () => true },
  loved: { label: "Loved", test: (x) => (x.e.r || 0) >= LOVED },
  reviewed: { label: "Reviewed", test: (x, { reviews }) => Boolean(reviews?.[x.movie.id]) },
  low: { label: "Not for me", test: (x) => x.e.r > 0 && x.e.r <= NOT_FOR_ME },
  unrated: { label: "Not rated yet", test: (x) => !x.e.r },
  month: { label: "This month", test: (x, { now }) => Boolean(x.e.at) && sameMonth(x.e.at, now) },
  year: { label: "This year", test: (x, { now }) => Boolean(x.e.at) && new Date(x.e.at).getFullYear() === new Date(now).getFullYear() },
};

// Quick filters for the Marked list. `guessFor` is (movie id) => Markey's guess or null.
const GREAT_MATCH = 4; // Markey guesses 4 stars or more
export const WANT_FILTERS = {
  all: { label: "All", test: () => true },
  match: { label: "Great match", test: (x, { guessFor }) => (guessFor?.(x.movie.id) ?? 0) >= GREAT_MATCH },
  short: { label: "Under 2 hours", test: (x) => x.movie.runtime > 0 && x.movie.runtime < 120 },
  fresh: { label: "Marked this month", test: (x, { now }) => Boolean(x.e.at) && sameMonth(x.e.at, now) },
};
// The filters a list offers: Watched and Marked each have their own.
export const filtersFor = (tab) => (tab === "want" ? WANT_FILTERS : FILTERS);

// How many movies each filter would show, so the screen can leave out the empty ones.
export function filterCounts(list, opts, filters = FILTERS) {
  const out = {};
  for (const [k, f] of Object.entries(filters)) out[k] = list.filter((x) => f.test(x, opts)).length;
  return out;
}

export const applyFilter = (list, filter, opts, filters = FILTERS) =>
  (Object.hasOwn(filters, filter) && filter !== "all" ? list.filter((x) => filters[filter].test(x, opts)) : list);

// The genre menu: every genre in the list with how many movies it has, the biggest first.
export function genreCounts(list) {
  const n = new Map();
  for (const x of list) for (const g of x.movie.genres || []) n.set(g, (n.get(g) || 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
export const byGenre = (list, genre) => (genre ? list.filter((x) => (x.movie.genres || []).includes(genre)) : list);

// "Surprise me": one movie from the list, by chance. `rand` is swapped out in tests.
export const surprise = (list, rand = Math.random) => (list.length ? list[Math.min(list.length - 1, Math.floor(rand() * list.length))] : null);

// "Give these some stars": movies you watched but never rated, the newest first, 3 at most.
export function needStars(list, { skipped = {} } = {}) {
  return list
    .filter((x) => x.e.s === "watched" && !x.e.r && !skipped[x.movie.id])
    .sort((a, b) => (b.e.at || 0) - (a.e.at || 0) || byTitle(a, b))
    .slice(0, CHECKIN_MAX);
}

// "Dec 3" this year, "Dec 3, 2025" any other year. "" when no date was saved.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dateText(at, now) {
  if (!(at > 0)) return "";
  const d = new Date(at);
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${day}, ${d.getFullYear()}`;
}

// The find box: every word you type must be in the title, the director or the cast.
// Accents and capitals don't matter ("amelie" finds "Amélie").
const plain = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function findIn(list, q) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((x) => {
    const hay = plain([x.movie.title, x.movie.director, ...(x.movie.cast || [])].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

// Minutes as hours for the bar: 0 when there's nothing to add up.
export const hoursOf = (list) => Math.round(list.reduce((n, x) => n + (Number.isFinite(x.movie.runtime) ? x.movie.runtime : 0), 0) / 60);

// "Did you watch it?": movies you Marked 3 or more weeks ago, the oldest first, 3 at most.
// Uses only the date already saved with each Marked movie. Nothing new is stored:
// "Not yet" (skipped) lasts until you close the page.
export const CHECKIN_AFTER = 21 * 24 * 60 * 60 * 1000;
const CHECKIN_MAX = 3;
export function checkIns(list, { now, skipped = {} }) {
  return list
    .filter((x) => x.e.s === "want" && x.e.at > 0 && now - x.e.at >= CHECKIN_AFTER && !skipped[x.movie.id])
    .sort((a, b) => a.e.at - b.e.at || byTitle(a, b))
    .slice(0, CHECKIN_MAX);
}

// "3 weeks ago", "2 months ago", "over a year ago"
export function agoText(at, now) {
  const days = Math.floor((now - at) / 86400000);
  if (days < 1) return "today";
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days >= 365) return "over a year ago";
  if (days >= 60) return `${Math.floor(days / 30)} months ago`;
  const weeks = Math.max(1, Math.floor(days / 7));
  return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
}

// 112 -> "1h 52m", 45 -> "45m", 120 -> "2h"
export function lengthText(runtime) {
  if (!Number.isFinite(runtime) || runtime <= 0) return "";
  const h = Math.floor(runtime / 60);
  const m = Math.round(runtime % 60);
  return [h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
}
