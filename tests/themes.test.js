// The theme picker (src/logic/themes.js, src/styles/themes.css, src/ui/theme-picker.js).
// Checks the list and the colours agree, the classic look can't be changed by a theme,
// and that picking a look in the real built page changes it and remembers it.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { THEMES, DEFAULT_THEME, cleanTheme, themeById, nextTheme } from "../src/logic/themes.js";
import { privacyView } from "../src/ui/privacy.js";
import { websitePage } from "./built-page.js";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
const others = THEMES.filter((t) => t.id !== DEFAULT_THEME);

// Every page a test opens is closed when the test ends, pass or fail (an open page
// keeps the whole test run alive).
const pages = [];
afterEach(() => { for (const w of pages.splice(0)) w.close(); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(25)) if (check()) return;
  assert.fail(`never happened: ${what}`);
}

// One theme's block in themes.css, as { "--bg": "#0b0b0b", ... }.
function blockOf(css, id) {
  const m = css.match(new RegExp(`:root\\[data-skin=${id}\\]\\{([^}]*)\\}`));
  assert.ok(m, `themes.css has no block for "${id}"`);
  return Object.fromEntries(m[1].split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]));
}

test("the list: five looks, the classic one first, ids safe to put in the page", () => {
  assert.equal(THEMES.length, 5);
  assert.equal(THEMES[0].id, DEFAULT_THEME);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  for (const t of THEMES) {
    assert.match(t.id, /^[a-z]+$/);
    assert.ok(t.name && t.blurb);
    for (const k of ["bar", "bar2", "bg", "card", "ink", "accent", "star"]) assert.match(t[k], /^#[0-9a-f]{6}$/, `${t.id}.${k}`);
    assert.ok(["bulbs", "line", "film", "glow"].includes(t.strip));
  }
});

test("anything that isn't a known look becomes the classic one", () => {
  assert.equal(cleanTheme("noir"), "noir");
  for (const bad of [undefined, null, 5, "", "light", "__proto__", "constructor", '"><script>']) assert.equal(cleanTheme(bad), DEFAULT_THEME);
  assert.equal(themeById("nope").id, DEFAULT_THEME);
  assert.equal(nextTheme(THEMES.at(-1).id), THEMES[0].id, "the arrow keys wrap round");
  assert.equal(nextTheme(THEMES[0].id, -1), THEMES.at(-1).id);
});

test("every look has its colours, and they all set the same pieces", async () => {
  const css = await read("src/styles/themes.css");
  assert.equal(css.includes(`data-skin=${DEFAULT_THEME}`), false, "the classic look must have no rules: it is the page with no theme on");
  const used = new Set();
  for (const f of ["base", "components", "sheet", "themes"]) for (const m of (await read(`src/styles/${f}.css`)).matchAll(/var\((--t-[a-z0-9-]+)/g)) used.add(m[1]);
  const first = Object.keys(blockOf(css, others[0].id)).sort();
  for (const t of others) {
    const block = blockOf(css, t.id);
    assert.deepEqual(Object.keys(block).sort(), first, `${t.id} sets different pieces from ${others[0].id}`);
    for (const v of ["--bg", "--surface", "--raised", "--line", "--ink", "--muted", "--red", "--red-d", "--gold", ...used]) assert.ok(block[v], `${t.id} is missing ${v}`);
    // The picker's small preview must show the real colours.
    assert.equal(block["--red"], t.accent, `${t.id}: preview accent`);
    assert.equal(block["--gold"], t.star, `${t.id}: preview highlight`);
    assert.equal(block["--raised"], t.card, `${t.id}: preview panel`);
    assert.equal(block["--ink"], t.ink, `${t.id}: preview text`);
  }
  // Every theme name used in the stylesheet is a real theme.
  for (const m of css.matchAll(/data-skin=([a-z]+)/g)) assert.ok(others.some((t) => t.id === m[1]), `themes.css styles an unknown look "${m[1]}"`);
});

test("the classic look is untouched: every theme variable carries the original colour as its fallback", async () => {
  for (const f of ["base", "components", "sheet"]) {
    const css = await read(`src/styles/${f}.css`);
    for (const m of css.matchAll(/var\(--t-[a-z0-9-]+(.)/g)) assert.equal(m[1], ",", `${f}.css uses a theme variable with no fallback, so the classic look would lose that colour`);
    assert.equal(css.includes("data-skin"), false);
  }
});

test("the page puts a saved look on before it first draws, for exactly the looks that exist", async () => {
  const html = await read("src/index.html");
  const m = html.match(/\/\^\(([a-z|]+)\)\$\/\.test\(k\)/);
  assert.ok(m, "src/index.html lost its early theme line");
  assert.deepEqual(m[1].split("|").sort(), others.map((t) => t.id).sort());
  assert.ok(html.includes('localStorage.getItem("moviemarkey:device")'));
  assert.ok(html.indexOf("<!--CSS-->") < html.indexOf("data-skin"), "it runs in the head");
});

test("What we store and the Privacy Policy both say the theme stays on the device", async () => {
  for (const web of [true, false]) assert.match(privacyView({}, web), /On this device only[\s\S]*the theme you picked/);
  assert.match(await read("site/privacy.html"), /settings on your device[^<]*which theme you picked/);
});

for (const [name, file] of [["v1", "dist/index.html"], ["the website", "dist/v2/index.html"]]) {
  test(`${name}: a look saved earlier is on from the first moment`, async () => {
    const dom = new JSDOM(file.includes("v2") ? await websitePage() : await read(file), {
      url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
      beforeParse(window) { window.localStorage.setItem("moviemarkey:device", JSON.stringify({ theme: "neon", muted: true })); },
    });
    pages.push(dom.window);
    assert.equal(dom.window.document.documentElement.getAttribute("data-skin"), "neon");
  });
}

test("picking a look in Settings changes the page, remembers it, and the classic one takes it off again", async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e.message));
  const dom = new JSDOM(await read("dist/index.html"), {
    url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    // A tampered save must not get onto the page.
    beforeParse(window) { window.localStorage.setItem("moviemarkey:device", JSON.stringify({ theme: '"><img src=x>', muted: true })); },
  });
  const { window } = dom;
  pages.push(window);
  const doc = window.document;
  const root = doc.documentElement;
  const saved = () => JSON.parse(window.localStorage.getItem("moviemarkey:device") || "{}").theme;

  await until(() => doc.querySelector(".gear") && !doc.querySelector("#view .skel"), "the app drew");
  assert.equal(root.hasAttribute("data-skin"), false, "a bad saved theme is ignored");
  doc.querySelector(".gear").click();
  await until(() => doc.querySelector(".side .themes"), "Settings opened with the picker");

  const cards = [...doc.querySelectorAll(".side [data-theme-pick]")];
  assert.deepEqual(cards.map((c) => c.dataset.themePick), THEMES.map((t) => t.id));
  const card = (id) => doc.querySelector(`[data-theme-pick="${id}"]`);
  assert.equal(card(DEFAULT_THEME).getAttribute("aria-checked"), "true");
  assert.equal(doc.querySelectorAll('.themes [tabindex="0"]').length, 1, "Tab lands on one card only");

  card("noir").click();
  assert.equal(root.getAttribute("data-skin"), "noir");
  assert.equal(saved(), "noir");
  assert.equal(card("noir").getAttribute("aria-checked"), "true");
  assert.equal(card(DEFAULT_THEME).getAttribute("aria-checked"), "false");
  assert.equal(doc.querySelector("#theme-say").textContent, themeById("noir").blurb);
  assert.equal(doc.querySelector("#toast").textContent, "Theme: Noir");
  assert.equal(JSON.parse(window.localStorage.getItem("moviemarkey:device")).muted, true, "the other device settings are kept");

  // Arrow keys move through the looks like a radio group.
  card("noir").dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
  assert.equal(root.getAttribute("data-skin"), nextTheme("noir"));
  assert.equal(doc.activeElement, card(nextTheme("noir")));
  doc.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
  assert.equal(root.hasAttribute("data-skin"), false, "the classic look removes the theme from the page");
  assert.equal(saved(), DEFAULT_THEME);

  // Still on after Settings is drawn again.
  card("emerald").click();
  doc.querySelector("#set-motion").click();
  await until(() => card("emerald")?.getAttribute("aria-checked") === "true", "the picker still shows the look after a redraw");
  assert.equal(root.getAttribute("data-skin"), "emerald");
  assert.deepEqual(errors, []);
});

test("the website tints the phone's status bar to match the look", async () => {
  const dom = new JSDOM(await websitePage(), {
    url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    beforeParse(window) { window.localStorage.setItem("moviemarkey:device", JSON.stringify({ theme: "midnight", muted: true })); },
  });
  pages.push(dom.window);
  const meta = dom.window.document.querySelector('meta[name="theme-color"]');
  await until(() => meta.getAttribute("content") === themeById("midnight").bar, "the status bar colour followed the theme");
});
