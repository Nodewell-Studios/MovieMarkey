// Easy phones (NOD-463: starter tips and big tap targets):
//   - tipFor(): which tab's tip shows, and when it stays away (tutorial first, panels, off)
//   - in the real built page: Home shows its tip, "Got it" puts it away for good (saved on
//     this device only), and Settings has the switch that brings them back
//   - the CSS: on touch screens buttons, menus and text links answer to a 44px thumb
//   - grey subtitle lines under headings fold into an ⓘ (ui/info.js)
//   - Text size: no raw 100vw in any style (it would slide the page sideways when zoomed)
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { readdir } from "node:fs/promises";
import { tipFor, TIPS } from "../src/ui/tips.js";
import { testPage } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await wait(50); return ok(); };
const me = { joinedAt: 1, welcomed: true, entries: { "heat-1995": { s: "watched", r: 4, at: 2 } } };
const on = { tips: true, tipsSeen: {} };

test("tipFor: one tip per main tab, until you put it away", () => {
  for (const tab of ["home", "search", "library", "friends", "taste"]) {
    const t = tipFor({ tab, prefs: on, me, signedIn: true, panelOpen: false });
    assert.equal(t?.tab, tab);
    assert.ok(TIPS[tab].text.includes("Try it"), `${tab} says what to try`);
  }
  assert.equal(tipFor({ tab: "home", prefs: { tips: true, tipsSeen: { home: true } }, me, signedIn: true }), null, "seen = gone");
  assert.equal(tipFor({ tab: "home", prefs: { tips: false, tipsSeen: {} }, me, signedIn: true }), null, "tips off");
  assert.equal(tipFor({ tab: "home", prefs: on, me, signedIn: true, panelOpen: true }), null, "not over an open movie or Settings");
  assert.equal(tipFor({ tab: "home", prefs: on, me, signedIn: false }), null, "not on the sign-in screen");
  assert.equal(tipFor({ tab: "stats", prefs: on, me, signedIn: true }), null, "only the five main tabs");
  assert.equal(tipFor({ tab: "home", prefs: on, me: { joinedAt: 1 }, signedIn: true }), null, "a brand-new account gets the tutorial first");
  assert.equal(tipFor({ tab: "search", prefs: on, me, signedIn: true, visitTip: "home" }), null, "one tip per visit");
  assert.equal(tipFor({ tab: "home", prefs: on, me, signedIn: true, visitTip: "home" })?.tab, "home", "the visit's tip can come back after a panel closes");
  assert.doesNotMatch(TIPS.home.text, /big title/, "a brand-new account has no big title yet");
});

function fakeDb() {
  const rows = { people: [{ id: "u_me", data: me }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: "Titus" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

test("the built page: Home's tip shows once, Got it saves it on this device, Settings brings tips back", async () => {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  // A new visit = a fresh page that keeps this device's saved prefs.
  const visit = (hash, device) => new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(); if (device) w.localStorage.setItem("moviemarkey:device", device); } });
  let { window } = visit("#home"); let doc = window.document;
  assert.ok(await until(() => doc.querySelector("#tip:not([hidden]) [data-tip-done=home]")), "Home's tip is showing");
  assert.match(doc.querySelector("#tip").textContent, /This is Home/);

  doc.querySelector("#tip [data-tip-done=home]").click();
  assert.ok(doc.querySelector("#tip").hidden, "Got it put it away");
  const saved = JSON.parse(window.localStorage.getItem("moviemarkey:device"));
  assert.equal(saved.tipsSeen.home, true, "remembered on this device");

  window.location.hash = "#search";
  await wait(300);
  assert.ok(doc.querySelector("#tip").hidden, "one tip per visit: Search waits for the next visit");

  // Next visit: Search's tip shows; Home's stays away.
  const device = window.localStorage.getItem("moviemarkey:device");
  window.close();
  ({ window } = visit("#search", device)); doc = window.document;
  assert.ok(await until(() => doc.querySelector("#tip:not([hidden]) [data-tip-done=search]")), "Search has its own tip");
  window.location.hash = "#home";
  assert.ok(await until(() => doc.querySelector("#tip").hidden), "Home's tip stays away");

  doc.querySelector("#tip [data-tip-off]")?.click(); // nothing showing: no-op
  window.location.hash = "#search";
  assert.ok(await until(() => doc.querySelector("#tip:not([hidden]) [data-tip-off]")));
  doc.querySelector("#tip [data-tip-off]").click();
  assert.equal(JSON.parse(window.localStorage.getItem("moviemarkey:device")).tips, false, "Turn off tips turns them all off");

  doc.querySelector(".gear").click();
  assert.ok(await until(() => doc.querySelector("#set-tips")), "Settings has the Starter tips switch");
  assert.equal(doc.querySelector("#set-tips").checked, false);

  // Settings: section notes and the grey line under each row fold into ⓘ; the TMDB credit stays
  const side = doc.querySelector("#sheet");
  assert.ok(side.querySelector(".set-note.info-shut"), "section notes are folded");
  assert.ok(side.querySelector(".set-row > .meta.info-shut"), "a row's grey line is folded");
  assert.ok(side.querySelector(".set-row .info-i"), "and its ⓘ sits by the row's name");
  assert.notEqual(side.querySelector(".credit .meta")?.classList.contains("info-say"), true, "TMDB's credit must stay on show");
  assert.equal(side.querySelectorAll(".info-say:not(.info-shut)").length, 0, "nothing folded is showing");

  // Text size: pick Large, the page gets data-textsize and it's saved on this device
  doc.querySelector("[data-textpick=large]").click();
  assert.equal(doc.documentElement.getAttribute("data-textsize"), "large");
  assert.equal(JSON.parse(window.localStorage.getItem("moviemarkey:device")).textSize, "large");
  doc.querySelector("[data-textpick=normal]").click();
  assert.equal(doc.documentElement.hasAttribute("data-textsize"), false, "Normal = page exactly as before");
  doc.querySelector('#sheet [data-action="close"]')?.click();

  // Info icons: Home's grey row notes are folded into an ⓘ; tapping it shows the words
  window.location.hash = "#home";
  assert.ok(await until(() => doc.querySelector("#view .info-i")), "Home's row notes became ⓘ icons");
  const i = doc.querySelector("#view .info-i");
  const say = doc.getElementById(i.dataset.info);
  assert.ok(say.classList.contains("info-shut") && say.textContent.trim(), "the words are folded away, not deleted");
  i.click();
  assert.equal(say.classList.contains("info-shut"), false, "tap shows them");
  assert.equal(i.getAttribute("aria-expanded"), "true");
  i.click();
  assert.ok(say.classList.contains("info-shut"), "tap again hides them");
  assert.deepEqual(errors, []);
  window.close();
});

test("CSS: on touch screens buttons, menus and text links are at least 44px to tap", async () => {
  const css = await readFile(new URL("../src/styles/screens-more.css", import.meta.url), "utf8");
  const blocks = css.split("@media (pointer:coarse){").slice(1).join("");
  assert.match(blocks, /\.btn,\.btn\.sm,\.btn\.xs[^{]*select,\.link[^{]*\{min-height:44px\}/);
  assert.match(blocks, /\.link::after[^{]*\{content:"";position:absolute;inset:-12px -6px\}/);
  assert.doesNotMatch(blocks.split("easy phones")[1] || "", /\.bb-dot::after/, "the billboard dots draw with ::after");
  const tips = await readFile(new URL("../src/styles/easy-use.css", import.meta.url), "utf8");
  assert.match(tips, /\.sheet \.sh-tools \.x\{width:52px;height:52px/, "a movie's Share and ✕ are big");
  assert.doesNotMatch(tips.replace(/box-shadow:[^;}]*/g, ""), /#[0-9a-f]{3,8}\b/i, "tips use the theme colours");
});

test("Text size: no raw 100vw in any style (zoom would make it wider than the screen)", async () => {
  const dir = new URL("../src/styles/", import.meta.url);
  for (const f of (await readdir(dir)).filter((n) => n.endsWith(".css"))) {
    const css = (await readFile(new URL(f, dir), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
    const raw = css.replace(/var\(--vw100,100vw\)/g, "").replace(/calc\(100vw \/ 1\.\d+\)/g, "");
    // the theme header light (themes.css, mm-sweep) is clipped by html[data-textsize] .top in easy-use.css
    const left = raw.replace(/@keyframes mm-sweep\{[^\n]*\}\}/, "");
    assert.doesNotMatch(left, /\b100vw\b/, `${f}: write var(--vw100,100vw) instead of 100vw`);
  }
});

test("A movie: long titles wrap around the big Share and ✕, and its own facts never fold", async () => {
  const css = await readFile(new URL("../src/styles/easy-use.css", import.meta.url), "utf8");
  assert.match(css, /\.sheet \.sh-info::before\{content:"";float:right;width:84px;height:50px\}/, "an invisible box keeps the title's first lines clear of the buttons");
  const js = await readFile(new URL("../src/ui/info.js", import.meta.url), "utf8");
  assert.match(js, /\.sh-head"\)/, "a movie's header (Directed by) is skipped");
});
