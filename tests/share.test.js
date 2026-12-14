// The tab icon and the link preview (the card a pasted link shows). Checks the built
// website carries the tags, the pictures they point at really exist, and the publish
// step copies them. `npm test` builds both versions first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { SITE_URL, SHARE } from "../src/share.js";

const read = (f, enc) => readFile(new URL(`../${f}`, import.meta.url), enc);
// A PNG file says how big it is in bytes 16 to 23.
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test("website: has a tab icon and a link preview with Markey, the name and the pitch", async () => {
  const doc = new JSDOM(await read("dist/v2/index.html", "utf8")).window.document;
  const meta = (k) => doc.querySelector(`meta[property='${k}'],meta[name='${k}']`)?.content;
  assert.equal(doc.querySelector("link[rel='icon'][type='image/svg+xml']").getAttribute("href"), "favicon.svg");
  assert.equal(doc.querySelector("link[rel='apple-touch-icon']").getAttribute("href"), "apple-touch-icon.png");
  assert.equal(meta("og:title"), "MovieMarkey");
  assert.equal(meta("og:description"), SHARE.description);
  assert.equal(meta("twitter:card"), "summary_large_image");
  // Chat apps fetch the picture from their own servers: it must be a full address.
  assert.equal(meta("og:image"), `${SITE_URL}og.png`);
  assert.equal(meta("twitter:image"), `${SITE_URL}og.png`);
  assert.match(SITE_URL, /^https:\/\/.+\/$/);
});

test("the preview pitch is the sign-in screen's own line", async () => {
  assert.ok((await read("src/ui/signin.js", "utf8")).includes(SHARE.description));
});

test("the icon and preview pictures exist, at the sizes the tags promise", async () => {
  assert.match(await read("site/favicon.svg", "utf8"), /^<svg /);
  assert.deepEqual(pngSize(await read("site/favicon.png")), [48, 48]);
  assert.deepEqual(pngSize(await read("site/apple-touch-icon.png")), [180, 180]);
  assert.deepEqual(pngSize(await read("site/og.png")), [1200, 630]);
});

test("every page has the tab icon, and the publish step copies the pictures", async () => {
  for (const page of ["privacy", "terms", "roku"]) {
    assert.ok((await read(`site/${page}.html`, "utf8")).includes('<link rel="icon" href="favicon.svg"'), page);
  }
  const publish = await read(".github/workflows/pages.yml", "utf8");
  // Only real copy commands count: a mention in a comment publishes nothing.
  const copies = publish.split("\n").map((l) => l.split("#")[0].trim()).filter((l) => l.startsWith("cp ") && l.endsWith(" public/")).join("\n");
  for (const f of ["favicon.svg", "favicon.png", "apple-touch-icon.png", "og.png"]) {
    assert.ok(copies.includes(`site/${f} `), `${f} is published`);
  }
});
