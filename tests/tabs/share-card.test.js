// The share card (NOD-435): what goes on it (src/logic/share-card.js), painting it
// (src/ui/share-card/share-card-draw.js, on a pretend canvas that writes down every word painted),
// then the real page (#share).
// The promise under test: a part you switch off is nowhere in the picture.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { buildShareCard, cardWords, defaultParts, cleanName, ownerWord, cardFileName, CARD_PARTS, CARD_SHAPES, NAME_MAX } from "../../src/logic/share-card.js";
import { drawShareCard } from "../../src/ui/share-card/share-card-draw.js";
import { pageTitle } from "../../src/ui/app/chrome.js";
import { testPage } from "../built-page.js";
import { useBrowser } from "../helpers/browser.js";
import { pause, until, timeoutForFakes } from "../wait.js";

const on = (y, month, day = 15) => new Date(y, month - 1, day, 12).getTime();
const w = (r, at) => ({ s: "watched", r, at });
const movie = (id, genres, runtime, extra = {}) => ({ id, title: id.toUpperCase(), year: 2000, genres, runtime, director: "Unknown", cast: [], rating: "R", ...extra });
const MOVIES = new Map([
  movie("heat", ["Crime", "Thriller"], 170, { director: "Michael Mann", cast: ["Al Pacino", "Robert De Niro"] }),
  movie("collateral", ["Crime", "Thriller"], 120, { director: "Michael Mann", cast: ["Tom Cruise"] }),
  movie("insider", ["Drama", "Thriller"], 157, { director: "Michael Mann", cast: ["Al Pacino"] }),
  movie("alien", ["Horror", "Sci-Fi"], 117, { director: "Ridley Scott" }),
  movie("up", ["Animation"], 96, { director: "Pete Docter" }),
  movie("godfather", ["Crime", "Drama"], 175, { director: "Francis Ford Coppola", cast: ["Al Pacino"] }),
  movie("short", ["Comedy"], 80),
].map((m) => [m.id, m]));
const NOW = on(2026, 12, 11);
const ENTRIES = {
  heat: w(5, on(2026, 2, 3)), collateral: w(4, on(2026, 2, 10)), insider: w(4.5, on(2026, 2, 17)),
  alien: w(3, on(2026, 3)), up: w(null, on(2025, 6)), godfather: w(5, on(2025, 7)), short: w(2, on(2025, 8)),
};
const ALL_ON = Object.fromEntries(CARD_PARTS.map((p) => [p.key, true]));
const card = (opts = {}) => buildShareCard({ entries: ENTRIES, byId: MOVIES, now: NOW, parts: ALL_ON, styleLabel: "Generous critic", ...opts });
const words = (c) => cardWords(c).join(" | ");

test("the switches start from your Taste page: hidden sections start off, habits start off for everyone", () => {
  const d = defaultParts();
  assert.deepEqual(Object.keys(d), CARD_PARTS.map((p) => p.key));
  assert.equal(d.numbers && d.ratings && d.posters && d.genres && d.director && d.actor, true);
  assert.equal(d.habits, false, "habits come from the Stats page, which only you see");
  const hid = defaultParts(["ratings", "directors", "stats"]);
  assert.equal(hid.ratings, false);
  assert.equal(hid.director, false);
  assert.equal(hid.numbers, false);
  assert.equal(hid.genres, true);
});

test("everything on: numbers, posters, genres and findings are all there", () => {
  const c = card({ name: "Sam", profile: { favs: ["heat", "alien", "ghost"] } });
  assert.equal(c.enough, true);
  assert.equal(c.owner, "SAM'S");
  assert.equal(c.title, "Taste in movies");
  assert.equal(c.style, "Generous critic");
  assert.deepEqual(c.numbers.map((n) => n.label), ["movies", "hours", "average"]);
  assert.equal(c.numbers[0].value, "7");
  assert.equal(c.posters.label, "Favourites"); // two real favourites (the unknown movie is dropped)
  assert.deepEqual(c.posters.items.map((p) => [p.id, p.stars]), [["heat", 5], ["alien", 3]]);
  assert.equal(c.genres[0].name, "Crime");
  assert.ok(c.genres.length <= 5);
  const keys = c.tiles.map((t) => t.key);
  assert.ok(keys.includes("director") && keys.includes("actor") && keys.includes("month"));
  assert.equal(c.tiles.find((t) => t.key === "director").value, "Michael Mann");
  assert.match(c.tiles.find((t) => t.key === "director").note, /3 movies · 4\.5★/);
});

test("a switched-off part is nowhere on the card", () => {
  const all = words(card());
  for (const needle of ["Michael Mann", "Al Pacino", "Crime", "February 2026", "average", "Generous critic"]) assert.ok(all.includes(needle), `everything on should mention ${needle}`);

  const noDirector = words(card({ parts: { ...ALL_ON, director: false } }));
  assert.ok(!noDirector.includes("Michael Mann"));
  const noActor = words(card({ parts: { ...ALL_ON, actor: false } }));
  assert.ok(!noActor.includes("Al Pacino"));
  const noGenres = card({ parts: { ...ALL_ON, genres: false, ratings: false } });
  assert.deepEqual(noGenres.genres, []);
  assert.ok(!words(noGenres).includes("Crime"));
  const noHabits = words(card({ parts: { ...ALL_ON, habits: false } }));
  assert.ok(!/February|weeks|days?\b/i.test(noHabits), noHabits);
  const noNumbers = card({ parts: { ...ALL_ON, numbers: false, ratings: false } });
  assert.deepEqual(noNumbers.numbers, []);
  const noPosters = card({ parts: { ...ALL_ON, posters: false } });
  assert.equal(noPosters.posters, null);

  const nothing = card({ parts: {} });
  assert.deepEqual(cardWords(nothing), ["MY", "Taste in movies", "moviemarkey.com"]);
});

test("ratings off: no average, no stars, no critic style, no rating in any note, and the posters aren't ranked by rating", () => {
  const c = card({ parts: { ...ALL_ON, ratings: false } });
  assert.deepEqual(c.numbers.map((n) => n.label), ["movies", "hours"]);
  assert.equal(c.style, "");
  assert.ok(c.posters.items.every((p) => p.stars === null));
  assert.equal(c.posters.label, "Lately watched");
  assert.deepEqual(c.posters.items.map((p) => p.id), ["alien", "insider", "collateral", "heat"]);
  assert.ok(!c.tiles.some((t) => t.key === "kind"));
  assert.ok(!/★|\d\.\d/.test(words(c)), words(c));
});

test("a year: its own title, its own numbers, and the best rated of that year as posters", () => {
  const c = card({ year: 2026, profile: { favs: ["godfather"] } });
  assert.equal(c.title, "2026 at the movies");
  assert.equal(c.numbers[0].value, "4");
  assert.equal(c.style, "", "the critic style is an all-time thing");
  assert.equal(c.posters.label, "Top of 2026");
  assert.deepEqual(c.posters.items.map((p) => p.id), ["heat", "insider", "collateral", "alien"]);
  assert.ok(!words(c).includes("GODFATHER"), "a 2025 movie has no place on the 2026 card");
});

test("too few movies: there's no card to draw", () => {
  const c = buildShareCard({ entries: { heat: w(5, on(2026, 2)) }, byId: MOVIES, now: NOW });
  assert.equal(c.enough, false);
  assert.deepEqual(cardWords(c), []);
  assert.equal(buildShareCard().enough, false);
});

test("the name: only what you type, tidied", () => {
  assert.equal(ownerWord(""), "MY");
  assert.equal(ownerWord("  titus "), "TITUS'S");
  assert.equal(cleanName("a\n\tb   c"), "a b c");
  assert.equal(cleanName("x".repeat(80)).length, NAME_MAX);
  assert.equal(cleanName(null), "");
  assert.equal(cardFileName(card({ year: 2026 }), "wide"), "moviemarkey-2026-wide.png");
  assert.equal(cardFileName(card(), "nonsense"), "moviemarkey-taste-story.png");
});

// ---- painting ------------------------------------------------------------------
// A pretend canvas pen: remembers every word it's asked to write, ignores the rest.
function fakePen() {
  const texts = [];
  const pen = { font: "10px x", texts };
  const sizeOf = () => Number(/([\d.]+)px/.exec(pen.font)?.[1] || 10);
  return new Proxy(pen, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "measureText") return (t) => ({ width: String(t).length * sizeOf() * 0.5 });
      if (key === "fillText") return (t) => { texts.push(String(t)); };
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}
// Spaced-out capitals are painted letter by letter, so compare with every space removed.
const squash = (s) => String(s).toUpperCase().replace(/[\s…]/g, "");

test("painting: every shape fits, and paints nothing from a switched-off part", () => {
  const full = card({ name: "Sam" });
  const quiet = card({ name: "Sam", parts: { ...ALL_ON, director: false, actor: false, ratings: false, habits: false } });
  for (const shape of Object.keys(CARD_SHAPES)) {
    const a = fakePen();
    const size = drawShareCard(a, full, { shape });
    assert.ok(size > 0.5, `${shape}: everything on still fits at a readable size (got ${size})`);
    const painted = squash(a.texts.join(""));
    for (const needle of ["SAM'S", "MOVIEMARKEY.COM", "MICHAEL MANN", "CRIME"]) assert.ok(painted.includes(squash(needle)), `${shape} should paint ${needle}`);

    const b = fakePen();
    drawShareCard(b, quiet, { shape });
    const less = squash(b.texts.join(""));
    for (const gone of ["MICHAEL MANN", "AL PACINO", "★", "GENEROUS", "FEBRUARY", "AVERAGE"]) assert.ok(!less.includes(squash(gone)), `${shape} painted ${gone} though its switch is off`);
  }
});

test("painting: with little on the card the rest grows, and odd input can't break it", () => {
  const few = fakePen();
  const big = drawShareCard(few, card({ parts: { numbers: true } }), { shape: "story" });
  const all = drawShareCard(fakePen(), card(), { shape: "story" });
  assert.ok(big > all, "fewer parts should be drawn bigger");
  assert.doesNotThrow(() => drawShareCard(fakePen(), card({ parts: {} }), { shape: "nope", accent: "not-a-colour" }));
});

test("the browser tab is named Share card", () => {
  assert.equal(pageTitle({ tab: "share" }), "Share card · MovieMarkey");
});

// ---- the real page ---------------------------------------------------------
const ATTACK = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const IDS = ["heat-1995", "up-2009", "alien-1979", "the-dark-knight-2008", "inception-2010", "interstellar-2014", "se7en-1995", "fight-club-1999"];

function fakeDb(myIds, { hide = [] } = {}) {
  const year = new Date().getFullYear();
  const mine = Object.fromEntries(myIds.map((id, i) => [id, { s: "watched", r: 3 + (i % 5) / 2, at: new Date(i % 2 ? year : year - 1, 0, 5 + i, 12).getTime() }]));
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, entries: mine, profile: { hide, favs: myIds.slice(0, 4) } } }], movies: [] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { timeoutForFakes(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({ u_me: { name: "Secret Account Name" } }) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}
async function openPage(hash, myIds, opts) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const dom = new JSDOM(html, {
    url: `https://moviemarkey.test/#${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { window.fakeDb = fakeDb(myIds, opts); },
  });
  return { window: dom.window, doc: dom.window.document, errors };
}

test("the page: the picture, the switches, the shapes and the name box all work, and attack text stays text", async () => {
  const { window, doc, errors } = await openPage("share", IDS, { hide: ["directors"] });
  try {
    const canvas = await until(() => doc.querySelector(".share-page #sc-canvas"), { what: "the share card page" });
    assert.equal(canvas.getAttribute("width"), "1080");
    assert.equal(canvas.getAttribute("height"), "1920");
    assert.equal(doc.querySelector('nav [data-tab="taste"]').getAttribute("aria-current"), "page");
    assert.equal(doc.title, "Share card · MovieMarkey");
    // A section hidden on the Taste page starts off here; habits start off for everyone.
    const box = (key) => doc.querySelector(`[data-sc-part="${key}"]`);
    assert.equal(box("director").checked, false);
    assert.equal(box("habits").checked, false);
    assert.equal(box("genres").checked, true);
    // The account's name is never on the card by itself.
    assert.equal(doc.getElementById("sc-name").value, "");
    assert.ok(!doc.querySelector(".share-page").textContent.includes("Secret Account Name"));
    assert.ok(!canvas.getAttribute("aria-label").includes("Secret Account Name"));
    assert.match(canvas.getAttribute("aria-label"), /MY, Taste in movies/);

    // Shape buttons change the picture's real size.
    doc.querySelector('[data-sc-shape="wide"]').click();
    await until(() => doc.getElementById("sc-canvas").getAttribute("width") === "1200", { what: "the wide shape" });
    assert.equal(doc.getElementById("sc-canvas").getAttribute("height"), "630");
    assert.equal(doc.querySelector('[data-sc-shape="wide"]').getAttribute("aria-pressed"), "true");

    // A switch: off takes the words out of the picture's description.
    assert.match(doc.getElementById("sc-canvas").getAttribute("aria-label"), /Top genres|Drama|Action|Sci-Fi|Crime/);
    const genres = box("genres");
    genres.checked = false;
    genres.dispatchEvent(new window.Event("change", { bubbles: true }));
    await until(() => !box("genres").checked && !/Sci-Fi \d|\d+%/.test(doc.getElementById("sc-canvas").getAttribute("aria-label")), { what: "genres to leave the card" });

    // A year button.
    const year = String(new Date().getFullYear());
    doc.querySelector(`[data-sc-year="${year}"]`).click();
    await until(() => doc.getElementById("sc-canvas")?.getAttribute("aria-label").includes(`${year} at the movies`), { what: "the year card" });

    // The name box: attack text is kept as plain text.
    const name = doc.getElementById("sc-name");
    name.value = ATTACK;
    name.dispatchEvent(new window.Event("input", { bubbles: true }));
    doc.querySelector('[data-sc-accent="blue"]').click();
    await until(() => doc.querySelector('[data-sc-accent="blue"]').getAttribute("aria-pressed") === "true", { what: "the blue glow" });
    assert.equal(window.__pwned, undefined, "attack code ran");
    assert.equal(doc.querySelectorAll("img[onerror], [onload]").length, 0, "attack became an element");
    assert.equal(doc.querySelectorAll("body script").length, 1, "an extra <script> was injected");
    assert.ok(doc.getElementById("sc-name").value.length <= NAME_MAX);

    // Save doesn't throw where there's no real canvas (this pretend browser has none).
    doc.querySelector('[data-sc-do="save"]').click();
    await pause(50);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("the page: with too few movies Markey explains, and Taste links to the card once there's enough", async () => {
  const few = await openPage("share", IDS.slice(0, 2));
  try {
    await until(() => few.doc.querySelector(".share-page .taste-empty"), { what: "the empty share page" });
    assert.equal(few.doc.getElementById("sc-canvas"), null);
    assert.match(few.doc.querySelector(".share-page").textContent, /1 more movie/);
    few.window.location.hash = "#taste";
    await until(() => few.doc.querySelector(".taste-page"), { what: "the Taste tab" });
    assert.equal(few.doc.querySelector('.taste-page a[href="#share"]'), null);
  } finally { few.window.close(); }
  const many = await openPage("taste", IDS);
  try {
    await until(() => many.doc.querySelector('.taste-page a[href="#share"]'), { what: "the Share card button on Taste" });
    many.window.location.hash = "#stats";
    await until(() => many.doc.querySelector('.stats-page a[href="#share"]'), { what: "the Share card button on Stats" });
  } finally { many.window.close(); }
});

// A browser with a working canvas, poster pictures that load, and a share sheet and clipboard
// the test controls: Save, Copy and Share all make a real PNG file of the card.
function cardBrowser(window, { blob = true, canShare = true, shareFails = null, copyFails = false } = {}) {
  const log = { downloads: [], shared: [], copied: [], painted: 0 };
  window.HTMLCanvasElement.prototype.getContext = function () { log.painted++; return fakePen(); };
  window.HTMLCanvasElement.prototype.toBlob = function (done) { done(blob ? new window.Blob(["png"], { type: "image/png" }) : null); };
  window.URL.createObjectURL = () => "blob:card";
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = function () { if (this.download) log.downloads.push(this.download); };
  window.ClipboardItem = class { constructor(items) { this.items = items; } };
  Object.defineProperty(window.navigator, "clipboard", { value: { write: async (items) => { if (copyFails) throw new Error("blocked"); log.copied.push(items); } } });
  Object.defineProperty(window.navigator, "canShare", { value: () => canShare });
  Object.defineProperty(window.navigator, "share", { value: async (what) => { if (shareFails) throw shareFails; log.shared.push(what); } });
  window.document.fonts = { load: async () => [] };
  return log;
}

async function openCard(t, options = {}) {
  let log;
  const html = await testPage();
  const vc = new VirtualConsole();
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#share", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { window.fakeDb = fakeDb(IDS); log = cardBrowser(window, options); },
  });
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  await until(() => doc.querySelector(".share-page #sc-canvas"), { what: "the share card page" });
  const said = (text) => until(() => doc.querySelector("#toast")?.textContent === text, { what: `the toast "${text}"` });
  return { window: dom.window, doc, log, said };
}

test("the page: the card is painted, and Save downloads it as a PNG", async (t) => {
  const { doc, log, said } = await openCard(t);
  await until(() => log.painted > 0, { what: "the card to be painted" });
  doc.querySelector('[data-sc-do="save"]').click();
  await said("Picture saved");
  assert.equal(log.downloads.length, 1);
  assert.match(log.downloads[0], /\.png$/);
});

test("the page: Share hands the picture to the phone's share menu, or saves it where there is none", async (t) => {
  const phone = await openCard(t);
  phone.doc.querySelector('[data-sc-do="share"]').click();
  await until(() => phone.log.shared.length === 1, { what: "the share menu" });
  assert.equal(phone.log.shared[0].title, "My MovieMarkey card");
  assert.equal(phone.log.shared[0].files[0].type, "image/png");
  assert.equal(phone.log.downloads.length, 0);

  const laptop = await openCard(t, { canShare: false });
  laptop.doc.querySelector('[data-sc-do="share"]').click();
  await laptop.said("Saved the picture, ready to send");
  assert.equal(laptop.log.downloads.length, 1);
});

test("the page: closing the share menu says nothing; a broken share falls back to saving", async (t) => {
  const closed = await openCard(t, { shareFails: Object.assign(new Error("closed"), { name: "AbortError" }) });
  closed.doc.querySelector('[data-sc-do="share"]').click();
  closed.doc.querySelector('[data-sc-do="save"]').click();
  await closed.said("Picture saved");
  assert.equal(closed.log.downloads.length, 1, "only Save downloaded; the closed share menu did nothing");

  const broken = await openCard(t, { shareFails: new Error("NotAllowedError") });
  broken.doc.querySelector('[data-sc-do="share"]').click();
  await broken.said("Saved the picture, ready to send");
});

test("the page: Copy puts the picture on the clipboard, and says what to do when it can't", async (t) => {
  const ok = await openCard(t);
  ok.doc.querySelector('[data-sc-do="copy"]').click();
  await ok.said("Picture copied");
  assert.equal(ok.log.copied[0][0].items["image/png"].type, "image/png");

  const blocked = await openCard(t, { copyFails: true });
  blocked.doc.querySelector('[data-sc-do="copy"]').click();
  await blocked.said("Couldn't copy. Use Save picture instead.");
});

test("the page: when the picture can't be made, it says so instead of saving a blank file", async (t) => {
  const { doc, log, said } = await openCard(t, { blob: false });
  doc.querySelector('[data-sc-do="save"]').click();
  await said("Couldn't make the picture. Try again.");
  assert.equal(log.downloads.length, 0);
});

// The test pages have no poster pictures, so this one calls the card's code straight: the
// real posters are fetched "with permission" (or Save would fail) and painted once loaded.
test("painting: real posters are fetched with permission, painted once they load, and skipped if they fail", async (t) => {
  const images = [], frames = [];
  class Image { constructor() { images.push(this); } }
  const { window, document } = useBrowser(t, { html: '<main id="view"></main>', extra: { Image, requestAnimationFrame: (f) => frames.push(f) } });
  const drawn = [];
  window.HTMLCanvasElement.prototype.getContext = () => new Proxy(fakePen(), { get: (pen, key) => (key === "drawImage" ? (img) => drawn.push(img.src) : pen[key]) });
  const { usePosters } = await import("../../src/ui/dom.js");
  usePosters(new Map([["heat", "/heat.jpg"], ["alien", "/alien.jpg"]]));
  const { bindShareCard } = await import("../../src/ui/share-card/share-card-events.js");
  const ui = { tab: "share" };
  const ctx = { ui, state: { me: { entries: ENTRIES, profile: { favs: ["heat", "alien", "up", "godfather"] } } }, byId: MOVIES, taste: {} };
  bindShareCard({ ui, render() {}, toast() {}, getCtx: () => ctx });
  document.getElementById("view").innerHTML = '<canvas id="sc-canvas" width="1080" height="1920"></canvas>';
  await pause(0); // the page watcher hears the new canvas
  assert.equal(frames.length, 1, "painting waits for the next frame");
  frames.shift()();
  assert.deepEqual(images.map((i) => i.src), ["https://image.tmdb.org/t/p/w780/heat.jpg", "https://image.tmdb.org/t/p/w780/alien.jpg"], "only movies with a poster");
  assert.ok(images.every((i) => i.crossOrigin === "anonymous"), "with permission, so the canvas can still be saved");
  assert.deepEqual(drawn, [], "not loaded yet: the drawn posters stand in");
  images[0].onload();
  images[1].onerror();
  frames.shift()();
  assert.deepEqual(drawn, ["https://image.tmdb.org/t/p/w780/heat.jpg"], "the loaded one is painted, the broken one stays drawn");
  assert.equal(images.length, 2, "each picture is fetched once");
  ui.tab = "home";
  document.getElementById("view").innerHTML = '<canvas id="sc-canvas"></canvas>';
  await pause(0);
  assert.equal(frames.length, 0, "off the Share page: nothing is painted");
});
