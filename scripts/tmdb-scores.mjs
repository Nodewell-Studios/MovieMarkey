// Fetches TMDB's average score and vote count for every built-in movie and writes them to
// src/data/scores.js, its poster to src/data/posters.js (NOD-501) and its wide backdrop
// picture to src/data/backdrops/ (NOD-560). Run by the GitHub Action .github/workflows/tmdb-scores.yml, which has
// the TMDB key as a GitHub secret (TMDB_TOKEN). The key never goes in the repo.
//
//   node scripts/tmdb-scores.mjs          only movies that have no score yet (after a new wave)
//   node scripts/tmdb-scores.mjs --all    every movie again (scores drift slowly; once a year is plenty)
//
// It finds each movie the same way catalog-fill does (src/shared/tmdb.js): search title + year,
// then keep the first of the top 3 matches whose director matches ours.
//
// If you do this: run it without TMDB_TOKEN set
// Then this happens: it stops straight away and changes nothing.
import { CATALOG } from "../src/data/movies.js";
import { SCORES } from "../src/data/scores.js";
import { POSTERS } from "../src/data/posters.js";
import { candidates, sameDirector } from "../src/shared/tmdb.js";
import { packScore } from "../src/logic/for-you/quality.js";
import { writeScores } from "./scores-file.mjs";
import { writePosters, posterEntry } from "./posters-file.mjs";
import { readBackdrops, fillBackdrops, writeBackdrops, backdropEntry } from "./backdrops-file.mjs";

const TOKEN = process.env.TMDB_TOKEN;
if (!TOKEN) {
  console.log("TMDB_TOKEN is not set, so nothing was fetched.");
  process.exit(0);
}
const ALL = process.argv.includes("--all");
const AT_ONCE = 8; // TMDB allows about 40 requests a second; 8 at a time stays well under

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function tmdb(path, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` }, redirect: "error" });
    if (res.ok) return res.json();
    // Too many requests or a hiccup: wait and try again, a few times.
    if ((res.status === 429 || res.status >= 500) && attempt < 5) { await wait(1000 * 2 ** attempt); continue; }
    throw new Error(`TMDB ${res.status} for ${path}`);
  }
}

async function scoreOf(m) {
  const search = (withYear) => tmdb("/search/movie", { query: m.title, include_adult: "false", ...(withYear && m.year ? { year: String(m.year) } : {}) });
  let options = candidates(await search(true), m.year);
  if (!options.length) options = candidates(await search(false), m.year);
  let pick = null;
  for (const o of options) {
    const raw = await tmdb(`/movie/${o.tmdbId}`, { append_to_response: "credits" });
    const director = (raw.credits?.crew || []).find((c) => c?.job === "Director")?.name;
    if (!pick) pick = raw;
    if (!m.director || sameDirector(director, m.director)) { pick = raw; break; }
  }
  // The poster and backdrop come from the same TMDB answer (no extra requests).
  return pick ? { score: packScore(pick.vote_average, pick.vote_count), poster: posterEntry(pick.poster_path, pick.id), backdrop: backdropEntry(pick) } : null;
}

const out = { ...SCORES };
const posters = { ...POSTERS };
const backdrops = await readBackdrops();
const todo = CATALOG.filter((m) => ALL || !(m.id in SCORES) || !(m.id in POSTERS));
console.log(`${ALL ? "Refreshing every movie" : "Only movies with no score or poster yet"}: ${todo.length} of ${CATALOG.length} to fetch.`);
let done = 0, missed = 0, failed = 0;
for (let i = 0; i < todo.length; i += AT_ONCE) {
  await Promise.all(todo.slice(i, i + AT_ONCE).map(async (m) => {
    try {
      const s = await scoreOf(m);
      // A movie fetched only for its poster keeps the score it has.
      if (s) { if (s.score && (ALL || !(m.id in SCORES))) out[m.id] = s.score; posters[m.id] = s.poster; backdrops[m.id] = s.backdrop; done += 1; }
      else { posters[m.id] = posterEntry(null, 0); missed += 1; }
    } catch (e) {
      failed += 1;
      if (failed <= 5) console.log(`${m.id}: ${e.message}`);
    }
  }));
  if ((i / AT_ONCE) % 100 === 0) console.log(`...${i + AT_ONCE} looked at`);
}

// Backdrops for the rest: one request each by TMDB number (no search), only for movies that
// don't have one saved yet. The first run fills the whole catalog (~10,000, a few minutes).
const art = await fillBackdrops(CATALOG, posters, backdrops, tmdb, AT_ONCE);
const savedArt = await writeBackdrops(CATALOG, backdrops);
console.log(`Backdrops: asked ${art.asked}, failed ${art.failed}. ${savedArt} movies have one in src/data/backdrops/.`);

const saved = await writeScores(CATALOG, out);
const savedPosters = await writePosters(CATALOG, posters);
console.log(`${savedPosters} movies in src/data/posters.js.`);
console.log(`Scored ${done}, not found ${missed}, failed ${failed}. ${saved} movies in src/data/scores.js.`);
if (failed > todo.length / 10) process.exit(1); // something is wrong (bad key?): don't publish a half list
