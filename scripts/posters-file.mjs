// Writes src/data/posters.js: each built-in movie's TMDB poster path and TMDB number.
// Shared by scripts/tmdb-scores.mjs and scripts/movie-bot.mjs. build.mjs packs it into the
// website's movie file, so opening the app no longer downloads the posters table (NOD-501).
// Catalog order, one movie per line: a refresh then shows up as a readable change.
import { writeFile } from "node:fs/promises";

const PATH = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/;

// One movie's line: [path or null, TMDB number or 0]. null = TMDB has no poster for it.
export function posterEntry(path, tmdbId) {
  return [typeof path === "string" && PATH.test(path) ? path : null, Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : 0];
}

export async function writePosters(catalog, posters) {
  const lines = catalog.filter((m) => posters[m.id]).map((m) => `  ${JSON.stringify(m.id)}: ${JSON.stringify(posters[m.id])},`);
  await writeFile("src/data/posters.js",
    `// Each built-in movie's TMDB poster: id -> [poster path or null, TMDB number or 0].\n` +
    `// MADE BY scripts/tmdb-scores.mjs (GitHub Action "TMDB scores") and the movie bot. Don't edit by hand.\n` +
    `// build.mjs packs these into the website's movie file (src/data/pack.js). Movies missing\n` +
    `// here get their poster from the movies server function the first time they're on screen.\n` +
    `export const POSTERS = {\n${lines.join("\n")}\n};\n`);
  return lines.length;
}
