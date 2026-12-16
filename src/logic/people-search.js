// People in Search: type a name ("Nolan", "Keanu Reeves") and get a row of that person's
// movies, without opening the Filters panel. Pure functions, tested in
// tests/tabs/people-search.test.js. Uses only the catalog's own cast and director names:
// nothing is stored, and no AI is involved.
const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const MIN_LETTERS = 3;   // shorter than this and half the catalog would "match"
const MAX_PEOPLE = 2;    // rows shown at once, so title results stay near the top
const SECOND_ROW_MOVIES = 5;     // movies a second person needs to get a row too
const HALF_NAME_LETTERS = 4;    // a half-typed name ("nola") needs this many letters
const NOT_NAMES = new Set(["the", "and"]); // words in movie titles far more than in names

// "Joel Coen & Ethan Coen" is two directors (the same split the Filters panel uses).
const directorsOf = (m) => String(m.director || "").split(/\s*(?:&|,| and )\s*/).filter((d) => d && d !== "Unknown");

// Everyone in the catalog with the movies they directed and acted in.
// Built once per movie list (thousands of names), then reused for every letter typed.
//
// If you do this: build it again on each keystroke
// Then this happens: every letter walks ~10,000 movies twice, and typing feels sticky.
const cache = new WeakMap();
function everyone(movies) {
  if (cache.has(movies)) return cache.get(movies);
  const byName = new Map();
  const person = (name) => {
    const key = norm(name);
    if (!byName.has(key)) byName.set(key, { name, key, words: key.split(/[\s.-]+/).filter(Boolean), directed: [], acted: [] });
    return byName.get(key);
  };
  for (const m of movies) {
    for (const d of new Set(directorsOf(m))) person(d).directed.push(m);
    for (const c of new Set(m.cast || [])) if (c && c !== "Unknown") person(c).acted.push(m);
  }
  const list = [...byName.values()];
  cache.set(movies, list);
  return list;
}

// How well a typed text fits a name: 3 the whole name, 2 whole words of it ("nolan"),
// 1 the start of its words ("nol", "tom ha"), 0 no fit.
function fit(p, q, tokens) {
  if (p.key === q) return 3;
  if (!tokens.every((t) => p.words.some((w) => w.startsWith(t)))) return 0;
  return tokens.every((t) => p.words.includes(t)) ? 2 : 1;
}

// The people a search text points at, best first, each with their movies (newest first).
//   role    "director": the row says "Movies by …"; "actor": "Movies with …"
//   movies  everything of theirs in the catalog, directed and acted
// A person needs 2 movies to get a row, unless you typed their whole name.
export function findPeople(movies, query, max = MAX_PEOPLE) {
  const q = norm(query);
  if (q.length < MIN_LETTERS) return [];
  const tokens = q.split(/[\s.-]+/).filter(Boolean);
  if (tokens.every((t) => NOT_NAMES.has(t))) return [];
  let hits = [];
  for (const p of everyone(movies)) {
    const score = fit(p, q, tokens);
    if (!score) continue;
    const all = [...new Set([...p.directed, ...p.acted])];
    if (all.length < 2 && score < 3) continue;
    hits.push({ p, score, all });
  }
  // A finished name wins. A half-typed one ("nola", "tom ha") gets 1 row, and only when
  // nobody's finished name fits.
  //
  // If you do this: give half-typed names rows as freely as finished ones
  // Then this happens: typing the movie "Heat" puts Heath Ledger and Heather Graham rows
  // above the movie you wanted.
  const whole = hits.filter((h) => h.score >= 2);
  if (whole.length) hits = whole;
  else {
    if (q.length < HALF_NAME_LETTERS) return [];
    max = Math.min(max, 1);
  }
  hits.sort((a, b) => b.score - a.score || b.all.length - a.all.length || a.p.name.localeCompare(b.p.name));
  // The best fit always shows. A second person needs 5 movies (or their whole name typed),
  // so a small name that shares a word doesn't push the title results down the page.
  hits = hits.filter((h, i) => i === 0 || h.score === 3 || h.all.length >= SECOND_ROW_MOVIES);
  return hits.slice(0, max).map(({ p, all }) => ({
    name: p.name,
    role: p.directed.length >= p.acted.length ? "director" : "actor",
    movies: all.sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title)),
  }));
}
