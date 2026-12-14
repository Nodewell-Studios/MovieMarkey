// Joins everything in src/ into one page.
//   npm run build      -> dist/index.html     v1, the Claude artifact
//   npm run build:v2   -> dist/v2/index.html  v2, MovieMarkey's own website (GitHub Pages)
//
// The two differ in two files: v2 swaps store/connect.js and store/auth.js for their
// -v2 versions, so v1 never carries the Supabase code and v2 never asks Claude.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { markey, ICONS } from "./src/ui/dom.js";
import { shareTags } from "./src/share.js";
import { SUPABASE_URL } from "./src/v2/config.js";

const V2 = process.argv.includes("--v2");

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
function withCsp(page) {
  const hashes = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  const buster = `<script>${FRAME_BUSTER}</script>`;
  hashes.push(`'sha256-${createHash("sha256").update(FRAME_BUSTER).digest("base64")}'`);
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${[...new Set(hashes)].join(" ")}`,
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
const SWAPS = { "../store/connect.js": "connect-v2.js", "../store/auth.js": "auth-v2.js" };
const MOVIES = fileURLToPath(new URL("./src/data/movies.js", import.meta.url)); // a real path, so a folder name with spaces still matches
const swapForV2 = {
  name: "v2-swap",
  setup(b) {
    b.onResolve({ filter: /^\.\.\/store\/(connect|auth)\.js$/ }, (args) => ({
      path: new URL(`./src/store/${SWAPS[args.path]}`, import.meta.url).pathname,
    }));
    // AI is off on the website, so its code and prompts stay out of the page (src/ai/claude-off.js says no).
    b.onResolve({ filter: /^\.\.\/ai\/claude\.js$/ }, () => ({ path: fileURLToPath(new URL("./src/ai/claude-off.js", import.meta.url)) }));
    // The website loads its movies from a file next to the page instead (src/data/movies-v2.js).
    b.onResolve({ filter: /movies\.js$/ }, (args) => (resolve(args.resolveDir, args.path) === MOVIES
      ? { path: new URL("./src/data/movies-v2.js", import.meta.url).pathname } : undefined));
  },
};

// The website's movie file: packed small (src/data/pack.js), named by a fingerprint of what's
// in it, so phones keep it until the movies change (site/sw.js) and never get a stale one.
let catalogUrl = "";
let catalogFile = "";
if (V2) {
  const { CATALOG } = await import("./src/data/movies.js");
  const { packCatalog, catalogText } = await import("./src/data/pack.js");
  const { POSTERS } = await import("./src/data/posters.js");
  catalogFile = catalogText(packCatalog(CATALOG, POSTERS)); // one row per line: read a stretch at a time
  catalogUrl = `assets/movies.${createHash("sha256").update(catalogFile).digest("hex").slice(0, 12)}.json`;
}

const result = await build({
  entryPoints: ["src/ui/app.js"],
  plugins: V2 ? [swapForV2] : [],
  define: { __V2__: String(V2), __CATALOG_URL__: JSON.stringify(catalogUrl) },
  loader: { ".svg": "text" },
  bundle: true,
  format: "iife",
  target: "es2020",
  write: false,
  legalComments: "none",
  minify: V2, // the website: smaller page, faster load. v1 stays readable.
});
// "</script" inside the code would end the <script> tag early, so it's escaped.
const js = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const css = (await Promise.all(["src/styles/base.css", "src/styles/components.css", "src/styles/screens.css", "src/styles/screens-more.css", "src/styles/sheet.css", "src/styles/person.css", "src/styles/series.css", "src/styles/marathon.css", "src/styles/letterboxd.css", "src/styles/hover-preview.css", "src/styles/settings.css", "src/styles/themes.css", "src/styles/bell.css", "src/styles/lists.css", "src/styles/reactions.css", "src/styles/signin-options.css", "src/styles/tutorial.css", "src/styles/feedback.css", "src/styles/friends-social.css", "src/styles/easy-use.css", "src/styles/tiles.css", "src/styles/snappy.css", "src/styles/glass.css"].map((f) => readFile(f, "utf8")))).join("\n");

// The Stats page's own styles (ui/views/stats.js), kept in their own file and added after the rest.
const statsCss = await readFile("src/styles/stats.css", "utf8");
// The Share card page's own styles (ui/views/share-card.js), same idea.
const shareCardCss = await readFile("src/styles/share-card.css", "utf8");
// The Diary's own styles (ui/views/diary.js, #diary), same idea.
const diaryCss = await readFile("src/styles/diary.css", "utf8");

// The website's code goes in its own file, named by a fingerprint like the movies, so a
// phone downloads it once per new version instead of on every visit. v1 (the Claude
// artifact) must stay one single file, so its code stays inside the page.
const jsFile = V2 ? `assets/app.${createHash("sha256").update(js).digest("hex").slice(0, 12)}.js` : "";

// Fonts: the website serves its own (src/styles/fonts.css, site/fonts/); v1 links Google Fonts.
const GOOGLE_FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800;900&family=Playfair+Display:ital,wght@1,700&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,700&display=swap" rel="stylesheet">`;
const fontsCss = V2 ? await readFile("src/styles/fonts.css", "utf8") : "";

let html = await readFile("src/index.html", "utf8");
if (!html.includes("<!--SHARE-->")) throw new Error("src/index.html lost its <!--SHARE--> line (tab icon and link preview)");
html = html
  .replace("<!--FONTS-->", () => (V2 ? `<link rel="preload" href="fonts/dm-sans-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>` : GOOGLE_FONTS))
  .replace("<!--CSS-->", () => `<style>\n${fontsCss}${css}\n${statsCss}\n${shareCardCss}\n${diaryCss}</style>`)
  .replace("<!--JS-->", () => (V2 ? `<script src="${jsFile}" defer></script>` : `<script>\n${js}</script>`))
  // The website: start downloading the movies and the code right away, next to the page.
  // The website: start downloading the code right away, and the movies too if someone is
  // signed in on this phone (a Supabase sign-in is kept under "sb-...-auth-token"). The
  // sign-in screen doesn't need the movies, so a new visitor doesn't wait on them.
  .replace(/<!--PRELOAD-->\r?\n?/, () => (V2 ? `<link rel="preload" href="${jsFile}" as="script">
<script>/* Movies early when signed in (data/movies-v2.js picks this up). */try{for(var i=0;i<localStorage.length;i++)if(/^sb-.*-auth-token$/.test(localStorage.key(i))){window.mmMovies=fetch(${JSON.stringify(catalogUrl)},{credentials:"same-origin"});break}}catch(e){}</script>\n` : ""))
  // Tab icon and link preview: the website only. See src/share.js.
  .replace(/<!--SHARE-->\r?\n?/, () => (V2 ? `${shareTags()}\n` : ""))
  .replace("<!--MARKEY-->", () => markey("happy", 26))
  .replace(/<!--I:(\w+)-->/g, (_, name) => ICONS[name]);
// The website gets its Content-Security-Policy last, once every script is in place.
// v1 (the Claude artifact) lives inside Claude's own frame, so it gets neither.
html = V2 ? withCsp(html) : html.replace(/<!--CSP-->\r?\n?/, "");

const out = V2 ? "dist/v2" : "dist";
await mkdir(out, { recursive: true });
await writeFile(`${out}/index.html`, html);
console.log(`Built ${out}/index.html (${Math.round(html.length / 1024)} KB)`);
if (V2) {
  await rm(`${out}/assets`, { recursive: true, force: true }); // old fingerprints go
  await mkdir(`${out}/assets`, { recursive: true });
  await writeFile(`${out}/${jsFile}`, js.replace(/<\\\/script/gi, "</script"));
  await writeFile(`${out}/${catalogUrl}`, catalogFile);
  console.log(`Built ${out}/${jsFile} (${Math.round(js.length / 1024)} KB) and ${out}/${catalogUrl} (${Math.round(catalogFile.length / 1024)} KB)`);
}

// v2 also publishes the built-in movie list for the tv server function (Roku app), which
// reads it once instead of carrying 2 MB of movies itself. See supabase/functions/tv.
if (V2) {
  const { CATALOG } = await import("./src/data/movies.js");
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
  // Then this happens: phones can hold on to an old copy of the site. tests/offline.test.js checks.
  const version = createHash("sha256").update(html).digest("hex").slice(0, 12);
  const sw = (await readFile("site/sw.js", "utf8")).replace("__VERSION__", version).replace("__ASSETS__", JSON.stringify([jsFile, catalogUrl]));
  await writeFile(`${out}/sw.js`, sw);
  console.log(`Built ${out}/sw.js (version ${version})`);

  // The public profile page (NOD-443): moviemarkey.com/u.html#<handle>, its own small page
  // with its own small code (src/public/), so a stranger's phone doesn't load the whole app.
  const pub = await build({ entryPoints: ["src/public/u.js"], bundle: true, format: "iife", target: "es2020", write: false, legalComments: "none", minify: true });
  const pubJs = pub.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  // Our own fonts (src/styles/fonts.css, site/fonts/), like the main page: no Google Fonts.
  const pubCss = (await readFile("src/styles/fonts.css", "utf8")) + (await readFile("src/styles/public-profile.css", "utf8"));
  const pubHtml = withCsp((await readFile("src/public/u.html", "utf8"))
    .replace("<!--CSS-->", () => `<style>\n${pubCss}</style>`)
    .replace("<!--JS-->", () => `<script>\n${pubJs}</script>`)
    .replace("<!--MARKEY-->", () => markey("happy", 24)));
  await writeFile(`${out}/u.html`, pubHtml);
  console.log(`Built ${out}/u.html (${Math.round(pubHtml.length / 1024)} KB)`);
}
