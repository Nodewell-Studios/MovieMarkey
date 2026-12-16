// Phones: the page must never be wider than the screen, and must never zoom.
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

test("no zooming: not by double tap, not by pinch (Titus's call)", async () => {
  assert.match(css["base.css"], /html\{touch-action:pan-x pan-y\}/);
  assert.match(css["public-profile.css"], /html\{touch-action:pan-x pan-y\}/);
  for (const [f, text] of Object.entries(css)) assert.doesNotMatch(text, /pinch-zoom/, `${f} turns zoom back on`);
  for (const f of ["src/index.html", "src/public/u.html", "site/404.html", "site/privacy.html", "site/terms.html", "site/roku.html"]) {
    const html = await readFile(new URL(`../../${f}`, import.meta.url), "utf8");
    assert.match(html, /user-scalable=no/, `${f} allows zoom`);
  }
});
