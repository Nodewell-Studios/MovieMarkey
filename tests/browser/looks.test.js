// One look family per kind, measured in a REAL browser (STANDARDS 4.5, 4.9 to 4.12).
//
// The style tests read the CSS files, which can't see what a screen ends up with once 30 files
// have had their say. This file opens every screen signed in (a pretend database, as
// real-browser.test.js does) on a phone (375 x 812) and a computer (1440 x 900), and checks:
//   - buttons: every visible button looks like one of the kit's buttons (STANDARDS 4.9): plain
//     see-through `.btn`, red `.btn.pri`, round `.btn-icon`, `.chip`, or a glass dropdown
//     (`.gsel-btn`, ui/glass-select.js). The kit is read from
//     real buttons the test puts on the page, so changing the kit in components.css moves the
//     bar for every screen at once.
//   - picked: a pressed or picked button (aria-pressed, aria-selected, .on) looks like `.chip.on`
//     (STANDARDS 4.10): soft white glass, never a gold or red block.
//   - headings: row titles are the one row size (--fs-h4, display font), and a screen uses at
//     most 4 heading looks (title, page, row, card) (STANDARDS 4.11).
//   - frame: every tab's content starts the same distance from the left edge (STANDARDS 4.12).
//   - tiles: no lonely tile and no gap at the end of a tile grid (STANDARDS 4.5).
//
// KNOWN lives in tests/browser/looks-known/<part>.json, one file per build part of the Looks
// plan (NOD-551), so parts built side by side never edit the same file. Each is a ratchet, like
// KNOWN_GAPS in tests/checks/standards.test.js: it can only shrink, and A+ is every file at {}.
//
// If you do this: give a button on Taste its own gold fill in screens-more.css
// Then this happens: this test fails and names "taste@phone off-kit: button.my-button". Use a
// kit class instead (or change the kit itself in components.css, for every screen at once).
//
// If you do this: fix a listed break (make Share's chips the kit's chip)
// Then this happens: this test fails too, saying it is fixed. Delete its line from the JSON.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { testPage } from "../built-page.js";
import { fakeWorld, settled } from "./in-page.js";

const ROOT = new URL("../..", import.meta.url).pathname;
const SCREENS = ["home", "search", "library", "friends", "taste", "stats", "diary", "series", "share", "movie", "top"];
// Where each screen's pieces are: the tab's own part, the open movie, or the top bar (the same
// on every tab, so it's measured once, on Home).
const SCOPE = { movie: "#sheet", top: ".top" };
const SIZES = { phone: { width: 375, height: 812, touch: true }, desk: { width: 1440, height: 900, touch: false } };
const KNOWN_DIR = new URL("./looks-known/", import.meta.url);

// Every part's KNOWN file folded into one { "home@phone": { offKit: [...], ... } }.
function known() {
  const all = {};
  for (const f of readdirSync(KNOWN_DIR).filter((n) => n.endsWith(".json"))) {
    for (const [screen, found] of Object.entries(JSON.parse(readFileSync(new URL(f, KNOWN_DIR), "utf8")))) {
      assert.ok(!all[screen], `${screen} is listed in two looks-known files`);
      all[screen] = found;
    }
  }
  return all;
}

const TYPES = { ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
let server, browser, origin;
const results = {};

before(async () => {
  const page = await testPage();
  server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(page);
    }
    const file = ["dist/site", "site"].map((dir) => path.join(ROOT, dir, url)).find((f) => f.startsWith(ROOT) && existsSync(f));
    res.writeHead(file ? 200 : 404, { "content-type": TYPES[path.extname(file || "")] || "application/octet-stream" });
    res.end(file ? readFileSync(file) : "");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  for (const screen of SCREENS) for (const size of Object.keys(SIZES)) results[`${screen}@${size}`] = await measure(screen, size);
  // SHOW=1 prints what each screen has; LOOKS_OUT=file.json saves it (with details) to read.
  if (process.env.SHOW) console.log(`SHOW looks: ${JSON.stringify(results, null, 1)}`);
  if (process.env.LOOKS_OUT) writeFileSync(process.env.LOOKS_OUT, JSON.stringify(results, null, 1));
});
after(async () => { await browser?.close(); server?.close(); });

// Runs INSIDE the page, so it stands alone. Returns what breaks the one-family rules.
function census(scope) {
  const root = document.querySelector(scope);
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const kind = (el) => {
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean)[0] : "";
    if (cls) return `${el.tagName.toLowerCase()}.${cls}`;
    const parent = el.parentElement?.closest("[class]");
    return `${el.tagName.toLowerCase()}.(in ${parent ? parent.className.trim().split(/\s+/)[0] : "page"})`;
  };
  const clear = (c) => c === "transparent" || /rgba\(.*,\s*0\)$/.test(c);
  // A button's look: what the eye reads as "this kind of button". Size (sm/big) may vary.
  const look = (el) => {
    const c = getComputedStyle(el);
    // An icon-only button has no words, so how bold its words would be doesn't show.
    const weight = el.innerText.trim() ? c.fontWeight : "icon";
    return [c.backgroundColor, c.backgroundImage, c.borderTopWidth, c.borderTopColor, c.borderTopLeftRadius, c.color, weight].join("|");
  };
  // A picked look leaves out the corners: a picked segment may be square, a picked chip round.
  const pickedLook = (el) => look(el).split("|").filter((_, i) => i !== 4).join("|");
  const boxed = (el) => {
    const c = getComputedStyle(el);
    return !clear(c.backgroundColor) || c.backgroundImage !== "none" || (parseFloat(c.borderTopWidth) > 0 && !clear(c.borderTopColor));
  };

  // The kit, read from real buttons put on the page for this check.
  const ref = document.createElement("div");
  ref.style.cssText = "position:absolute;left:-9999px;top:0";
  ref.innerHTML = '<button class="btn">a</button><button class="btn pri">a</button><button class="btn-icon" aria-label="a"></button>'
    + '<button class="chip">a</button><button class="gsel-btn">a</button><button class="info-i" aria-label="i"></button>'
    + '<button class="chip on" aria-pressed="true">a</button>';
  document.body.append(ref);
  const kit = new Set([...ref.children].slice(0, -1).map(look));
  const picked = pickedLook(ref.lastElementChild);
  ref.remove();

  // Not buttons to the eye: posters and pictures, picture tiles (.ft, one shared card style, rule
  // 4.5), the billboard's dots, colour swatches, stars, and the tab bar (its own nav look).
  const NOT_BUTTONS = ".poster, .ft, [data-open] img, .bb-dot, .sc-dot, .tp-sw, .tabs a, .tabs button, .rate button, .stars button";
  const isPicked = (el) => el.matches(".on, [aria-pressed=true], [aria-selected=true]");
  const offKit = new Set();
  const pickedOff = new Set();
  const detail = []; // for SHOW=1: what each break looks like, beside the kit
  const note = (el, list) => { list.add(kind(el)); detail.push(`${kind(el)} "${(el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${look(el)}`); };
  for (const el of root.querySelectorAll("button, a.btn, [role=button]")) {
    if (!shown(el) || el.matches(NOT_BUTTONS) || el.closest(".poster") || !boxed(el)) continue;
    if (isPicked(el)) { if (pickedLook(el) !== picked) note(el, pickedOff); }
    else if (!kit.has(look(el))) note(el, offKit);
  }

  // Headings: a title above a row or a page (.sec-h) is the row size (--fs-h4) or the page size
  // (--fs-8), nothing smaller; at most 4 looks on a screen.
  const sizeOf = (token) => {
    const probe = document.createElement("h2");
    probe.style.cssText = `position:absolute;left:-9999px;font-size:var(${token})`;
    document.body.append(probe);
    const size = getComputedStyle(probe).fontSize;
    probe.remove();
    return size;
  };
  const titleSizes = [sizeOf("--fs-h4"), sizeOf("--fs-8")];
  const heads = [...root.querySelectorAll("h1, h2, h3")].filter(shown);
  const headLooks = new Set(heads.map((h) => {
    const c = getComputedStyle(h);
    return [c.fontFamily.split(",")[0], c.fontSize, c.fontWeight, c.textTransform].join(" ");
  }));
  const rowOff = new Set();
  for (const h of heads.filter((x) => x.closest(".sec-h") && !titleSizes.includes(getComputedStyle(x).fontSize))) {
    rowOff.add(kind(h));
    detail.push(`${kind(h)} "${h.innerText.trim().slice(0, 24)}" ${getComputedStyle(h).fontSize} (row/page sizes ${titleSizes})`);
  }

  // Tiles and card rows: the last row is full (no lonely tile, no gap), and a row of one or two
  // cards doesn't leave most of a wide row empty. Rows that scroll sideways are left alone.
  const lonely = new Set();
  for (const grid of root.querySelectorAll(".ft-grid, .inbox")) {
    const tiles = [...grid.children].filter(shown);
    const rows = Object.values(Object.groupBy(tiles, (t) => Math.round(t.getBoundingClientRect().top)));
    const width = (row) => row.reduce((sum, t) => sum + t.getBoundingClientRect().width, 0);
    const gap = rows.length > 1 && width(rows.at(-1)) < width(rows[0]) * 0.9;
    const empty = rows.length === 1 && grid.scrollWidth <= grid.clientWidth && width(rows[0]) < grid.clientWidth * 0.5;
    if (gap || empty) lonely.add(kind(grid));
  }

  const view = document.querySelector("#view");
  const left = Math.round(view.getBoundingClientRect().left + parseFloat(getComputedStyle(view).paddingLeft));
  return {
    found: { offKit: [...offKit].sort(), pickedOff: [...pickedOff].sort(), rowTitles: [...rowOff].sort(), lonely: [...lonely].sort() },
    headLooks: headLooks.size,
    detail: [...new Set(detail)],
    left,
  };
}

async function measure(screen, size) {
  const s = SIZES[size];
  const context = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.touch, hasTouch: s.touch, bypassCSP: true, serviceWorkers: "block" });
  await context.route((url) => !url.href.startsWith(origin), (route) => route.abort());
  await context.addInitScript(fakeWorld);
  const page = await context.newPage();
  try {
    const tab = SCREENS.indexOf(screen) < 9 ? screen : "home";
    await page.goto(`${origin}/#${tab}`);
    await page.waitForSelector(`#view[data-tab="${tab}"]`);
    await page.waitForFunction(settled);
    if (screen === "movie") {
      // A click from the element, not the mouse: a real pointer would stay where the poster was and
      // hover whatever button of the movie lands under it, catching that button mid-fade.
      await page.$eval("#view [data-open]", (el) => el.click());
      await page.waitForSelector("#sheet .sheet, #sheet .side");
      await page.waitForFunction(settled);
    }
    return await page.evaluate(census, SCOPE[screen] || "#view");
  } finally { await context.close(); }
}


// `found` must be exactly what KNOWN allows for that screen: nothing new, nothing fixed.
test("every screen's buttons, picked states, row titles and tile grids are one family", () => {
  const allowed = known();
  for (const [screen, r] of Object.entries(results)) {
    const kn = allowed[screen] || {};
    for (const [what, list] of Object.entries(r.found)) {
      const ok = kn[what] || [];
      assert.deepEqual(list.filter((x) => !ok.includes(x)), [], `${screen} ${what}: new breaks (fix them, don't list them)`);
      assert.deepEqual(ok.filter((x) => !list.includes(x)), [], `${screen} ${what}: fixed, take them out of looks-known`);
    }
  }
});

test("a screen uses at most 4 heading looks (title, page, row, card)", () => {
  const allowed = known();
  for (const [screen, r] of Object.entries(results)) {
    const most = allowed[screen]?.headLooks ?? 4;
    assert.ok(r.headLooks <= most, `${screen}: ${r.headLooks} heading looks, at most ${most}`);
    if (most > 4) assert.equal(r.headLooks, most, `${screen}: now ${r.headLooks} heading looks: lower headLooks in looks-known`);
  }
});

test("every tab's content starts the same distance from the left edge", () => {
  const allowed = known();
  for (const size of Object.keys(SIZES)) {
    const home = results[`home@${size}`].left;
    for (const screen of SCREENS.slice(0, 9)) {
      const key = `${screen}@${size}`;
      const off = results[key].left !== home;
      assert.equal(off, Boolean(allowed[key]?.offFrame), off ? `${key}: content starts at ${results[key].left} px, Home at ${home} px` : `${key}: fixed, take offFrame out of looks-known`);
    }
  }
});
