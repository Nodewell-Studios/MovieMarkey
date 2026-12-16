// WATCHED SERIES badges (NOD-449): finish every movie in a series and you earn a goofy
// badge for it, like "Reviewer of Ogre Layers" for Shrek. They're ordinary achievements
// (logic/achievements.js adds them to its list), so they save in your badges, show in
// the badge case, and you can equip them on your Taste page like any other.
//
// Badge ids are "series-" + the series id. Never rename a series id in data/franchises.js
// once people can have finished it, or they lose that badge.
//
// If you do this: give a series a name here that isn't in data/franchises.js
// Then this happens: tests/logic/series-badges.test.js fails, so a typo can't hide a name.
import { FRANCHISES } from "../data/franchises.js";

// Hand-made names for the best-known series. Everything else gets a fallback below.
export const SERIES_NAMES = {
  "shrek": "Reviewer of Ogre Layers",
  "marvel-cinematic-universe": "Snap-Proof Completionist",
  "star-wars": "Jedi Master of the Binge",
  "wizarding-world": "Half-Blood Binge Prince",
  "middle-earth": "One Couch to Rule Them All",
  "james-bond": "Licence to Binge",
  "fast-and-furious": "Honorary Member of the Family",
  "mission-impossible": "Mission: Accomplished",
  "jurassic-park": "Life, Uh, Found a Way",
  "indiana-jones": "Raider of the Lost Remote",
  "toy-story": "To Infinity and Beyond the Credits",
  "cars": "Ka-Chow Connoisseur",
  "the-incredibles": "Super (and Seated)",
  "finding-nemo": "Just Kept Swimming",
  "despicable-me": "Supreme Minion Overlord",
  "how-to-train-your-dragon": "Dragon Whisperer, First Class",
  "kung-fu-panda": "Dragon Warrior of the Sofa",
  "ice-age": "Defrosted Sloth Scholar",
  "madagascar": "Liked to Move It, Move It",
  "frozen": "Let It Go (Twice)",
  "hotel-transylvania": "Permanent Guest of the Hotel",
  "the-lego-movie": "Everything Is Awesome, Certified",
  "spider-verse": "Took the Leap of Faith",
  "paddington": "Marmalade Sandwich Diplomat",
  "the-matrix": "Took Every Red Pill",
  "terminator": "Came Back. Every. Time.",
  "alien": "Chestburster Survivor",
  "predator": "Least Favourite Prey",
  "back-to-the-future": "1.21 Gigawatt Completionist",
  "the-godfather": "Don of the Sofa",
  "rocky": "Went the Distance",
  "die-hard": "Yippee-Ki-Yay Completionist",
  "mad-max": "Shiny and Chrome",
  "john-wick": "Excommunicado Expert",
  "the-hunger-games": "Victor of the Binge Games",
  "twilight": "Sparkles in Sunlight",
  "pirates-of-the-caribbean": "Savvy Captain of the Couch",
  "transformers": "More Than Meets the Eye-Strain",
  "x-men": "Mutant Binge Powers",
  "the-dark-knight": "The Hero the Couch Deserves",
  "star-trek": "Boldly Binged",
  "jaws": "Needed a Bigger Couch",
  "ghostbusters": "Ain't Afraid of No Sequel",
  "home-alone": "Keep the Change, Ya Filthy Completionist",
  "men-in-black": "Neuralyzer-Proof Memory",
  "the-hangover": "Remembers All of It, Somehow",
  "austin-powers": "Groovy Completionist, Baby",
  "jumanji": "Escaped the Jungle",
  "the-karate-kid": "Waxed On, Waxed Off",
  "top-gun": "Felt the Need for Sequels",
  "dune": "The Spice Must Flow",
  "avatar": "I See You (All of It)",
  "monsterverse": "King of the Monster Marathon",
  "scream": "Knows the Rules of Sequels",
  "the-conjuring": "Certified Haunted Couch",
  "saw": "Played Every Game",
  "halloween": "Survived Every Halloween",
  "kill-bill": "Settled the Score, Both Volumes",
  "knives-out": "A Donut Hole in a Donut's Hole",
  "bourne": "Remembered Who You Are",
  "narnia": "Wardrobe Regular",
  "mamma-mia": "Here We Go Again, Again",
  "the-mummy": "Wrapped It All Up",
  "night-at-the-museum": "Museum Night Shift Veteran",
  "pitch-perfect": "Aca-Completionist",
  "sonic": "Gotta Binge Fast",
};

// The fallback, picked by the series' id so it's always the same name for the same series.
// short: the series name without its brackets or subtitle ("Superman (1978 to 2006)" -> "Superman").
const FALLBACKS = [
  (short) => `Grand Wizard of ${short}`,
  (short) => `Professor of ${short} Studies`,
  (short) => `${short} Survivor`,
  (short) => `Undisputed ${short} Scholar`,
  (short) => `${short} Lifer`,
  (short) => `Certified ${short} Completionist`,
];
const shortName = (name) => String(name).replace(/\s*\(.*?\)\s*/g, " ").split(":")[0].trim() || name;
function hash(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function seriesBadgeName(f) {
  return SERIES_NAMES[f.id] || FALLBACKS[hash(f.id) % FALLBACKS.length](shortName(f.name));
}

export const seriesBadgeId = (seriesId) => `series-${seriesId}`;

// How many of each series you've watched: { seriesId: n }. Only series you've started.
export function seriesCounts(entries = {}, franchises = FRANCHISES) {
  const out = {};
  for (const f of franchises) {
    const n = f.movies.reduce((s, id) => s + (entries[id]?.s === "watched" ? 1 : 0), 0);
    if (n) out[f.id] = n;
  }
  return out;
}

// When you watched the last movie you've watched in a series (0 if none).
export function lastWatchedAt(seriesId, entries = {}, franchises = FRANCHISES) {
  const f = franchises.find((x) => x.id === seriesId);
  return f ? f.movies.reduce((t, id) => (entries[id]?.s === "watched" ? Math.max(t, entries[id].at || 0) : t), 0) : 0;
}

// One achievement per series, in the shape logic/achievements.js uses.
// Bigger series earn a shinier medal, but every one of them gets the gold star.
export function seriesAchievements(franchises = FRANCHISES) {
  return franchises.map((f) => {
    const goal = f.movies.length;
    return {
      id: seriesBadgeId(f.id),
      group: "series",
      name: seriesBadgeName(f),
      desc: `Watch all ${goal} movies in ${f.name}`,
      goal,
      metric: (s) => s.series?.[f.id] || 0,
      unit: `${f.name} movies`,
      tier: goal >= 15 ? "diamond" : goal >= 8 ? "platinum" : "gold",
      series: f.id,
    };
  });
}
