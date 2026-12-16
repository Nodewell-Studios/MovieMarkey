// Copies the shared logic the server functions need into supabase/functions/_shared,
// keeping the same folder layout so relative imports still work.
// Run with: npm run functions:shared   (before deploying a function)
// With --copy-only it only makes the copies (npm run check:functions needs them to type check);
// it leaves the two made files below alone, since changing them means deploying again.
import { cp, rm, mkdir, writeFile } from "node:fs/promises";

const FILES = [
  "src/data/genres.js",
  "src/data/movie-id.js",
  "src/logic/catalog.js",
  "src/logic/validate.js",
  "src/logic/limits.js",
  "src/logic/commas.js",
  "src/shared/tmdb.js",
  "src/shared/triggers.js",
  "src/shared/push-server.js",
  "src/shared/two-step.js",
  "src/shared/rate.js",
];
const OUT = "supabase/functions/_shared";

await rm(OUT, { recursive: true, force: true });
for (const f of FILES) {
  const dest = `${OUT}/${f}`.replace(/\/$/, "");
  await mkdir(dest.slice(0, dest.lastIndexOf("/")), { recursive: true });
  await cp(f, dest, { recursive: f.endsWith("/") });
}
console.log(`Copied ${FILES.length} files to ${OUT}`);
if (process.argv.includes("--copy-only")) process.exit(0);

// The catalog-fill function needs each movie's id, title and year to search TMDB, and the
// director to check it found the right movie. Nothing else.
const { CATALOG } = await import("../src/data/movies.js");
const list = CATALOG.map((m) => [m.id, m.title, m.year, m.director]);
await writeFile("supabase/functions/catalog-fill/catalog.js",
  `// MADE BY scripts/sync-shared.mjs from src/data/movies.js. Don't edit: run npm run functions:shared.\n` +
  `// [id, title, year, director] for every built-in movie.\nexport const CATALOG = ${JSON.stringify(list)}.map(([id, title, year, director]) => ({ id, title, year, director }));\n`);
console.log(`Wrote ${list.length} movies to supabase/functions/catalog-fill/catalog.js`);

// The tv function (Roku app) runs the website's picking logic, bundled into one file.
// The movie list itself isn't in it: the function reads catalog.json from the website.
const { build } = await import("esbuild");
await build({
  entryPoints: ["src/tv/tv-home.js"],
  bundle: true, format: "esm", target: "es2022", minify: true, legalComments: "none", charset: "ascii", pure: ["P"],
  outfile: "supabase/functions/tv/logic.js",
  banner: { js: "// MADE BY scripts/sync-shared.mjs from src/tv/tv-home.js. Don't edit: run npm run functions:shared." },
});
console.log("Bundled supabase/functions/tv/logic.js");
