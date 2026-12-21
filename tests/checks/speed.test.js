// Speed on old phones (an iPhone 8 Plus is the yardstick). The website used to be one
// 3.4 MB page with every movie baked in; now the page is small, the code and the movies are
// separate files the phone keeps (build.mjs, site/sw.js), and the fonts are our own.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { CATALOG } from "../../src/data/movies.js";
import { packCatalog, unpackCatalog } from "../../src/data/pack.js";

const read = (f, enc = "utf8") => readFile(new URL(`../../${f}`, import.meta.url), enc);
const gzKB = (text) => Math.round(gzipSync(text, { level: 6 }).length / 1024);

test("the packed movie file unpacks to exactly the same movies", () => {
  const back = unpackCatalog(JSON.parse(JSON.stringify(packCatalog(CATALOG))));
  assert.equal(back.length, CATALOG.length);
  for (let i = 0; i < CATALOG.length; i++) assert.deepEqual(back[i], CATALOG[i], CATALOG[i].id);
});

test("posters ride along in the movie file and come back out (NOD-501)", () => {
  const two = CATALOG.slice(0, 3);
  const posters = { [two[0].id]: ["/abc.jpg", 949], [two[1].id]: [null, 12], [two[2].id]: ["/x_Y-1.png", 5] };
  const into = { posters: {}, tmdbIds: {} };
  const back = unpackCatalog(JSON.parse(JSON.stringify(packCatalog(two, posters))), into);
  for (let i = 0; i < two.length; i++) assert.deepEqual(back[i], two[i]); // the movies themselves don't change
  assert.deepEqual(into, { posters: { [two[0].id]: "/abc.jpg", [two[1].id]: null, [two[2].id]: "/x_Y-1.png" },
    tmdbIds: { [two[0].id]: 949, [two[1].id]: 12, [two[2].id]: 5 } });
  // A movie not in posters.js yet sends nothing extra, and is asked for when it's on screen.
  const none = { posters: {}, tmdbIds: {} };
  unpackCatalog(JSON.parse(JSON.stringify(packCatalog(two))), none);
  assert.deepEqual(none, { posters: {}, tmdbIds: {} });
});

test("the website's page is small: no movies or code baked in", async () => {
  const html = await read("dist/site/index.html");
  assert.ok(gzKB(html) <= 100, `page is ${gzKB(html)} KB gzipped, budget 100 KB`);
  assert.equal(html.includes("crooked-house-2017") || html.includes("Crooked House"), false, "the movie list is not in the page");
  const js = html.match(/<script src="(assets\/app\.[0-9a-f]{12}\.js)" defer><\/script>/)?.[1];
  assert.ok(js, "the code is its own fingerprinted file");
  const movies = html.match(/window\.mmMovies=fetch\("(assets\/movies\.[0-9a-f]{12}\.json)"/)?.[1];
  assert.ok(movies, "the movie file starts downloading with the page when someone is signed in");
  assert.equal(html.includes(`rel="preload" href="${movies}"`), false, "a new visitor on the sign-in screen doesn't download the movies");
  const code = await read(`dist/site/${js}`);
  // If you do this: import something big into the website's code (the movie waves, scores.js)
  // Then this happens: this fails; every new visitor waits for it on the sign-in screen.
  assert.ok(gzKB(code) <= 360, `code is ${gzKB(code)} KB gzipped, budget 360 KB`);
  assert.ok(code.includes(movies), "the code asks for this build's movie file");
  assert.equal(code.includes("crooked-house-2017") || code.includes("Crooked House"), false, "no movie list inside the code");
  // The sign-in screen's first download: the page plus the code. Under the quality standard's 500 KB.
  assert.ok(gzKB(html) + gzKB(code) <= 500, `sign-in download is ${gzKB(html) + gzKB(code)} KB gzipped`);
  const sw = await read("dist/site/sw.js");
  // The code, the movies, then Home's 48 small backdrop files (ui/movie-art.js), only loaded when shown.
  const kept = JSON.parse(sw.match(/const ASSETS = (\[.*?\]);/)[1]);
  assert.deepEqual(kept.slice(0, 2), [js, movies], "the service worker keeps this build's files");
  assert.ok(kept.slice(2).every((f) => /^assets\/art\.[0-9a-f]{12}\/\d+\.json$/.test(f)), "and the billboard's art files");
});

test("the website's fonts are its own, not Google's", async () => {
  const html = await read("dist/site/index.html");
  assert.equal(/<link[^>]+fonts\.googleapis\.com/.test(html), false, "waiting on Google Fonts blocked the first paint");
  const css = await read("src/styles/fonts.css");
  const files = new Set(await readdir(new URL("../../site/fonts/", import.meta.url)));
  const used = [...css.matchAll(/url\(fonts\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(used.length >= 10);
  for (const f of used) assert.ok(files.has(f), `site/fonts/${f} exists`);
  assert.ok(files.has("LICENSE.txt"), "the fonts' licence goes with them");
  for (const fam of ["DM Sans", "Big Shoulders Display", "Playfair Display"]) assert.ok(css.includes(`font-family:"${fam}"`), fam);
});

test("publishing copies the code, the movies and the fonts", async () => {
  const wf = await read(".github/workflows/pages.yml");
  assert.match(wf, /cp -r dist\/site\/assets public\/assets/);
  assert.match(wf, /cp -r site\/fonts public\/fonts/);
  assert.match(wf, /cp dist\/site\/catalog\.json public\//, "the Roku app's server function still reads catalog.json");
});

test("built-in movie lookups are made when first needed, not when a file loads", async () => {
  for (const f of ["src/ui/derive.js", "src/ui/series/series-pieces.js", "src/ui/movie-page/sheet.js", "src/ui/views/search.js"]) {
    const src = await read(f);
    assert.equal(/^const \w+ = new (Map|Set)\(CATALOG/m.test(src), false, `${f} builds a lookup from CATALOG while it is still empty on the website`);
  }
});
