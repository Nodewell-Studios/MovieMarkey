// The movie bot (NOD-499): finds well-known movies on TMDB that MovieMarkey doesn't have yet,
// newest first, and adds them as a normal wave. No AI anywhere: it reads TMDB's free API and
// follows the rules in src/logic/tmdb-wave.js.
//
//   npm run movies:bot              adds up to 300 movies (a new wave + their scores)
//   npm run movies:bot -- --look    only lists what it would add, changes nothing
//
// It runs by itself once a month as the GitHub Action "Movie bot", which has the TMDB key
// as a secret. To run it on a computer, set TMDB_TOKEN first. The key never goes in the repo.
//
// If you do this: run it without TMDB_TOKEN set
// Then this happens: it stops straight away and changes nothing.
import { writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { CATALOG } from "../src/data/movies.js";
import { SCORES } from "../src/data/scores.js";
import { checkWave, findDuplicate } from "../src/logic/movie-check.js";
import { makeMovieId } from "../src/logic/catalog.js";
import { packScore } from "../src/logic/for-you/quality.js";
import { floorFor, waveEntry, sameFilmByDirector, MAX_PER_RUN, MAX_CATALOG } from "../src/logic/tmdb-wave.js";
import { writeScores } from "./scores-file.mjs";
import { POSTERS } from "../src/data/posters.js";
import { writePosters, posterEntry } from "./posters-file.mjs";
import { readBackdrops, fillBackdrops, writeBackdrops } from "./backdrops-file.mjs";

const TOKEN = process.env.TMDB_TOKEN;
if (!TOKEN) {
  console.log("TMDB_TOKEN is not set, so nothing was fetched.");
  process.exit(0);
}
const LOOK = process.argv.includes("--look");
const room = Math.min(MAX_PER_RUN, MAX_CATALOG - CATALOG.length);
if (room <= 0) {
  console.log(`The catalog is at its limit (${MAX_CATALOG.toLocaleString()} movies), so nothing was added.`);
  process.exit(0);
}

const AT_ONCE = 8; // TMDB allows about 40 requests a second; 8 at a time stays well under
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function tmdb(path, params = {}) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` }, redirect: "error" });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) { await wait(1000 * 2 ** attempt); continue; }
    throw new Error(`TMDB ${res.status} for ${path}`);
  }
}

// 1. The list: every year from now back to 1920, most-voted first, above that year's vote floor.
// (TMDB's lists stop at 500 pages, so asking year by year reaches past the top 10,000.)
const today = new Date();
const thisYear = today.getFullYear();
const leads = [];
for (let year = thisYear; year >= 1920 && leads.length < room * 3; year--) {
  for (let page = 1; page <= 500; page++) {
    const list = await tmdb("/discover/movie", {
      language: "en-US", sort_by: "vote_count.desc", include_adult: "false", include_video: "false",
      primary_release_year: String(year), "vote_count.gte": String(floorFor(year, thisYear)),
      "with_runtime.gte": "40", page: String(page),
    });
    for (const r of list?.results ?? []) {
      if (!Number.isInteger(r?.id) || r.adult || typeof r.title !== "string") continue;
      const y = Number.parseInt(String(r.release_date ?? "").slice(0, 4), 10) || year;
      // Quick title check now, so only movies we might not have get the slower detail lookup.
      if (findDuplicate({ id: makeMovieId(r.title, y), title: r.title, year: y }, CATALOG)) continue;
      leads.push(r.id);
    }
    if (page >= (list?.total_pages ?? 0)) break;
  }
}
console.log(`${leads.length} movies on TMDB look new to MovieMarkey (room for ${room} this run).`);

// 2. Details for each lead: genres, director, cast, runtime, US rating.
const entries = [];
for (let i = 0; i < leads.length; i += AT_ONCE) {
  const got = await Promise.all(leads.slice(i, i + AT_ONCE).map(async (id) => {
    try { return waveEntry(await tmdb(`/movie/${id}`, { language: "en-US", append_to_response: "credits,release_dates,keywords" }), today); }
    catch (e) { console.log(`TMDB movie ${id}: ${e.message}`); return null; }
  }));
  for (const e of got) if (e && !sameFilmByDirector(e, CATALOG)) entries.push(e);
}

// 3. The usual checker: complete details, known genres, no duplicates (in the catalog or the wave).
const report = checkWave(entries, CATALOG);
for (const p of report.problems) console.log(`skipped ${p.title}: ${p.errors.join(" ")}`);
// First entry wins: if two TMDB films share a title and year, the checker kept the first one,
// so its TMDB id and score must be the ones saved.
const byId = new Map();
for (const e of entries) if (!byId.has(makeMovieId(e.title, e.year))) byId.set(makeMovieId(e.title, e.year), e);
// Best known first, so when there's only room for some, the ones people have heard of win.
const chosen = report.ok.map(({ movie }) => movie)
  .sort((a, b) => byId.get(b.id).votes - byId.get(a.id).votes)
  .slice(0, room);
console.log(`\n${chosen.length} movies to add:`);
for (const m of chosen) console.log(`  ${m.title} (${m.year}), ${byId.get(m.id).votes.toLocaleString()} votes`);
if (!chosen.length || LOOK) {
  console.log(LOOK ? "\nLook only: nothing was changed." : "\nNothing new to add.");
  process.exit(0);
}

// 4. Save it as a wave (waves/*.json + src/data/waves/), the same way a hand-made wave is added.
const stamp = today.toISOString().slice(0, 10);
const file = `waves/bot-${stamp}.json`;
await mkdir("waves", { recursive: true });
await writeFile(file, `${JSON.stringify(chosen.map(({ id, ...m }) => ({ ...m, tmdbId: byId.get(id).tmdbId })), null, 2)}\n`);
execFileSync(process.execPath, ["scripts/add-wave.mjs", "add", file], { stdio: "inherit" });

// 5. Their TMDB scores, so For You and Hidden gems can use them straight away.
const scores = { ...SCORES };
for (const m of chosen) {
  const s = packScore(byId.get(m.id).score, byId.get(m.id).votes);
  if (s) scores[m.id] = s;
}
const n = await writeScores([...CATALOG, ...chosen], scores);
console.log(`Saved scores: ${n} movies in src/data/scores.js.`);
// 6. Their posters, packed into the website's movie file (NOD-501).
const posters = { ...POSTERS };
for (const m of chosen) posters[m.id] = posterEntry(byId.get(m.id).posterPath, byId.get(m.id).tmdbId);
await writePosters([...CATALOG, ...chosen], posters);
// 7. Their wide backdrop pictures, for Home's billboard (NOD-560): one TMDB request each.
const backdrops = await readBackdrops();
await fillBackdrops([...CATALOG, ...chosen], posters, backdrops, tmdb, AT_ONCE);
await writeBackdrops([...CATALOG, ...chosen], backdrops);
