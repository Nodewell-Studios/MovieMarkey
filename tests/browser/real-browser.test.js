// The built site in a REAL browser (Chromium, through Playwright). jsdom, which the other page
// tests use, has no layout: every box is 0 x 0, so it can't see a button that is too small, a
// page that scrolls sideways, or words that stick out of their button. This file can.
//
//   npm run test:browser     (GitHub runs it as the "browser" job in test.yml)
//
// It opens the same page the other tests use (tests/built-page.js testPage(), with a pretend
// database handed in as window.fakeDb) and checks, on every tab, the movie page and Settings:
//   - tap sizes: every control answers to a 44 x 44 px finger (STANDARDS Ease 3)
//   - no sideways scroll at 320 px wide (Ease 4)
//   - no button's words are wider than the button at 360, 375, 390 and 414 px (Ease 2)
//   - the main (red) button is on screen without scrolling at 360 x 640, 375 x 667,
//     1024 x 768 and 1366 x 768 (Ease 2)
//   - axe-core with real colours and sizes, every rule, on the sign-in page too (Accessibility 1)
//   - words over posters and the billboard, measured over a white poster (Accessibility 2)
//   - the keyboard: Tab rings, arrows along poster rows, Tab kept inside the movie page (Accessibility 3)
//   - the billboard's pause button on phones (Accessibility 8)
//
// Nothing is waiting for a fix: Ease has no known breaks left (NOD-547) and Accessibility none
// (NOD-549), so every check simply expects nothing.
//
// If you do this: add a 30 px tall button, or a row that is wider than a small phone
// Then this happens: this test fails and names the screen and the control. Fix it there.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright";
import { testPage, websitePage } from "../built-page.js";
import { fakeWorld, tapKinds, squeezedButtons, mainButton, settled, sheetStill } from "./in-page.js";
import { whitePosters, wordsToMeasure, hideWords, contrastOver, rowsArrowsSkip, focusRing } from "./a11y-page.js";

const ROOT = new URL("../..", import.meta.url).pathname;
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TABS = ["home", "search", "library", "friends", "taste", "stats", "diary", "series", "share", "marathon"];
const PHONE = { width: 375, height: 667 };
// The movie page and Settings open on top of Home, so they're checked like tabs.
const SCREENS = [...TABS, "movie", "settings"];
// Where the main button must be on screen (Ease 2), and the phone widths where no button's words
// may stick out (Ease 2). The fold sizes that are phones are touch screens.
const FOLDS = [[360, 640, true], [375, 667, true], [1024, 768, false], [1366, 768, false]];
const SQUEEZE_WIDTHS = [360, 375, 390, 414];

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
let server, browser, origin;

before(async () => {
  const pages = { "/": await testPage(), "/signed-out": await websitePage() };
  server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (pages[url]) { res.writeHead(200, { "content-type": "text/html" }); return res.end(pages[url]); }
    // The published site is dist/site and site/ laid over each other (pages.yml).
    const file = ["dist/site", "site"].map((dir) => path.join(ROOT, dir, url)).find((f) => f.startsWith(ROOT) && existsSync(f));
    if (!file) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${server.address().port}`;
  // On GitHub, PW_CHANNEL=chrome opens the Google Chrome the machine already has (test.yml), so
  // no browser is downloaded. Here, the browser Playwright installed.
  browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
});
after(async () => { await browser?.close(); server?.close(); });

// One fresh visit. `signedIn: false` opens the page as published, which shows the sign-in screen.
// screen "movie" opens Home's first movie, "settings" opens Settings from the gear.
async function visit({ width, height, touch = true, hash = "home", signedIn = true, tips = false }) {
  const screen = hash;
  if (screen === "movie" || screen === "settings") hash = "home";
  // bypassCSP: testPage() puts the app's code inside the page, which the real page's policy
  // (hashes of its own scripts) would refuse. The policy itself is tested in security-hardening.test.js.
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, bypassCSP: true, serviceWorkers: "block" });
  await context.route((url) => !url.href.startsWith(origin), (route) => route.abort()); // no posters, no Supabase: nothing leaves this machine
  if (signedIn) await context.addInitScript(fakeWorld);
  // tips: true turns the starter tips back on (fakeWorld puts them away so they cover nothing).
  if (tips) await context.addInitScript(() => localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: true })));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(signedIn ? `${origin}/#${hash}` : `${origin}/signed-out`);
  await page.waitForSelector(signedIn ? `#view[data-tab="${hash.split("/")[0]}"]` : ".btn.pri"); // #friends/<id> is the Friends tab
  await page.waitForFunction(settled);
  if (screen === "movie") {
    await page.evaluate(() => document.querySelector("#view [data-open]").click());
    await page.waitForSelector("#sheet .sheet");
    await page.waitForFunction(sheetStill);
  }
  if (screen === "settings") {
    await page.evaluate(() => document.querySelector(".gear").click());
    await page.waitForSelector("#settings-panel");
    await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === "running" && a.effect?.target?.closest?.("#settings-panel, .sheet-bg")));
  }
  return { context, page, errors };
}

// Back to the top of the screen: the page, the movie page and Settings each scroll on their own.
const toTop = (page) => page.evaluate(() => { window.scrollTo(0, 0); for (const el of document.querySelectorAll("#sheet .sheet, #settings-panel")) el.scrollTop = 0; });


for (const screen of SCREENS) {
  test(`${screen}: a finger can hit every control (375 x 667)`, async () => {
    const { context, page, errors } = await visit({ ...PHONE, hash: screen });
    try {
      assert.deepEqual(errors, [], "the page ran without errors");
      assert.deepEqual(await page.evaluate(tapKinds), [], `${screen}: controls under 44 px`);
    } finally { await context.close(); }
  });

  test(`${screen}: the main button is on screen without scrolling, on phones and laptops`, async () => {
    for (const [width, height, touch] of FOLDS) {
      const { context, page } = await visit({ width, height, touch, hash: screen });
      try {
        await toTop(page);
        const main = await page.evaluate(mainButton);
        if (main) assert.ok(main.bottom <= height, `${screen} at ${width} x ${height}: "${main.words}" ends at ${main.bottom} px, below the fold`);
      } finally { await context.close(); }
    }
  });

  test(`${screen}: no button's words are wider than the button, on four phone widths`, async () => {
    const found = [];
    for (const width of SQUEEZE_WIDTHS) {
      const { context, page } = await visit({ width, height: 740, hash: screen });
      try { found.push(...(await page.evaluate(squeezedButtons)).map((words) => `${words}@${width}`)); } finally { await context.close(); }
    }
    assert.deepEqual(found, [], `${screen}: buttons whose words stick out`);
  });
}

test("a starter tip never covers a button: it sits in the page above the tab (Ease 1)", async () => {
  for (const tab of ["home", "search", "library", "friends", "taste"]) {
    const { context, page } = await visit({ ...PHONE, hash: tab, tips: true });
    try {
      await page.waitForSelector("#tip:not([hidden]) .tip-card");
      const covered = await page.evaluate(() => {
        const tip = document.querySelector("#tip").getBoundingClientRect();
        return [...document.querySelectorAll("#view button, #view a[href], .tabs a, .top button")].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left < tip.right && r.right > tip.left && r.top < tip.bottom && r.bottom > tip.top;
        }).map((el) => el.textContent.trim().replace(/\s+/g, " ").slice(0, 30));
      });
      assert.deepEqual(covered, [], `${tab}: buttons under the tip`);
    } finally { await context.close(); }
  }
});

test("no tab scrolls sideways on a 320 px phone", async () => {
  const found = [];
  for (const tab of ["home", "search", "library", "friends", "taste"]) {
    const { context, page } = await visit({ width: 320, height: 568, hash: tab });
    try {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 1) found.push(tab);
    } finally { await context.close(); }
  }
  assert.deepEqual(found, [], "tabs that scroll sideways at 320 px");
});

test("the sign-in button is on screen without scrolling, on phones and laptops", async () => {
  for (const [width, height, touch] of [[360, 640, true], [375, 667, true], [1024, 768, false], [1366, 768, false]]) {
    const { context, page } = await visit({ width, height, touch, signedIn: false });
    try {
      const main = await page.evaluate(mainButton);
      assert.ok(main, `${width} x ${height}: the sign-in page has a main button`);
      assert.ok(main.bottom <= height, `${width} x ${height}: "${main.words}" ends at ${main.bottom} px, below the fold`);
    } finally { await context.close(); }
  }
});

// Accessibility 1: every rule axe-core has, minor ones included, on every screen, the movie
// page, Settings and the sign-in page. Nothing is skipped: pinch zoom is on (Titus, Dec 16).
const axeRules = (page) => page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.impact})`).sort());
test("every screen, the movie page, Settings and the sign-in page pass axe-core with real colours", async () => {
  const found = [];
  for (const screen of SCREENS) {
    const { context, page } = await visit({ ...PHONE, hash: screen });
    try {
      await page.addScriptTag({ content: axeSource });
      found.push(...(await axeRules(page)).map((rule) => `${screen}: ${rule}`));
    } finally { await context.close(); }
  }
  const { context, page } = await visit({ ...PHONE, signedIn: false });
  try {
    // The showcase cross-fades its slides for ever, so at any moment one is half-faded and axe
    // reads its words as too faint. With "reduce motion" every slide stands still, fully shown.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addScriptTag({ content: axeSource });
    found.push(...(await axeRules(page)).map((rule) => `sign-in: ${rule}`));
  } finally { await context.close(); }
  if (process.env.SHOW) console.log(`SHOW axe: ${JSON.stringify(found)}`);
  assert.deepEqual(found, [], "axe-core's problems, per screen");
});

// Accessibility 2: words over posters. A real poster can be any colour, so the hardest case is
// used: every poster and the billboard's background become plain white, the hover title strip
// is shown, and each word must still read at 4.5 to 1 (3 to 1 for big words).
//
// If you do this: make the hover strip's dark fade lighter, or the billboard's shade thinner
// Then this happens: this test names the words and the number they measured.
test("words over posters and the billboard read at 4.5 to 1, even over a white poster", async () => {
  const found = [];
  let measured = 0;
  for (const [width, height, touch] of [[375, 812, true], [1280, 800, false]]) {
    for (const tab of ["home", "library"]) {
      const { context, page } = await visit({ width, height, touch, hash: tab });
      try {
        await page.evaluate(whitePosters);
        await page.waitForFunction(settled);
        const words = await page.evaluate(wordsToMeasure, ".poster .pt, .poster .pm, .poster .pb, .po b, .po span, .hero .eyebrow span, .hero-t-go, .hero-meta span, .hero-by, .hero-why, .bb-next");
        measured += words.length;
        for (const w of words) {
          const shown = (await page.screenshot({ clip: w.box })).toString("base64");
          await page.evaluate(hideWords, [w.n, true]);
          const bare = (await page.screenshot({ clip: w.box })).toString("base64");
          await page.evaluate(hideWords, [w.n, false]);
          const ratio = await page.evaluate(contrastOver, { bare, shown, colour: w.colour, see: w.see });
          if (ratio < (w.big ? 3 : 4.5)) found.push(`${tab}@${width} ${w.what}: ${ratio.toFixed(2)} to 1`);
        }
      } finally { await context.close(); }
    }
  }
  assert.ok(measured > 40, `only ${measured} words were measured`);
  assert.deepEqual(found, [], "words too faint over a white poster");
});

// Accessibility 3: everything works with a keyboard. The arrow keys step along every row and
// grid of posters, and Tab stays inside the open movie page however far you go.
test("keyboard: arrows step along every poster row, every Tab stop shows a ring, and Tab never leaves the movie page", async () => {
  const stuck = [];
  for (const tab of ["home", "search", "library", "taste", "friends/u_sam"]) {
    const { context, page } = await visit({ width: 1280, height: 800, touch: false, hash: tab });
    try { stuck.push(...(await page.evaluate(rowsArrowsSkip)).map((row) => `${tab}: ${row}`)); } finally { await context.close(); }
  }
  assert.deepEqual(stuck, [], "rows where the right arrow doesn't move to the next poster");
  const { context, page } = await visit({ width: 1280, height: 800, touch: false });
  try {
    // Every stop Tab reaches on Home shows where the keyboard is.
    const noRing = new Set();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(focusRing);
      if (at && !at.ring) noRing.add(at.what);
    }
    assert.deepEqual([...noRing], [], "the keyboard is on these with no ring showing");
    await page.evaluate(() => document.querySelector("#view .row [data-open]").focus());
    await page.keyboard.press("Enter");
    await page.waitForSelector("#sheet .sheet");
    await page.waitForFunction(sheetStill);
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => (document.activeElement.closest("#sheet") ? "" : `${document.activeElement.tagName}.${document.activeElement.className}`));
      assert.equal(where, "", `Tab number ${i + 1} left the movie page for ${where}`);
    }
  } finally { await context.close(); }
});

// The billboard moves by itself, so every screen size has a way to stop it (WCAG 2.2.2): on a
// phone the pause button shows on its own, big enough for a finger, and pressing it stops it.
test("phones: the billboard's pause button is there and stops it", async () => {
  const { context, page } = await visit({ ...PHONE });
  try {
    const box = await page.locator(".bb-pause").boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `pause button: ${JSON.stringify(box)}`);
    await page.locator(".bb-pause").tap();
    assert.equal(await page.locator(".bb-pause").getAttribute("aria-pressed"), "true");
  } finally { await context.close(); }
});
