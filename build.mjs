// Joins everything in src/ into MovieMarkey's website (GitHub Pages).
//   npm run build   -> dist/site/index.html, its code and movie files, u.html, sw.js, the Roku zip
//
// There is one build. (The old v1 page, a Claude artifact, was removed in Dec 2026, NOD-519.)
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { markey, ICONS } from "./src/ui/dom.js";
import { shareTags } from "./src/share.js";
import { SUPABASE_URL } from "./src/shared/config.js";

// ---- Content-Security-Policy and no framing (NOD-487, B+ standard Security 4) ----------
// The website tells the browser exactly what it may load: our own files, our Supabase
// project, TMDB posters, our own fonts, Google sign-in photos, Wikidata (cast awards) and
// YouTube's no-cookie trailer player. Each inline <script> is allowed by its fingerprint
// (sha256 hash), worked out here after the page is put together, so nothing else can run.
// GitHub Pages can't send the frame-ancestors header, and a <meta> CSP can't hold it, so a
// small script refuses to show the site inside another site's frame (clickjacking).
//
// If you do this: load something from a new website (a font, an image host, an API)
// Then this happens: the browser blocks it and the console says "Refused to load ... because
// it violates the Content Security Policy". Add that website to the right line below.
//
// If you do this: put onclick="..." or onerror="..." into the page's HTML
// Then this happens: the browser blocks it. Use addEventListener instead.
const SUPA_HOST = new URL(SUPABASE_URL).host;
const FRAME_BUSTER = `if(window.top!==window.self){document.documentElement.style.display="none";try{window.top.location.replace(window.location.href)}catch(e){}}`;
const fingerprint = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
// The fingerprint of every inline <script> on a page, and of the frame check added to it.
const scriptHashes = (page) => [...new Set([...[...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, body]) => fingerprint(body)), fingerprint(FRAME_BUSTER)])];
function withCsp(page) {
  const hashes = scriptHashes(page);
  const buster = `<script>${FRAME_BUSTER}</script>`;
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(" ")}`,
    // Inline styles: the page's own <style> and the style="" the code writes (colours, sizes).
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'", // our own fonts only (site/fonts/); Google Fonts is gone from both pages
    "img-src 'self' data: blob: https://image.tmdb.org https://*.googleusercontent.com",
    `connect-src 'self' https://${SUPA_HOST} wss://${SUPA_HOST} https://query.wikidata.org https://image.tmdb.org`,
    "frame-src https://www.youtube-nocookie.com",
    "media-src 'self' data: blob:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  if (!page.includes("<!--CSP-->")) throw new Error("a page lost its <!--CSP--> line (Content-Security-Policy)");
  return page.replace("<!--CSP-->", () => `<meta http-equiv="Content-Security-Policy" content="${policy}">\n${buster}`);
}

// The small pages in site/ (Privacy, Terms, FAQ, the Roku guide and "page not found") are words
// and links, so their policy is tighter still: our own files only, nothing from any other
// website, and only the scripts and <style> blocks that are in the file right now. They get
// the frame check too (Security 4). The policy goes right after <meta charset>, before any script.
//
// If you do this: add a page to site/ and copy it straight into the published folder (pages.yml)
// Then this happens: tests/checks/security-hardening.test.js fails: every published page comes
// from dist/, with the policy and the frame check in it. Add the page to SMALL_PAGES instead.
const SMALL_PAGES = ["privacy.html", "terms.html", "faq.html", "roku.html", "404.html"];
function withSmallCsp(page) {
  const styles = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([, body]) => fingerprint(body));
  const policy = [
    "default-src 'none'",
    `script-src ${scriptHashes(page).join(" ")}`,
    `style-src ${["'self'", ...styles].join(" ")}`,
    "img-src 'self'",
    "font-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const charset = page.match(/<meta charset="utf-8">\r?\n?/i);
  if (!charset) throw new Error("a small page lost its <meta charset> line (the Content-Security-Policy goes after it)");
  return page.replace(charset[0], () => `${charset[0]}<meta http-equiv="Content-Security-Policy" content="${policy}">\n<script>${FRAME_BUSTER}</script>\n`);
}
const MOVIES = fileURLToPath(new URL("./src/data/movies.js", import.meta.url)); // a real path, so a folder name with spaces still matches
const moviesFromFile = {
  name: "movies-from-file",
  setup(b) {
    // The page loads its movies from a file next to it instead (src/data/movies-file.js).
    b.onResolve({ filter: /movies\.js$/ }, (args) => (resolve(args.resolveDir, args.path) === MOVIES
      ? { path: new URL("./src/data/movies-file.js", import.meta.url).pathname } : undefined));
  },
};

// The website's movie files: packed small (src/data/pack.js), named by a fingerprint of what's
// in them, so phones keep them until the movies change (site/sw.js) and never get a stale one.
// Two files (NOD-527): the FIRST_MOVIES best-known movies (the catalog runs from the best known
// down), which Home can be drawn from, then the rest, asked for once Home is on screen.
// The first carries the whole list's numbers, so For You measures its movies as part of the whole.
//
// If you do this: raise FIRST_MOVIES a lot (or put every movie in the first file)
// Then this happens: a signed-in first open downloads more than 600 KB before Home shows
// (STANDARDS 3.1). Each 1,000 movies is about 75 KB gzipped. tests/checks/speed.test.js checks.
const FIRST_MOVIES = 2000;
const { CATALOG } = await import("./src/data/movies.js");
const { packCatalog, catalogText } = await import("./src/data/pack.js");
const { POSTERS } = await import("./src/data/posters.js");
const { wholeMeasures } = await import("./src/logic/for-you/recommend-facts.js");
const movieRows = packCatalog(CATALOG, POSTERS);
const firstHead = { whole: wholeMeasures(CATALOG), first: FIRST_MOVIES };
const movieFile = (part, text) => ({ text, url: `assets/movies-${part}.${createHash("sha256").update(text).digest("hex").slice(0, 12)}.json` });
// one row per line: read a stretch at a time
const moviesFirst = movieFile("first", catalogText(movieRows.slice(0, FIRST_MOVIES), firstHead));
const moviesRest = movieFile("rest", catalogText(movieRows.slice(FIRST_MOVIES)));

// Big movie art (NOD-560): the 48 small backdrop files (src/data/backdrops/, written by the
// TMDB Actions), published together in one folder named by a fingerprint of all of them, so a
// phone keeps them until one changes. Home's billboard loads only the few it needs (ui/movie-art.js).
// If the folder isn't there yet, the page has no art to load and shows today's look.
const { SHARDS } = await import("./src/logic/backdrops.js");
const artFiles = [];
for (let n = 0; n < SHARDS; n++) {
  const text = await readFile(`src/data/backdrops/${String(n).padStart(2, "0")}.json`, "utf8").catch(() => null);
  if (text !== null) artFiles.push(JSON.stringify(JSON.parse(text)));
}
const artDir = artFiles.length === SHARDS ? `assets/art.${createHash("sha256").update(artFiles.join("\n")).digest("hex").slice(0, 12)}/` : "";

const appBuild = {
  entryPoints: ["src/ui/app/app.js"],
  plugins: [moviesFromFile],
  define: { __MOVIES_FIRST__: JSON.stringify(moviesFirst.url), __MOVIES_REST__: JSON.stringify(moviesRest.url), __ART_DIR__: JSON.stringify(artDir) },
  loader: { ".svg": "text" },
  bundle: true,
  format: "iife",
  target: "es2020",
  write: false,
  legalComments: "none",
  minify: true, // smaller page, faster load
  // A map from the packed code back to the files under src. It is NOT published: it goes to
  // .cache/ so the coverage count (scripts/src-coverage.mjs) can tell which lines of which
  // file the page tests ran. The packed code is the same with or without it.
  sourcemap: "external",
  outfile: "app.js",
};
const result = await build(appBuild);
// A second map, never run: the same code with nothing left out. esbuild drops code that no
// file uses; this map still lists it, so the coverage count shows it as "no test ran this"
// instead of not seeing it at all.
const whole = await build({ ...appBuild, treeShaking: false });
const packed = result.outputFiles.find((f) => f.path.endsWith(".js"));
const packedMap = result.outputFiles.find((f) => f.path.endsWith(".map"));
// "</script" inside the code would end the <script> tag early, so it's escaped.
const js = packed.text.replace(/<\/script/gi, "<\\/script");

const css = (await Promise.all(["src/styles/base.css", "src/styles/components.css", "src/styles/home.css", "src/styles/screens.css", "src/styles/screens-more.css", "src/styles/sheet.css",
  "src/styles/person.css", "src/styles/series.css", "src/styles/marathon.css", "src/styles/letterboxd.css", "src/styles/hover-preview.css", "src/styles/settings.css", "src/styles/themes.css",
    "src/styles/bell.css", "src/styles/lists.css", "src/styles/reactions.css", "src/styles/signin-options.css", "src/styles/tutorial.css", "src/styles/feedback.css", "src/styles/friends-social.css",
      "src/styles/easy-use.css", "src/styles/tiles.css", "src/styles/snappy.css", "src/styles/glass.css"].map((f) => readFile(f, "utf8")))).join("\n");

// The Stats page's own styles (ui/views/stats.js), kept in their own file and added after the rest.
const statsCss = await readFile("src/styles/stats.css", "utf8");
// The Share card page's own styles (ui/views/share-card.js), same idea.
const shareCardCss = await readFile("src/styles/share-card.css", "utf8");
// The Diary's own styles (ui/views/diary.js, #diary), same idea.
const diaryCss = await readFile("src/styles/diary.css", "utf8");

// The code goes in its own file, named by a fingerprint like the movies, so a phone
// downloads it once per new version instead of on every visit.
const jsFile = `assets/app.${createHash("sha256").update(js).digest("hex").slice(0, 12)}.js`;

// Fonts: the website serves its own (src/styles/fonts.css, site/fonts/).
const fontsCss = await readFile("src/styles/fonts.css", "utf8");

let html = await readFile("src/index.html", "utf8");
if (!html.includes("<!--SHARE-->")) throw new Error("src/index.html lost its <!--SHARE--> line (tab icon and link preview)");
html = html
  .replace("<!--FONTS-->", () => `<link rel="preload" href="fonts/dm-sans-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>`)
  .replace("<!--CSS-->", () => `<style>\n${fontsCss}${css}\n${statsCss}\n${shareCardCss}\n${diaryCss}</style>`)
  .replace("<!--JS-->", () => `<script src="${jsFile}" defer></script>`)
  // Start downloading the code right away, and the movies too if someone is signed in on
  // this phone (a Supabase sign-in is kept under "sb-...-auth-token"). The sign-in screen
  // doesn't need the movies, so a new visitor doesn't wait on them.
  .replace(/<!--PRELOAD-->\r?\n?/, () => `<link rel="preload" href="${jsFile}" as="script">
<script>/* Movies early when signed in (data/movies-file.js picks this up). */try{for(var i=0;i<localStorage.length;i++)if(/^sb-.*-auth-token$/.test(localStorage.key(i))){`
    + `window.mmMovies=fetch(${JSON.stringify(moviesFirst.url)},{credentials:"same-origin"});break}}catch(e){}</script>\n`)
  // Tab icon and link preview. See src/share.js.
  .replace(/<!--SHARE-->\r?\n?/, () => `${shareTags()}\n`)
  .replace("<!--MARKEY-->", () => markey("happy", 26))
  .replace(/<!--I:(\w+)-->/g, (_, name) => ICONS[name]);
// The Content-Security-Policy goes in last, once every script is in place.
html = withCsp(html);

const out = "dist/site";
await mkdir(out, { recursive: true });
await writeFile(`${out}/index.html`, html);
console.log(`Built ${out}/index.html (${Math.round(html.length / 1024)} KB)`);
await rm(`${out}/assets`, { recursive: true, force: true }); // old fingerprints go
await mkdir(`${out}/assets`, { recursive: true });
await writeFile(`${out}/${jsFile}`, js.replace(/<\\\/script/gi, "</script"));
for (const f of [moviesFirst, moviesRest]) await writeFile(`${out}/${f.url}`, f.text);
if (artDir) {
  await mkdir(`${out}/${artDir}`, { recursive: true });
  for (const [n, text] of artFiles.entries()) await writeFile(`${out}/${artDir}${n}.json`, text);
}
await mkdir(".cache/coverage", { recursive: true });
await writeFile(".cache/coverage/app.js.map", packedMap.text);
await writeFile(".cache/coverage/app-whole.js.map", whole.outputFiles.find((f) => f.path.endsWith(".map")).text);
const kb = (text) => `${Math.round(text.length / 1024)} KB`;
console.log(`Built ${out}/${jsFile} (${kb(js)}), ${out}/${moviesFirst.url} (${kb(moviesFirst.text)}) and ${out}/${moviesRest.url} (${kb(moviesRest.text)})`);

// The built-in movie list for the tv server function (Roku app), which reads it once
// instead of carrying 2 MB of movies itself. See supabase/functions/tv.
const list = CATALOG.map(({ source, ...m }) => m);
await writeFile(`${out}/catalog.json`, JSON.stringify(list));
console.log(`Built ${out}/catalog.json (${list.length} movies)`);
// The Roku app (roku/), for the "Download for Roku" button in Settings.
const { rokuZip } = await import("./scripts/roku-zip.mjs");
await mkdir(`${out}/roku`, { recursive: true });
await writeFile(`${out}/roku/MovieMarkey-Roku.zip`, await rokuZip());
console.log(`Built ${out}/roku/MovieMarkey-Roku.zip`);
// Offline mode: the service worker, stamped with a fingerprint of this page. A new page
// means a new fingerprint, so browsers swap in the new worker and drop the old copy.
// If you do this: publish sw.js without the stamp (or with the same one every time)
// Then this happens: phones can hold on to an old copy of the site. tests/store/offline.test.js checks.
const version = createHash("sha256").update(html).digest("hex").slice(0, 12);
const artUrls = artDir ? artFiles.map((_, n) => `${artDir}${n}.json`) : [];
const sw = (await readFile("site/sw.js", "utf8")).replace("__VERSION__", version).replace("__ASSETS__", JSON.stringify([jsFile, moviesFirst.url, moviesRest.url, ...artUrls]));
await writeFile(`${out}/sw.js`, sw);
console.log(`Built ${out}/sw.js (version ${version})`);

// The public profile page (NOD-443): moviemarkey.com/u.html#<handle>, its own small page
// with its own small code (src/public/), so a stranger's phone doesn't load the whole app.
const pub = await build({ entryPoints: ["src/public/u.js"], bundle: true, format: "iife", target: "es2020", write: false, legalComments: "none", minify: true });
const pubJs = pub.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
// Our own fonts (src/styles/fonts.css, site/fonts/), like the main page: no Google Fonts.
// Its colours and sizes are the app's (the first two :root blocks in themes.css: the classic
// look's colours, then corners, text sizes and layers), so each is written down once (STANDARDS 4.1, 4.2).
// If you do this: give public-profile.css its own copy of the colours again
// Then this happens: change a colour in themes.css and the public page keeps the old one.
const classicLook = (await readFile("src/styles/themes.css", "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").match(/:root\{[^}]*\}/g).slice(0, 2).join("\n");
const pubCss = (await readFile("src/styles/fonts.css", "utf8")) + classicLook + "\n" + (await readFile("src/styles/public-profile.css", "utf8"));
const pubHtml = withCsp((await readFile("src/public/u.html", "utf8"))
  .replace("<!--CSS-->", () => `<style>\n${pubCss}</style>`)
  .replace("<!--JS-->", () => `<script>\n${pubJs}</script>`)
  .replace("<!--MARKEY-->", () => markey("happy", 24)));
await writeFile(`${out}/u.html`, pubHtml);
console.log(`Built ${out}/u.html (${Math.round(pubHtml.length / 1024)} KB)`);

// The small pages, each with its policy and frame check (withSmallCsp above).
for (const name of SMALL_PAGES) await writeFile(`${out}/${name}`, withSmallCsp(await readFile(`site/${name}`, "utf8")));
console.log(`Built ${SMALL_PAGES.length} small pages in ${out} (${SMALL_PAGES.join(", ")})`);
