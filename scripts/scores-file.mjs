// Writes src/data/scores.js. Shared by scripts/tmdb-scores.mjs and scripts/movie-bot.mjs.
// Catalog order, one movie per line: a refresh then shows up as a readable change.
import { writeFile } from "node:fs/promises";

export async function writeScores(catalog, scores) {
  const lines = catalog.filter((m) => scores[m.id]).map((m) => `  ${JSON.stringify(m.id)}: ${JSON.stringify(scores[m.id])},`);
  await writeFile("src/data/scores.js",
    `// TMDB's score for each built-in movie: id -> [average x 10, number of votes].\n` +
    `// [78, 2100] means 7.8 out of 10 from about 2,100 votes. Votes are rounded to 2 digits.\n` +
    `// MADE BY scripts/tmdb-scores.mjs (GitHub Action "TMDB scores"). Don't edit by hand.\n` +
    `// Used by src/logic/for-you/quality.js. Movies missing here count as average.\n` +
    `export const SCORES = {\n${lines.join("\n")}\n};\n`);
  return lines.length;
}
