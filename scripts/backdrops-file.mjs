// Big movie art (NOD-560): reads, fills in and writes the 48 backdrop files in
// src/data/backdrops/ (00.json to 47.json): movie id -> TMDB backdrop path, or null when TMDB
// has none. Shared by scripts/tmdb-scores.mjs and scripts/movie-bot.mjs (GitHub Actions with
// the TMDB key). build.mjs publishes them; Home's billboard loads the few it needs.
// One movie per line, in catalog order, so a refresh shows up as a readable change.
//
// If you do this: run it for movies with no TMDB number in src/data/posters.js
// Then this happens: nothing: they're skipped until the scores script finds their number.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { SHARDS, shardOf, isBackdropPath } from "../src/logic/backdrops.js";

const DIR = "src/data/backdrops";
const fileOf = (dir, n) => `${dir}/${String(n).padStart(2, "0")}.json`;

// Every saved backdrop: { id: path or null }. A missing or broken file counts as empty.
export async function readBackdrops(dir = DIR) {
  const all = {};
  for (let n = 0; n < SHARDS; n++) {
    try {
      Object.assign(all, JSON.parse(await readFile(fileOf(dir, n), "utf8")));
    } catch {
      // not written yet: those movies are fetched again
    }
  }
  return all;
}

// One TMDB answer's backdrop, as it's saved: the path, or null for "TMDB has none".
export const backdropEntry = (raw) => (isBackdropPath(raw?.backdrop_path) ? raw.backdrop_path : null);

// Asks TMDB for every movie that has a TMDB number but no saved backdrop yet, 8 at a time.
//   tmdb  (path) => TMDB's answer (the caller's fetch, with its key and retries)
// A movie whose lookup failed stays missing, so the next run tries it again.
export async function fillBackdrops(catalog, posters, backdrops, tmdb, atOnce = 8) {
  const todo = catalog.filter((m) => !(m.id in backdrops) && posters[m.id]?.[1] > 0);
  let failed = 0;
  for (let i = 0; i < todo.length; i += atOnce) {
    await Promise.all(todo.slice(i, i + atOnce).map(async (m) => {
      try {
        backdrops[m.id] = backdropEntry(await tmdb(`/movie/${posters[m.id][1]}`));
      } catch {
        failed += 1;
      }
    }));
  }
  return { asked: todo.length, failed };
}

// Writes all 48 files (movies no longer in the catalog drop out). Returns how many movies have a picture.
export async function writeBackdrops(catalog, backdrops, dir = DIR) {
  const files = Array.from({ length: SHARDS }, () => []);
  for (const m of catalog) if (m.id in backdrops) files[shardOf(m.id)].push(`${JSON.stringify(m.id)}:${JSON.stringify(backdrops[m.id])}`);
  await mkdir(dir, { recursive: true });
  for (let n = 0; n < SHARDS; n++) await writeFile(fileOf(dir, n), files[n].length ? `{\n${files[n].join(",\n")}\n}\n` : "{}\n");
  return catalog.filter((m) => isBackdropPath(backdrops[m.id])).length;
}
