// "Add to Home Screen": MovieMarkey installs on a phone like an app, with Markey as the
// icon. A phone reads site/manifest.webmanifest to learn the app's name, colours and
// icons. These tests check the built website points at that file, that everything in it
// is real and relative (so it works at the github.io address and at moviemarkey.com),
// and that the publish step copies it. `npm test` builds both versions first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { SHARE, THEME_COLOR } from "../src/share.js";
import { websitePage } from "./built-page.js";

const read = (f, enc) => readFile(new URL(`../${f}`, import.meta.url), enc);
// A PNG file says how big it is in bytes 16 to 23.
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];
const manifest = async () => JSON.parse(await read("site/manifest.webmanifest", "utf8"));
// The publish step's real copy commands (a mention in a comment publishes nothing).
const published = async () => (await read(".github/workflows/pages.yml", "utf8"))
  .split("\n").map((l) => l.split("#")[0].trim()).filter((l) => l.startsWith("cp ") && l.endsWith(" public/")).join("\n");

test("website: points the phone at the install file, the Claude artifact (v1) does not", async () => {
  const doc = new JSDOM(await read("dist/v2/index.html", "utf8")).window.document;
  assert.equal(doc.querySelector("link[rel='manifest']").getAttribute("href"), "manifest.webmanifest");
  assert.equal((await read("dist/index.html", "utf8")).includes('rel="manifest"'), false);
});

test("the installed app is called MovieMarkey and opens full screen on the site's own page", async () => {
  const m = await manifest();
  assert.equal(m.name, SHARE.title);
  // Phones cut a home screen label at about 12 letters.
  assert.ok(m.short_name.length <= 12, "short_name fits under the icon");
  assert.equal(m.description, SHARE.description);
  // "standalone" = no address bar or browser buttons, like an app.
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "./");
  assert.equal(m.scope, "./");
});

test("every path in the install file is relative, so it works at any address", async () => {
  const m = await manifest();
  for (const path of [m.start_url, m.scope, ...m.icons.map((i) => i.src)]) {
    assert.doesNotMatch(path, /^\/|^[a-z]+:/i, `${path} is relative`);
  }
  // Resolved the way a phone does it, from the manifest's own address, everything stays
  // inside the site's folder on github.io.
  const at = "https://titusmacphee7-debug.github.io/MovieMarkey/manifest.webmanifest";
  assert.equal(new URL(m.start_url, at).href, "https://titusmacphee7-debug.github.io/MovieMarkey/");
  assert.equal(new URL(m.scope, at).href, "https://titusmacphee7-debug.github.io/MovieMarkey/");
  for (const i of m.icons) assert.ok(new URL(i.src, at).pathname.startsWith("/MovieMarkey/"), i.src);
});

test("the app's colours are the site's: marquee red bar on top, night background", async () => {
  const m = await manifest();
  const css = await read("src/styles/themes.css", "utf8"); // the classic colours are its first block
  const colour = (name) => css.match(new RegExp(`--${name}:(#[0-9a-f]{6})`))[1];
  const doc = new JSDOM(await read("dist/v2/index.html", "utf8")).window.document;
  // One red in three places: the header's top edge, the page's own tag, the install file.
  assert.equal(THEME_COLOR, colour("red"));
  assert.equal(doc.querySelector("meta[name='theme-color']").content, THEME_COLOR);
  assert.equal(m.theme_color, THEME_COLOR);
  // The splash screen while the app opens: the page's night background.
  assert.equal(m.background_color, colour("bg"));
});

test("the app icons exist at the sizes promised, one set made for Android to crop", async () => {
  const m = await manifest();
  for (const i of m.icons) {
    const [w, h] = i.sizes.split("x").map(Number);
    assert.deepEqual(pngSize(await read(`site/${i.src}`)), [w, h], i.src);
    assert.equal(i.type, "image/png");
  }
  // Android needs a 192 and a 512 before it offers "Install app".
  const sizes = (purpose) => m.icons.filter((i) => i.purpose === purpose).map((i) => i.sizes).sort();
  assert.deepEqual(sizes("any"), ["192x192", "512x512"]);
  assert.deepEqual(sizes("maskable"), ["192x192", "512x512"]);
  // iPhone ignores the list above and uses this one (already there for the tab icon).
  assert.deepEqual(pngSize(await read("site/apple-touch-icon.png")), [180, 180]);
});

test("the publish step copies the install file and every icon it names", async () => {
  const copies = await published();
  assert.ok(copies.includes("site/manifest.webmanifest "), "manifest.webmanifest is published");
  for (const i of (await manifest()).icons) assert.ok(copies.includes(`site/${i.src} `), `${i.src} is published`);
});

// Offline mode (NOD-441) added a service worker. It fetches the page fresh first and is
// re-stamped every build, so it can't keep an old site on the phone (tests/offline.test.js).
test("the service worker never serves an old copy first", async () => {
  assert.equal((await websitePage()).includes("serviceWorker"), true);
  const sw = await read("site/sw.js", "utf8");
  assert.match(sw, /const VERSION = "__VERSION__"/);
  assert.match(sw, /fresh\(req, "\.\/"/, "page visits go to the internet first");
});
