// The small pages (Privacy, Terms, FAQ, 404, Roku) use our own fonts, like the website.
//
// If you do this: link fonts.googleapis.com on one of them again
// Then this happens: Google sees every visitor's IP address, and the privacy policy (which no
// longer lists Google Fonts) is wrong. This test fails first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const SITE = new URL("../../site/", import.meta.url).pathname;
const pages = readdirSync(SITE).filter((f) => f.endsWith(".html"));

test("no small page loads Google Fonts", () => {
  const bad = pages.filter((f) => /fonts\.(googleapis|gstatic)\.com/.test(readFileSync(join(SITE, f), "utf8")));
  assert.deepEqual(bad, []);
});

test("the privacy policy doesn't list Google Fonts any more", () => {
  assert.doesNotMatch(readFileSync(join(SITE, "privacy.html"), "utf8"), /Google Fonts/);
});

test("every font legal.css names is a real file in site/fonts", () => {
  const css = readFileSync(join(SITE, "legal.css"), "utf8");
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map(([, u]) => u);
  assert.ok(urls.length >= 4, "legal.css should carry its own @font-face rules");
  for (const u of urls) assert.ok(existsSync(join(SITE, u)), `${u} is missing`);
});
