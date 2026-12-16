// Phone behaviour, tested in the real built page (dist/site/index.html) with a pretend database:
//   - Back closes an open movie and stays on the same tab
//   - closing with ✕ leaves no spare place behind in the browser's Back list
//   - on a phone-sized screen, Search has no giant "Top result": the best match is the
//     first card in the grid
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage, homeReady, tabReady, redrawn } from "../built-page.js";
import { pause, until, timeoutForFakes } from "../wait.js";

// Checks again every 50ms for up to 3 seconds. A fixed wait fails at random on a busy
// GitHub runner (this one did on PR 63); waiting for the thing itself doesn't.

function fakeDb() {
  const entries = { "heat-1995": { s: "watched", r: 4, at: 2 }, "up-2009": { s: "watched", r: 3, at: 2 }, "alien-1979": { s: "watched", r: 5, at: 2 } };
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: "Titus" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

// phone: true pretends the screen is phone-sized (the simulated browser has no screen).
async function page({ phone = false } = {}) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fakeDb = fakeDb();
      w.matchMedia = (q) => ({ matches: phone && /max-width:\s*759px/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
    } });
  await homeReady(dom.window.document);
  return { window: dom.window, doc: dom.window.document, errors };
}
const type = (window, el, text) => redrawn(window.document, () => { el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true })); });
const panel = (doc) => doc.querySelector("#sheet .sheet, #sheet .side");

test("Back closes an open movie and stays on the same tab", async () => {
  const { window, doc, errors } = await page();
  window.location.hash = "#library";
  await tabReady(doc, "library");
  const before = window.history.length;
  doc.querySelector("#view [data-open]").click();
  assert.ok(await until(() => panel(doc), { what: "the movie to open" }), "the movie is open");
  assert.equal(window.history.length, before + 1, "opening a movie adds one spare place to the Back list");

  window.history.back();
  await until(() => panel(doc) === null, { what: "Back to close the movie" });
  assert.equal(window.location.hash, "#library", "and the tab did not change");

  // Opening one movie from inside another (More like this) is still one Back away from closed.
  doc.querySelector("#view [data-open]").click();
  await until(() => panel(doc), { what: "the movie to open" });
  const inside = doc.querySelector("#sheet .shelf [data-open]");
  if (inside) { inside.click(); await pause(60); }
  window.history.back();
  await until(() => panel(doc) === null, { what: "one Back to close it, however many movies were opened inside" });
  assert.equal(window.location.hash, "#library");
  assert.deepEqual(errors, []);
  window.close();
});

test("Closing with ✕ uses up the spare place, so the next Back goes to the last tab", async () => {
  const { window, doc, errors } = await page();
  const tabIs = (t) => doc.querySelector(`nav [data-tab="${t}"]`)?.getAttribute("aria-current") === "page";
  window.location.hash = "#search";
  await until(() => tabIs("search"));
  window.location.hash = "#library";
  await until(() => tabIs("library") && doc.querySelector("#view [data-open]"));
  doc.querySelector("#view [data-open]").click();
  await until(() => window.history.state?.mmPanel);
  assert.ok(window.history.state?.mmPanel, "the spare place is marked");
  doc.querySelector('#sheet [data-action="close"]').click();
  // Asks again until the movie has closed (up to 3 seconds), instead of one fixed half-second
  // wait: on GitHub's busy test machine the close sometimes took longer and the test failed at random.
  await until(() => panel(doc) === null && !window.history.state?.mmPanel);
  assert.equal(panel(doc), null, "✕ closed the movie");
  assert.ok(!window.history.state?.mmPanel, "the spare place is gone again");
  assert.equal(window.location.hash, "#library");

  window.history.back();
  await until(() => window.location.hash === "#search");
  assert.equal(window.location.hash, "#search", "one Back goes to the tab before, not a dead press");

  // Settings closes with Back too.
  doc.querySelector('[data-action="settings-open"]').click();
  await until(() => doc.querySelector("#sheet .side"));
  assert.ok(doc.querySelector("#sheet .side"), "Settings is open");
  assert.ok(await until(() => window.history.state?.mmPanel), "Settings has its spare place too");
  window.history.back();
  assert.ok(await until(() => panel(doc) === null), "Back closed Settings");
  assert.equal(window.location.hash, "#search");
  assert.deepEqual(errors, []);
  window.close();
});

// After ✕ the app asks the browser to step off the movie's spare place, and the browser
// answers a moment later (longer on a busy phone). A movie opened in that moment must stay.
test("a movie opened right after closing another stays open: the late step back doesn't shut it", async () => {
  const { window, doc, errors } = await page();
  await until(() => doc.querySelector("#view [data-open]"));
  // A slow browser: it steps back only when this test lets it (a busy phone answers late).
  const back = window.history.back.bind(window.history);
  let asked = 0;
  let late = null;
  let popped = 0;
  window.addEventListener("popstate", () => { popped += 1; });
  window.history.back = () => { asked += 1; late = back; };
  doc.querySelector("#view [data-open]").click();
  await until(() => panel(doc) && window.history.state?.mmPanel);
  doc.querySelector('#sheet [data-action="close"]').click();
  assert.ok(await until(() => asked === 1 && panel(doc) === null), "closed, and the step back is on its way");

  doc.querySelector("#view [data-open]").click();
  assert.ok(await until(() => panel(doc)), "the next movie opens");
  late(); // the step back lands now
  await until(() => popped === 1, { what: "the late step back" });
  await pause(50); // the app's turn after it
  assert.ok(panel(doc), "and is still open after the step back landed");
  assert.ok(window.history.state?.mmPanel, "with a spare place of its own");
  window.history.back = back;
  window.history.back();
  assert.ok(await until(() => panel(doc) === null), "so Back closes it");
  assert.deepEqual(errors, []);
  window.close();
});

test("Search on a phone: no giant Top result, the best match is the first card", async () => {
  const { window, doc, errors } = await page({ phone: true });
  window.location.hash = "#search";
  await until(() => doc.querySelector("#q"));
  await type(window, doc.querySelector("#q"), "Alien");
  await until(() => doc.querySelector("#view .results .grid.cards .card [data-open]"));
  assert.equal(doc.querySelector("#view .hero.compact"), null, "no spotlight on a phone");
  const first = doc.querySelector("#view .results .grid.cards .card [data-open]");
  assert.equal(first?.dataset.open, "alien-1979", "the best match leads the grid, so it isn't lost");
  assert.match(doc.querySelector("#view .results .sec-h h2").textContent, /^Results for/, "the heading doesn't say More results when nothing sits above it");
  assert.deepEqual(errors, []);
  window.close();
});
