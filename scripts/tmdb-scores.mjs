// Fetches TMDB's average score and vote count for every built-in movie and writes them to
// src/data/scores.js. Run by the GitHub Action .github/workflows/tmdb-scores.yml, which has
// the TMDB key as a GitHub secret (TMDB_TOKEN). The key never goes in the repo.
//
//   node scripts/tmdb-scores.mjs          only movies that have no score yet (after a new wave)
//   node scripts/tmdb-scores.mjs --all    every movie again (scores drift slowly; once a year is plenty)
//
// It finds each movie the same way catalog-fill does (src/v2/tmdb.js): search title + year,
// then keep the first of the top 3 matches whose director matches ours.
//
// If you do this: run it without TMDB_TOKEN set
// Then this happens: it stops straight away and changes nothing.
import { writeFile } from "node:fs/promises";
import { CATALOG } from "../src/data/movies.js";
import { SCORES } from "../src/data/scores.js";
import { candidates, sameDirector } from "../src/v2/tmdb.js";
import { packScore } from "../src/logic/quality.js";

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
  return pick ? packScore(pick.vote_average, pick.vote_count) : null;
}

const out = { ...SCORES };
const todo = CATALOG.filter((m) => ALL || !(m.id in SCORES));
console.log(`${ALL ? "Refreshing every movie" : "Only movies with no score yet"}: ${todo.length} of ${CATALOG.length} to fetch.`);
let done = 0, missed = 0, failed = 0;
for (let i = 0; i < todo.length; i += AT_ONCE) {
  await Promise.all(todo.slice(i, i + AT_ONCE).map(async (m) => {
    try {
      const s = await scoreOf(m);
      if (s) { out[m.id] = s; done += 1; } else missed += 1;
    } catch (e) {
      failed += 1;
      if (failed <= 5) console.log(`${m.id}: ${e.message}`);
    }
  }));
  if ((i / AT_ONCE) % 100 === 0) console.log(`...${i + AT_ONCE} looked at`);
}

// Catalog order, one movie per line: a refresh then shows up as a readable change.
const lines = CATALOG.filter((m) => out[m.id]).map((m) => `  ${JSON.stringify(m.id)}: ${JSON.stringify(out[m.id])},`);
await writeFile("src/data/scores.js",
  `// TMDB's score for each built-in movie: id -> [average x 10, number of votes].\n` +
  `// [78, 2100] means 7.8 out of 10 from about 2,100 votes. Votes are rounded to 2 digits.\n` +
  `// MADE BY scripts/tmdb-scores.mjs (GitHub Action "TMDB scores"). Don't edit by hand.\n` +
  `// Used by src/logic/quality.js. Movies missing here count as average.\n` +
  `export const SCORES = {\n${lines.join("\n")}\n};\n`);
console.log(`Scored ${done}, not found ${missed}, failed ${failed}. ${lines.length} movies in src/data/scores.js.`);
if (failed > todo.length / 10) process.exit(1); // something is wrong (bad key?): don't publish a half list
