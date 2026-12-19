// Phones: the page must never be wider than the screen, and must only zoom when you pinch.
// iPhones ignore the body's "clip anything wider" rule when you swipe, so anything that sticks
// out past the right edge lets the whole page slide sideways and zoom out to it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const dir = new URL("../../src/styles/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".css"));
const css = Object.fromEntries(await Promise.all(files.map(async (f) => [f, await readFile(new URL(f, dir), "utf8")])));

test("no moving light rests past the right edge of the screen", () => {
  for (const [f, text] of Object.entries(css)) {
    assert.doesNotMatch(text, /translateX\(100vw\)/, `${f} slides something to 100vw, past the right edge`);
  }
});

test("every typing box is at least 16px, so iPhones don't zoom in when you tap it", () => {
  const rule = /([^{}]*\b(?:input|select|textarea)\b[^{}]*)\{([^}]*)\}/g;
  for (const [f, text] of Object.entries(css)) {
    for (const [, sel, body] of text.matchAll(rule)) {
      const size = body.match(/font-size:\s*(\d+(?:\.\d+)?)px/) || body.match(/font:[^;]*?\b(\d+(?:\.\d+)?)px/);
      if (size) assert.ok(Number(size[1]) >= 16, `${f}: "${sel.trim()}" is ${size[1]}px`);
    }
  }
});

// Titus, Dec 16 2026: pinch zoom is back on, so anyone can enlarge words they can't read
// (STANDARDS Accessibility 6). A double tap still never zooms, so tapping fast stays a tap.
//
// If you do this: put "user-scalable=no" or "maximum-scale=1" back in a page's viewport tag
// Then this happens: this test fails, because a pinch would do nothing on that page.
test("two fingers can zoom every page, and a double tap never does", async () => {
  assert.match(css["base.css"], /html\{touch-action:manipulation\}/);
  assert.match(css["public-profile.css"], /html\{touch-action:manipulation\}/);
  for (const [f, text] of Object.entries(css)) assert.doesNotMatch(text, /touch-action:\s*(pan-x pan-y|pan-x|pan-y|none)\s*[;}]/, `${f} stops a pinch`);
  for (const f of ["src/index.html", "src/public/u.html", "site/404.html", "site/faq.html", "site/privacy.html", "site/terms.html", "site/roku.html"]) {
    const html = await readFile(new URL(`../../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(html, /user-scalable=no|maximum-scale=1\b/, `${f} stops a pinch`);
  }
  const chrome = await readFile(new URL("../../src/ui/app/chrome.js", import.meta.url), "utf8");
  assert.doesNotMatch(chrome, /gesturestart/, "chrome.js cancels the iPhone's pinch");
});
