// The website's built page (dist/v2/index.html) with its code put back inside it, for tests
// that run the page in jsdom. The real page loads its code from assets/app.<fingerprint>.js
// (build.mjs), which jsdom wouldn't fetch on its own.
import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

export async function websitePage() {
  const html = await readFile(new URL("dist/v2/index.html", root), "utf8");
  const src = html.match(/<script src="(assets\/app\.[0-9a-f]+\.js)" defer><\/script>/)?.[1];
  if (!src) throw new Error("dist/v2/index.html has no assets/app.*.js script: run npm run build:v2");
  const js = (await readFile(new URL(`dist/v2/${src}`, root), "utf8")).replace(/<\/script/gi, "<\\/script");
  return html.replace(`<script src="${src}" defer></script>`, () => `<script>\n${js}</script>`);
}
