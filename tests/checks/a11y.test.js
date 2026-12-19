// Accessibility (NOD-390): can everyone use MovieMarkey, including people who use a
// keyboard, a screen reader, or who need strong colour contrast?
//
//   1. Colours: every look's text is measured against its background, with the same sum the
//      accessibility rules use (WCAG 2.1 AA: normal text needs 4.5 to 1).
//   2. Markup: the built page is opened in a pretend browser and checked by axe-core, the
//      standard accessibility checker. No serious problem may be left on any main tab.
//   3. The small promises: toasts are read out, the keyboard's cursor survives a redraw.
//
// If you do this: make a red brighter, or a grey text dimmer, in any look
// Then this happens: test 1 fails and names the look, the two colours and the number.
//
// Not checked here (a pretend browser can't draw): contrast of text over posters, and what
// things look like. tests/browser/real-browser.test.js measures those in a real browser.
// Pinch zoom is on (Titus, Dec 16), so the checker's "meta-viewport" rule runs too.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { JSDOM, VirtualConsole } from "jsdom";
import { THEMES, DEFAULT_THEME } from "../../src/logic/themes.js";
import { ACCENT_COLOURS } from "../../src/ui/views/profile.js";
import { paletteFromPixels, bestOn } from "../../src/logic/look.js";
import { testPage, tabReady, sheetClosed } from "../built-page.js";
import { pause, until, shown } from "../wait.js";

const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");
const pages = [];
afterEach(() => { for (const w of pages.splice(0)) w.close(); });

// ---- 1. colours ---------------------------------------------------------------
// How bright a colour looks, 0 (black) to 1 (white), then the contrast between two.
function luminance(hex) {
  const h = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const vars = (block) => Object.fromEntries(block.split(";").map((d) => d.trim()).filter((d) => d.startsWith("--")).map((d) => [d.slice(0, d.indexOf(":")), d.slice(d.indexOf(":") + 1).trim()]));
const DARK = "#1b0b10"; // the dark words used on gold

async function looks() {
  const base = await read("src/styles/base.css");
  const themes = await read("src/styles/themes.css");
  const more = ["components", "home", "screens", "screens-more", "feedback"];
  const all = [base, ...(await Promise.all(more.map((name) => read(`src/styles/${name}.css`))))].join("\n");
  // The classic look is the first :root block in themes.css (comments taken out).
  const classic = vars(themes.match(/:root\{([^}]*)\}/)[1].replace(/\/\*[\s\S]*?\*\//g, ""));
  // The classic look's --t-... colours are the fallbacks written where they're used.
  const fallback = (name) => all.match(new RegExp(`var\\(${name},(#[0-9a-f]{3,8})\\)`))?.[1];
  classic["--t-pri-h"] = fallback("--t-pri-h");
  classic["--t-red-ink"] = fallback("--t-red-ink");
  const out = { [DEFAULT_THEME]: classic };
  for (const t of THEMES) {
    if (t.id === DEFAULT_THEME) continue;
    out[t.id] = { ...classic, ...vars(themes.match(new RegExp(`:root\\[data-skin=${t.id}\\]\\{([^}]*)\\}`))[1]) };
  }
  return out;
}

test("every look: text is readable on its background (4.5 to 1 or better)", async () => {
  const all = await looks();
  assert.equal(Object.keys(all).length, THEMES.length);
  for (const [look, v] of Object.entries(all)) {
    const pairs = [
      ["white words on a red button", "#ffffff", v["--red"]],
      ["white words on a red button you point at", "#ffffff", v["--t-pri-h"]],
      ["main text on the page", v["--ink"], v["--bg"]],
      ["main text on a card", v["--ink"], v["--raised"]],
      ["quiet text on the page", v["--muted"], v["--bg"]],
      ["quiet text on a card", v["--muted"], v["--raised"]],
      ["gold text on a card", v["--gold"], v["--raised"]],
      ["dark words on gold", DARK, v["--gold"]],
      ["small red words on a card", v["--t-red-ink"], v["--raised"]],
    ];
    for (const [what, fg, bg] of pairs) {
      assert.match(String(fg), /^#[0-9a-f]{3,6}$/i, `${look}: no colour found for ${what}`);
      assert.match(String(bg), /^#[0-9a-f]{3,6}$/i, `${look}: no background found for ${what}`);
      const c = contrast(fg, bg);
      assert.ok(c >= 4.5, `${look}: ${what} is ${fg} on ${bg} = ${c.toFixed(2)} to 1, needs 4.5`);
    }
    // The focus ring (gold) must stand out from the page: 3 to 1 for things that aren't text.
    assert.ok(contrast(v["--gold"], v["--bg"]) >= 3, `${look}: the gold focus ring is too faint on the page`);
  }
});

test("profile accent colours read as text in every look, and dark words read on them", async () => {
  const all = await looks();
  for (const [name, colour] of Object.entries(ACCENT_COLOURS)) {
    assert.ok(contrast(DARK, colour) >= 4.5, `dark words on the ${name} accent: ${contrast(DARK, colour).toFixed(2)}`);
    for (const [look, v] of Object.entries(all)) {
      for (const bg of ["--bg", "--surface"]) assert.ok(contrast(colour, v[bg]) >= 4.5, `${name} accent on ${look} ${bg}: ${contrast(colour, v[bg]).toFixed(2)}`);
    }
  }
});

test("the movie page's own button colour always gets words you can read on it", () => {
  const fill = (n, rgb) => { const px = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) px.set([...rgb, 255], i * 4); return px; };
  for (let r = 0; r <= 255; r += 51) for (let g = 0; g <= 255; g += 51) for (let b = 0; b <= 255; b += 51) {
    const look = paletteFromPixels(fill(64, [r, g, b]));
    const [h, s, l] = look.accent.match(/[\d.]+/g).map(Number);
    const on = bestOn({ h, s: s / 100, l: l / 100 });
    assert.equal(look.onAccent, on.ink, `rgb(${r},${g},${b})`);
    assert.ok(on.ratio >= 4.5, `a poster of rgb(${r},${g},${b}) gives ${look.onAccent} on ${look.accent} = ${on.ratio.toFixed(2)}`);
  }
});

// ---- 2. markup ----------------------------------------------------------------
test("pressed buttons say so the right way (aria-pressed, not aria-selected)", async () => {
  // aria-selected only means something on a tab or a list option. On a plain button a
  // screen reader ignores it, so "which one is on" was never read out.
  const { readdir } = await import("node:fs/promises");
  const bad = [];
  for (const dir of ["src/ui"]) {
    for (const f of await readdir(new URL(`../../${dir}`, import.meta.url), { recursive: true })) {
      if (!f.endsWith(".js")) continue;
      (await read(`${dir}/${f}`)).split("\n").forEach((line, i) => {
        if (line.includes("<button") && line.includes("aria-selected=") && !/role="(tab|option)"/.test(line)) bad.push(`${dir}/${f}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(bad, []);
});

test("the page shell: skip link, named landmarks, a place where toasts are read out", async () => {
  const html = await read("src/index.html");
  const doc = new JSDOM(html).window.document;
  assert.equal(doc.documentElement.lang, "en");
  assert.ok(doc.querySelector("a.skip[href='#view']"), "Skip to content");
  assert.ok(doc.querySelector("main#view"));
  assert.equal(doc.querySelector("nav.tabs").getAttribute("aria-label"), "Main");
  const say = doc.querySelector("#say");
  assert.equal(say.getAttribute("role"), "status");
  assert.equal(say.hasAttribute("hidden"), false, "#say must always be on the page, or the first message is missed");
  assert.equal(doc.querySelector("#toast").hasAttribute("role"), false, "only #say announces, or each message is read twice");
  for (const b of doc.querySelectorAll("button")) assert.ok(b.getAttribute("aria-label") || b.textContent.trim(), `a button in the shell has no name: ${b.outerHTML.slice(0, 80)}`);
});

// A pretend browser can't draw, so the checker's colour rule is off (test 1 does colours).
// "region" and heading order are tidy-up advice, not barriers (test 8 checks heading order by
// hand). Label-in-name runs: a poster's spoken name holds the words on it, so voice control
// finds it by what you see (Dec 16 audit).
const SKIP_RULES = ["color-contrast", "region", "heading-order", "landmark-unique", "page-has-heading-one"];
const axeSource = () => readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

async function openPage() {
  const html = await testPage();
  const vc = new VirtualConsole();
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      // A person with a few movies, saved on this device (no account needed for this build).
      window.localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false }));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, toured: true, entries: {
        "the-dark-knight-2008": { s: "watched", r: 5, at: Date.now() - 86400000 }, "inception-2010": { s: "watched", r: 4.5, at: Date.now() - 2 * 86400000 },
        "the-matrix-1999": { s: "watched", r: 4, at: Date.now() - 3 * 86400000 }, "goodfellas-1990": { s: "want", at: Date.now() - 86400000 },
      } }, reviews: {} }));
    },
  });
  pages.push(dom.window);
  const doc = dom.window.document;
  await shown(doc, "#view h1, #view h2");
  dom.window.eval(await axeSource());
  return { window: dom.window, doc };
}
async function serious(window, where) {
  const res = await window.axe.run(window.document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
    rules: Object.fromEntries(SKIP_RULES.map((r) => [r, { enabled: false }])) });
  return res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${where}: ${v.id} (${v.nodes.length}) ${v.nodes[0].html.slice(0, 140)}`);
}

test("the built page: the accessibility checker finds nothing serious on any main tab, the movie page or Settings", async () => {
  const { window, doc } = await openPage();
  const found = [];
  for (const tab of ["home", "search", "library", "friends", "taste", "stats", "diary"]) {
    window.location.hash = tab;
    await tabReady(doc, tab);
    assert.ok(doc.querySelector("#view").children.length, `#${tab} drew nothing`);
    assert.ok(doc.querySelector('#view h1'), `#${tab} has no main heading`);
    found.push(...await serious(window, `#${tab}`));
  }
  window.location.hash = "library";
  await tabReady(doc, "library");
  doc.querySelector("#view .poster[data-open]").click();
  await shown(doc, "#sheet [role=dialog]");
  await pause(50);
  assert.ok(doc.querySelector("#sheet [role=dialog]"), "the movie page opened");
  found.push(...await serious(window, "movie page"));
  doc.querySelector("#sheet [data-action=close]").click();
  await sheetClosed(doc);
  doc.querySelector(".gear").click();
  await shown(doc, "#settings-panel");
  assert.ok(doc.querySelector("#settings-panel"), "Settings opened");
  found.push(...await serious(window, "Settings"));
  assert.deepEqual(found, []);
});

// ---- 3. the small promises ------------------------------------------------------
test("a toast is also sent to the screen reader's box, and the keyboard's cursor survives a redraw", async () => {
  const { window, doc } = await openPage();
  window.location.hash = "library";
  await tabReady(doc, "library");
  doc.querySelector("#view .poster[data-open]").click();
  await shown(doc, "#sheet [role=dialog]");
  await pause(50);
  // Un-watch and re-mark from the movie page: each shows a toast.
  (await shown(doc, '#sheet [data-status="want"]')).click(); // a Mark button in the movie page's rows
  await until(() => doc.querySelector("#say").textContent, { what: "the toast's words in the screen reader's box" });
  if (!doc.querySelector("#toast").hidden) assert.equal(doc.querySelector("#say").textContent, doc.querySelector("#toast").textContent, "the screen reader hears the same words the pill shows");
  doc.querySelector("#sheet [data-action=close]")?.click();
  await sheetClosed(doc);

  // Search > Filters: press a button with no id. The page redraws; the cursor must stay on it.
  window.location.hash = "search";
  await tabReady(doc, "search");
  doc.querySelector('[data-action="filters-toggle"]')?.click();
  await shown(doc, "#view .seg [data-fstatus]");
  const btn = doc.querySelector("#view .seg [data-fstatus]:not([aria-pressed=true])");
  assert.ok(btn, "Search has its Status buttons");
  const key = btn.dataset.fstatus;
  btn.focus();
  btn.click();
  await shown(doc, `#view .seg [data-fstatus="${key}"][aria-pressed=true]`); // the redraw is done
  const now = doc.activeElement;
  assert.equal(now?.dataset?.fstatus, key, "after the redraw the keyboard's cursor is on the same button, not thrown to the top of the page");
  assert.equal(now.getAttribute("aria-pressed"), "true");
});

// ---- 4. headings in order, dialogs that are allowed to be dialogs (NOD-496) -----------
// A screen reader lists the headings like a table of contents. Jumping from h1 to h3 makes
// it look like a section is missing. axe calls that "moderate", so it's checked here by hand.
function headingSkips(root) {
  let prev = 0;
  const out = [];
  for (const h of root.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    if (h.closest("[hidden]")) continue;
    const level = Number(h.tagName[1]);
    if (prev && level > prev + 1) out.push(`${h.tagName} after H${prev}: "${h.textContent.trim().slice(0, 40)}"`);
    prev = level;
  }
  return out;
}

test("headings never skip a level, and pop-out panels use an element that can be a dialog", async () => {
  const { window, doc } = await openPage();
  const found = [];
  for (const tab of ["home", "search", "library", "friends", "taste", "stats", "diary", "person/christopher-nolan"]) {
    window.location.hash = tab;
    await tabReady(doc, tab.split("/")[0]);
    found.push(...headingSkips(doc.querySelector("#view")).map((s) => `#${tab}: ${s}`));
  }
  window.location.hash = "library";
  await tabReady(doc, "library");
  doc.querySelector("#view .poster[data-open]").click();
  await shown(doc, "#sheet [role=dialog]");
  await pause(50);
  const sheet = doc.querySelector("#movie-sheet");
  assert.equal(sheet.getAttribute("role"), "dialog");
  assert.notEqual(sheet.tagName, "ARTICLE", "an <article> isn't allowed to be a dialog (axe: aria-allowed-role)");
  found.push(...headingSkips(doc.querySelector("#sheet")).map((s) => `movie page: ${s}`));
  assert.deepEqual(found, []);
  for (const f of ["src/ui/movie-page/sheet.js", "src/ui/starter.js", "src/ui/settings/privacy.js", "src/ui/settings/profile-edit.js", "src/ui/views/achievements.js", "src/ui/settings/settings.js"]) {
    assert.doesNotMatch(await read(f), /<(article|aside)[^>]*role="dialog"/, `${f}: use a <div> for role="dialog"`);
  }
});
