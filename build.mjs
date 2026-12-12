// Joins everything in src/ into one page.
//   npm run build      -> dist/index.html     v1, the Claude artifact
//   npm run build:v2   -> dist/v2/index.html  v2, MovieMarkey's own website (GitHub Pages)
//
// The two differ in two files: v2 swaps store/connect.js and store/auth.js for their
// -v2 versions, so v1 never carries the Supabase code and v2 never asks Claude.
import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { markey, ICONS } from "./src/ui/dom.js";
import { shareTags } from "./src/share.js";

const V2 = process.argv.includes("--v2");
const SWAPS = { "../store/connect.js": "connect-v2.js", "../store/auth.js": "auth-v2.js" };
const swapForV2 = {
  name: "v2-swap",
  setup(b) {
    b.onResolve({ filter: /^\.\.\/store\/(connect|auth)\.js$/ }, (args) => ({
      path: new URL(`./src/store/${SWAPS[args.path]}`, import.meta.url).pathname,
    }));
  },
};

const result = await build({
  entryPoints: ["src/ui/app.js"],
  plugins: V2 ? [swapForV2] : [],
  define: { __V2__: String(V2) },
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

const css = (await Promise.all(["src/styles/base.css", "src/styles/components.css", "src/styles/sheet.css", "src/styles/group-pick.css"].map((f) => readFile(f, "utf8")))).join("\n");

let html = await readFile("src/index.html", "utf8");
if (!html.includes("<!--SHARE-->")) throw new Error("src/index.html lost its <!--SHARE--> line (tab icon and link preview)");
html = html
  .replace("<!--CSS-->", () => `<style>\n${css}</style>`)
  .replace("<!--JS-->", () => `<script>\n${js}</script>`)
  // Tab icon and link preview: the website only. See src/share.js.
  .replace(/<!--SHARE-->\r?\n?/, () => (V2 ? `${shareTags()}\n` : ""))
  .replace("<!--MARKEY-->", () => markey("happy", 26))
  .replace(/<!--I:(\w+)-->/g, (_, name) => ICONS[name]);

const out = V2 ? "dist/v2" : "dist";
await mkdir(out, { recursive: true });
await writeFile(`${out}/index.html`, html);
console.log(`Built ${out}/index.html (${Math.round(html.length / 1024)} KB)`);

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
}
