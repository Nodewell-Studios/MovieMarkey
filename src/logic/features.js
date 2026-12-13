// The list of MovieMarkey's "extra" features, in one place (NOD-464), so the tile shelves on
// Home and Taste and the feature tiles in Search all agree on names and where each one lives.
//   `to`     where a tap goes: an address ("#tiers"), or an action word the shelves understand
//   `need`   how many Watched movies unlock it (0 = always there)
//   `shared` true when it only exists for signed-in people (friends features)
//   `words`  extra things people type when they look for it
// Pure data and two small functions: nothing here touches the page.
export const FEATURES = [
  { id: "swipe", name: "Swipe mode", sub: "Pass or Mark, one poster at a time", to: "#swipe", need: 0, words: "swipe tinder cards decide pass" },
  { id: "game", name: "Guess the movie", sub: "A new puzzle every day", to: "#game", need: 0, words: "game daily puzzle wordle guess play" },
  { id: "tonight", name: "Pick for tonight", sub: "One movie that fits your evening", to: "tonight", need: 0, words: "tonight pick decide what to watch" },
  { id: "bracket", name: "Bracket", sub: "Your Marked movies fight it out", to: "bracket", need: 0, words: "bracket tournament versus battle" },
  { id: "marathon", name: "Marathon planner", sub: "Plan a series night by night", to: "#marathon", need: 0, words: "marathon plan binge schedule" },
  { id: "series", name: "Series", sub: "Franchises, checked off in order", to: "#series", need: 0, words: "series franchise saga collection trilogy" },
  { id: "tiers", name: "Tier list", sub: "Rank what you watched, S to D", to: "#tiers", need: 3, words: "tier list rank ranking s tier" },
  { id: "stats", name: "Stats", sub: "Your hours, months and genres in charts", to: "#stats", need: 0, words: "stats statistics charts calendar hours" },
  { id: "share", name: "Share card", sub: "A picture of your taste to send", to: "#share", need: 3, words: "share card picture image instagram story" },
  { id: "diary", name: "Diary", sub: "Every watch, month by month", to: "#diary", need: 1, words: "diary log journal rewatch history" },
  { id: "lists", name: "Your lists", sub: "Make lists like Best heists", to: "scroll:.lst-shelf", need: 0, shared: true, words: "lists custom collection" },
  { id: "badges", name: "Badge case", sub: "Badges you have earned", to: "badges", need: 0, words: "badges achievements awards trophies" },
  { id: "challenges", name: "Challenges", sub: "Race friends to a goal", to: "#challenges", need: 0, shared: true, words: "challenge leaderboard compete race" },
];

export const featureById = (id) => FEATURES.find((f) => f.id === id);

// off: ids switched off for this person (a feature flag that is not on). "on" (open it), "locked" (say how to unlock), or "off" (leave it out: not for this person).
export function featureState(f, { watched = 0, shared = false, off = [] } = {}) {
  if ((f.shared && !shared) || off.includes(f.id)) return "off";
  return watched >= f.need ? "on" : "locked";
}

export const lockText = (f) => `Watch ${f.need} movie${f.need === 1 ? "" : "s"} to unlock`;

// Search: features whose name or words start with what was typed. 2 letters at least, so
// typing "t" doesn't bury the movies. Names first, then words.
export function findFeatures(q, list = FEATURES) {
  const s = String(q || "").trim().toLowerCase();
  if (s.length < 3) return [];
  const hit = (f) => f.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(s)) || f.name.toLowerCase().startsWith(s);
  const word = (f) => f.words.split(/\s+/).some((w) => w.startsWith(s));
  return [...list.filter(hit), ...list.filter((f) => !hit(f) && word(f))].slice(0, 3);
}
