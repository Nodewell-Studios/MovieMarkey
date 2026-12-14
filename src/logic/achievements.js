// Achievements: badges for watching, marking, rating and exploring.
//
// Every achievement is a goal on one number worked out from your own record
// (achievementStats below), so they're all checked the same way and can show progress.
// Ids are stable: once earned, an id is saved in your record (people.doc.badges) with
// the time you earned it. Never rename an id, or people lose that badge.
//
// If you do this: add a goal higher than the catalog can reach (100 Sport movies)
// Then this happens: a badge nobody can ever earn. Check the catalog counts first.
import { GENRES } from "../data/genres.js";
import { decadeOf } from "./catalog.js";
import { seriesAchievements, seriesCounts } from "./series-badges.js";
import { commas } from "./commas.js";

export const TIERS = ["bronze", "silver", "gold", "platinum", "diamond"];

// Groups, in the order the Taste page shows them.
export const GROUPS = [
  ["watching", "Watching", "🎬"],
  ["list", "Your list", "🔖"],
  ["critic", "Rating and reviews", "⭐"],
  ["genres", "Genres", "🎭"],
  ["decades", "Through the decades", "📅"],
  ["explorer", "Explorer", "🧭"],
  ["habits", "Habits", "🍿"],
  ["social", "Friends and profile", "🤝"],
  ["series", "Series finished", "🏆"],
  ["original", "Certified Original", "🎟️"],
];

// Certified Original: the first this-many people to join. The database works out your place
// (migration 0017) and the page only ever hears "your place, or nothing".
// To change who gets it, change this number (and the 100 in the migration).
export const ORIGINAL_LIMIT = 100;

const defs = [];
// goals: [[goal, name], ...] from easiest to hardest. Tier colour follows position.
function ladder(group, idBase, metric, unit, goals, describe) {
  goals.forEach(([goal, name], i) => {
    const tier = TIERS[Math.min(TIERS.length - 1, Math.round((i / Math.max(1, goals.length - 1)) * (TIERS.length - 1)))];
    defs.push({ id: `${idBase}-${goal}`, group, name, desc: describe(goal), goal, metric, unit, tier });
  });
}
const plural = (n, one, many = `${one}s`) => `${commas(n)} ${n === 1 ? one : many}`;

// ---- Watching ----
ladder("watching", "hours", (s) => s.hours, "hours", [
  [1, "First Hour"], [5, "Popcorn Break"], [10, "Ten-Hour Tour"], [24, "A Whole Day"], [50, "Fifty Hours"],
  [100, "Century Club"], [168, "A Week of Movies"], [250, "Screen Time"], [500, "Film Fanatic"],
  [750, "Projectionist"], [1000, "Thousand-Hour Legend"], [2000, "Lives at the Movies"],
], (n) => `Watch ${plural(n, "hour")} of movies`);
ladder("watching", "watched", (s) => s.watched, "movies", [
  [1, "Opening Night"], [5, "Getting Started"], [10, "Double Digits"], [25, "Regular"], [50, "Half Century"],
  [75, "Three Quarters"], [100, "Centurion"], [150, "Cinephile"], [200, "Double Century"], [300, "Unstoppable"],
  [500, "Film Scholar"], [750, "Archivist"], [1000, "The Thousand"],
], (n) => `Watch ${plural(n, "movie")}`);

// ---- Your list ----
ladder("list", "marked", (s) => s.marked, "movies", [
  [1, "Noted"], [10, "Wishlist"], [25, "Big Plans"], [50, "Never Bored"], [100, "Endless Queue"],
  [250, "Collector"], [500, "The Vault"],
], (n) => `Mark ${plural(n, "movie")} to watch`);
ladder("list", "from-list", (s) => s.fromList, "movies", [
  [1, "Follow Through"], [5, "Promise Keeper"], [10, "List Crusher"], [25, "Checked Off"],
  [50, "Backlog Buster"], [100, "Queue Conqueror"], [250, "Clean Slate"],
], (n) => `Watch ${plural(n, "movie")} you'd marked`);

// ---- Rating and reviews ----
ladder("critic", "rated", (s) => s.rated, "ratings", [
  [1, "First Verdict"], [10, "Critic in Training"], [25, "Opinionated"], [50, "Reviewer's Eye"],
  [100, "Seasoned Critic"], [250, "Chief Critic"], [500, "Rating Machine"],
], (n) => `Rate ${plural(n, "movie")}`);
ladder("critic", "reviews", (s) => s.reviews, "reviews", [
  [1, "First Words"], [5, "Storyteller"], [10, "Columnist"], [25, "Essayist"], [50, "Film Writer"], [100, "Published Critic"],
], (n) => `Write ${plural(n, "review")}`);
ladder("critic", "five-stars", (s) => s.fiveStars, "5★ ratings", [[1, "Perfect Score"], [10, "Easy to Please"], [50, "Five-Star Fan"]],
  (n) => `Give ${n === 1 ? "a movie" : `${n} movies`} 5 stars`);
ladder("critic", "half-star", (s) => s.halfStars, "½★ ratings", [[1, "Ouch"]], () => "Give a movie half a star");
ladder("critic", "full-range", (s) => s.ratingValues, "different ratings", [[10, "Full Range"]], () => "Use every rating from ½ to 5 stars");

// ---- Genres: every genre, five steps (fewer where the catalog is small) ----
const GENRE_TITLES = ["Rookie", "Fan", "Buff", "Expert", "Legend"];
const GENRE_GOALS = [5, 10, 25, 50, 100];
const SMALL_GENRES = new Set(["Biography", "Sport"]); // under 100 movies in the catalog
for (const g of GENRES) {
  const slug = g.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const goals = GENRE_GOALS.filter((n) => !(SMALL_GENRES.has(g) && n > 50));
  ladder("genres", `genre-${slug}`, (s) => s.genres[g] || 0, `${g} movies`,
    goals.map((n, i) => [n, `${g} ${GENRE_TITLES[i]}`]), (n) => `Watch ${n} ${g} movies`);
}
ladder("genres", "genres-tried", (s) => s.genresTried, "genres", [[5, "Sampler"], [10, "Genre Hopper"], [15, "Explorer"], [20, "Omnivore"]],
  (n) => `Watch movies from ${n} different genres`);

// ---- Decades ----
const DECADE_GOALS = [[1, "Visitor"], [10, "Regular"], [25, "Local"]];
for (let d = 1920; d <= 2020; d += 10) {
  const name = `${d}s`;
  const goals = d === 1920 ? DECADE_GOALS.slice(0, 2) : DECADE_GOALS; // only 19 movies from the 1920s
  ladder("decades", `decade-${name}`, (s) => s.decades[name] || 0, `${name} movies`,
    goals.map(([n, t]) => [n, `${name} ${t}`]), (n) => `Watch ${n === 1 ? "a movie" : `${n} movies`} from the ${name}`);
}
ladder("decades", "decades-tried", (s) => s.decadesTried, "decades", [[5, "Time Traveller"], [8, "Century Surfer"], [10, "All of Film History"]],
  (n) => `Watch movies from ${n} different decades`);

// ---- Explorer ----
ladder("explorer", "director", (s) => s.topDirector, "by one director", [[3, "Director's Fan"], [5, "Auteur Follower"], [10, "Completionist"]],
  (n) => `Watch ${n} movies by the same director`);
ladder("explorer", "actor", (s) => s.topActor, "with one actor", [[5, "Familiar Face"], [10, "Superfan"], [20, "Number One Fan"]],
  (n) => `Watch ${n} movies with the same actor`);
ladder("explorer", "classics", (s) => s.classics, "pre-1970 movies", [[1, "Old Soul"], [10, "Golden Age"], [25, "Film History"], [50, "Classic Collector"]],
  (n) => `Watch ${n === 1 ? "a movie" : `${n} movies`} made before 1970`);
ladder("explorer", "new", (s) => s.fresh, "new movies", [[5, "Fresh"], [10, "In the Know"], [25, "Opening Weekend"]],
  (n) => `Watch ${n} movies from this year or last`);
ladder("explorer", "epic", (s) => s.epics, "3-hour movies", [[1, "Long Haul"], [5, "Marathoner"], [10, "Endurance"]],
  (n) => `Watch ${n === 1 ? "a movie" : `${n} movies`} 3 hours or longer`);
ladder("explorer", "short", (s) => s.shorts, "short movies", [[10, "Quick Bite"], [25, "Snack Pack"], [50, "Short and Sweet"]],
  (n) => `Watch ${n} movies under 90 minutes`);
ladder("explorer", "hidden-gem", (s) => s.lovedUnknown, "loved unknowns", [[1, "Hidden Gem"], [5, "Gem Hunter"]],
  (n) => `Give 4.5★ or more to ${n === 1 ? "a movie" : `${n} movies`} none of your friends have seen`);

// ---- Habits ----
ladder("habits", "same-day", (s) => s.bestDay, "in one day", [[2, "Double Feature"], [3, "Triple Feature"], [5, "Marathon Day"]],
  (n) => `Watch ${n} movies in one day`);
ladder("habits", "streak", (s) => s.streak, "days in a row", [[3, "On a Roll"], [7, "Week Streak"], [14, "Fortnight"], [30, "Every Single Day"]],
  (n) => `Watch a movie ${n} days in a row`);
ladder("habits", "weekend", (s) => s.weekendDays, "weekend days", [[5, "Weekend Warrior"], [20, "Saturday Night Regular"]],
  (n) => `Watch movies on ${n} different weekend days`);

// ---- Friends and profile ----
ladder("social", "friends", (s) => s.friends, "friends", [[1, "Plus One"], [3, "Movie Crew"], [5, "Squad"], [10, "Film Club"]],
  (n) => `Have ${plural(n, "friend")} on MovieMarkey`);
ladder("social", "match", (s) => s.bestMatch, "% match", [[80, "Same Wavelength"], [90, "Kindred Spirits"]],
  (n) => `Reach a ${n}% taste match with a friend`);
ladder("social", "bio", (s) => s.bio, "", [[1, "About Me"]], () => "Write something about yourself on your Taste page");
ladder("social", "favs", (s) => s.favs, "favourites", [[4, "Favourite Four"]], () => "Pick your four favourite movies");
ladder("social", "showcase", (s) => s.showcase, "equipped", [[1, "Show Off"]], () => "Equip a badge on your Taste page");

// ---- Series finished: one goofy badge per series (logic/series-badges.js) ----
defs.push(...seriesAchievements());

// ---- Certified Original: one special badge, not a ladder, in its own red frame ----
// Hidden from everyone who isn't one (the badge case skips it until it's earned).
defs.push({ id: "certified-original", group: "original", name: "Certified Original", desc: `One of the first ${ORIGINAL_LIMIT} people to join MovieMarkey`,
  goal: 1, metric: (s) => (s.originalNo >= 1 && s.originalNo <= ORIGINAL_LIMIT ? 1 : 0), unit: "", tier: "original", icon: "original", special: true });

export const ACHIEVEMENTS = Object.freeze(defs);
export const ACHIEVEMENT_IDS = new Set(defs.map((d) => d.id));
export const byAchievementId = new Map(defs.map((d) => [d.id, d]));

// ---- The numbers the goals are checked against ----

const dayKey = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

// me: your validated record. reviews: number written. friends: [{ id, entries, match }].
export function achievementStats(me, moviesById, { reviews = 0, friends = [], originalNo = null, now = Date.now() } = {}) {
  const entries = Object.entries(me?.entries || {});
  const watched = entries.filter(([, e]) => e?.s === "watched").map(([id, e]) => ({ id, e, m: moviesById.get(id) }));
  const known = watched.filter((x) => x.m);
  const ratings = watched.map((x) => x.e.r).filter((r) => typeof r === "number");
  const count = (list, keyOf) => {
    const map = {};
    for (const x of list) for (const k of keyOf(x)) if (k) map[k] = (map[k] || 0) + 1;
    return map;
  };
  const genres = count(known, (x) => x.m.genres || []);
  const decades = count(known.filter((x) => x.m.year), (x) => [decadeOf(x.m.year)]);
  const most = (map) => Math.max(0, ...Object.values(map));
  const thisYear = new Date(now).getFullYear();

  // Days you marked something watched (the time on each entry is when it was marked).
  const days = new Map();
  for (const x of watched) if (x.e.at) { const k = dayKey(x.e.at); days.set(k, (days.get(k) || 0) + 1); }
  let streak = 0;
  for (const k of days.keys()) {
    const [y, mo, d] = k.split("-").map(Number);
    const prev = dayKey(new Date(y, mo - 1, d - 1).getTime());
    if (days.has(prev)) continue; // not the start of a run
    let run = 1;
    for (let i = 1; days.has(dayKey(new Date(y, mo - 1, d + i).getTime())); i++) run += 1;
    streak = Math.max(streak, run);
  }
  const weekendDays = [...days.keys()].filter((k) => { const [y, mo, d] = k.split("-").map(Number); const wd = new Date(y, mo - 1, d).getDay(); return wd === 0 || wd === 6; }).length;

  const friendsSeen = new Set(friends.flatMap((f) => Object.entries(f.entries || {}).filter(([, e]) => e?.s === "watched").map(([id]) => id)));
  const profile = me?.profile || {};

  return {
    hours: Math.floor(known.reduce((sum, x) => sum + (x.m.runtime || 0), 0) / 60),
    watched: watched.length,
    marked: entries.filter(([, e]) => e?.s === "want").length + watched.filter((x) => x.e.l).length,
    fromList: watched.filter((x) => x.e.l).length,
    rated: ratings.length,
    reviews,
    fiveStars: ratings.filter((r) => r === 5).length,
    halfStars: ratings.filter((r) => r === 0.5).length,
    ratingValues: new Set(ratings).size,
    genres,
    genresTried: Object.keys(genres).length,
    decades,
    decadesTried: Object.keys(decades).length,
    topDirector: most(count(known, (x) => (x.m.director && x.m.director !== "Unknown" ? [x.m.director] : []))),
    topActor: most(count(known, (x) => (x.m.cast || []).slice(0, 3))),
    classics: known.filter((x) => x.m.year && x.m.year < 1970).length,
    fresh: known.filter((x) => x.m.year && x.m.year >= thisYear - 1).length,
    epics: known.filter((x) => (x.m.runtime || 0) >= 180).length,
    shorts: known.filter((x) => x.m.runtime && x.m.runtime < 90).length,
    lovedUnknown: friends.length ? watched.filter((x) => typeof x.e.r === "number" && x.e.r >= 4.5 && !friendsSeen.has(x.id)).length : 0,
    bestDay: most(Object.fromEntries(days)),
    streak,
    weekendDays,
    friends: friends.length,
    bestMatch: Math.max(0, ...friends.map((f) => f.match?.score ?? 0)),
    bio: profile.bio ? 1 : 0,
    favs: (profile.favs || []).length,
    showcase: (profile.showcase || []).length,
    series: seriesCounts(me?.entries || {}),
    originalNo: Number(originalNo) || 0,
  };
}

// Every achievement with your progress: { ...def, value, done, progress (0..1) }.
export function evaluateAchievements(stats) {
  return ACHIEVEMENTS.map((d) => {
    const value = Math.max(0, Number(d.metric(stats)) || 0);
    return { ...d, value, done: value >= d.goal, progress: Math.min(1, value / d.goal) };
  });
}

// The closest ones you haven't earned yet, for "Up next".
export function upNext(evaluated, n = 4) {
  return evaluated.filter((a) => !a.done && a.value > 0).sort((a, b) => b.progress - a.progress || a.goal - b.goal).slice(0, n);
}

// Which earned ones aren't in your saved badges yet.
export function newlyEarned(evaluated, saved = {}) {
  return evaluated.filter((a) => a.done && !(a.id in saved));
}
