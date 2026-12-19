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
//   - axe-core with real colours and sizes (Accessibility 1 and 2)
//
// KNOWN below lists the breaks still waiting for a fix. It is a ratchet, like KNOWN_GAPS
// in tests/checks/standards.test.js: it can only shrink. Ease has none left (NOD-547), so the
// Ease checks simply expect nothing.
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

// What the Dec 14 audit found (NOD-522) that still waits for its fix.
const KNOWN = {
  // Accessibility 1: axe rules broken per screen. "label-content-name-mismatch": a poster button is
  // announced by its title while the words on it are its stars, so voice control can't find it.
  axe: { home: ["label-content-name-mismatch"], movie: ["label-content-name-mismatch"] },
};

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
  await page.waitForSelector(signedIn ? `#view[data-tab="${hash}"]` : ".btn.pri");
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

// `found` must be exactly what KNOWN allows: nothing new, and nothing that has been fixed.
// SHOW=1 npm run test:browser prints what each check found, for when KNOWN needs a line taken out.
function ratchet(what, found, allowed) {
  if (process.env.SHOW) console.log(`SHOW ${what}: ${JSON.stringify(found)}`);
  const fresh = found.filter((x) => !allowed.includes(x));
  const fixed = allowed.filter((x) => !found.includes(x));
  assert.deepEqual(fresh, [], `${what}: new breaks (fix them, don't list them)`);
  assert.deepEqual(fixed, [], `${what}: these are fixed, take them out of KNOWN`);
}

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

test("Home and the movie page pass axe-core with real colours and sizes", async () => {
  const { context, page } = await visit({ ...PHONE });
  // Pinch zoom off is Titus's choice (STANDARDS, Titus's exceptions), so that one rule is skipped.
  const axe = () => page.evaluate(async () => {
    const out = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }, rules: { "meta-viewport": { enabled: false } } });
    return out.violations.map((v) => v.id).sort();
  });
  try {
    await page.addScriptTag({ content: axeSource });
    ratchet("axe on Home", await axe(), KNOWN.axe.home || []);
    await page.evaluate(() => document.querySelector("#view [data-open]").click());
    await page.waitForSelector("#sheet .sheet");
    await page.waitForFunction(sheetStill);
    ratchet("axe on the movie page", await axe(), KNOWN.axe.movie || []);
  } finally { await context.close(); }
});
