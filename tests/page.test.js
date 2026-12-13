// Loads the REAL built page (dist/index.html) in a simulated browser, with a pretend
// Claude database holding a "friend" whose data is full of attack text. Then it
// clicks through every tab and checks:
//   - no attack text ran or became a real HTML element
//   - the privacy gate locks reviews of movies you haven't watched
//   - the page never crashed
// `npm test` builds the page first, so this always tests the latest code.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";

// Every page a test opens is closed when that test ends, pass or fail.
// If you do this: let a failed test leave its page open
// Then this happens: the page's timers keep running, the test file never exits, and the
// whole test run (and a publish) freezes until GitHub gives up after 10 minutes.
const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });

const ATTACK = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// What the page has saved on this device, once `ready(saved)` is true.
// The page saves half a second after a change (SAVE_DELAY in src/store/store.js). A fixed
// wait of 700ms was only 200ms more than that, and on a busy test machine the save came
// later, so the test read "nothing saved yet" and failed at random. This asks again every
// 25ms instead, and gives up with a clear message after 10 seconds.
async function savedWhen(window, ready, what) {
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(25)) {
    saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
    try { if (saved && ready(saved)) return saved; } catch { /* that part isn't saved yet */ }
  }
  assert.fail(`the page never saved ${what}; it last saved ${JSON.stringify(saved?.me ?? null).slice(0, 300)}`);
}

function fakeClaude() {
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: ["u_evil"], entries: { "heat-1995": { s: "watched", r: 4, at: 2 }, "up-2009": { s: "watched", r: 3, at: 2 }, "alien-1979": { s: "watched", r: 5, at: 2 } } } },
      { id: "u_stranger", data: { joinedAt: 1, friends: ["u_me"] } }, // a friend request, name is attack text
      { id: "u_evil", data: {
        joinedAt: 1,
        friends: ["u_me"],
        tasteSummary: ATTACK,
        starter: { love: [ATTACK] },
        entries: {
          "heat-1995": { s: "watched", r: 4.5, at: 3 },
          "up-2009": { s: "watched", r: 2, at: 3 },
          "alien-1979": { s: "watched", r: 5, at: 3 },
          "evil-1": { s: "watched", r: 5, at: 4 },
          "nope-2022": { s: "watched", r: 4, at: 5 },
        },
      } },
    ],
    "people/u_evil/reviews": [
      { id: "heat-1995", data: { text: `Seen-together review ${ATTACK}`, at: 3 } },
      { id: "nope-2022", data: { text: "SPOILER: the ending is ...", at: 5 } },
    ],
    "people/u_evil/sent": [{ id: "r1", data: { to: "u_me", movieId: "evil-1", note: ATTACK, at: 9 } }],
    movies: [{ id: "evil-1", data: { title: ATTACK, year: 2020, genres: ["Horror"], director: ATTACK } }],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { setTimeout(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const doc = (path) => ({
    set: async () => {},
    delete: async () => {},
    get: async () => (path === "details/heat-1995"
      ? { exists: true, data: () => ({ overview: ATTACK, cast: [{ name: ATTACK, role: ATTACK }], tags: [ATTACK], trailer: "Ab_c-12345Z" }) }
      : path === "details/evil-1"
        ? { exists: true, data: () => ({ overview: "Evil.", cast: [], tags: [], trailer: `x" onmouseover="${ATTACK}` }) }
        : { exists: false, data: () => undefined }),
  });
  const user = {
    id: async () => "u_me",
    can: async () => true,
    profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: ATTACK, avatarUrl: `javascript:alert(1)${ATTACK}` }])),
  };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

test("attack text from a friend never runs, and the privacy gate holds", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));

  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) { window.claude = fakeClaude(); },
  });
  const { window } = dom;
  const doc = window.document;
  window.addEventListener("error", (e) => errors.push(String(e.message)));
  // Checked after EVERY step: each screen is replaced by the next one.
  let checks = 0;
  const checkClean = (where) => {
    checks += 1;
    assert.equal(window.__pwned, undefined, `attack code ran (${where})`);
    assert.equal(doc.querySelectorAll("img[onerror], [onload], [onmouseover]").length, 0, `attack became an element (${where})`);
    assert.equal(doc.querySelectorAll("body script").length, 1, `an extra <script> was injected (${where})`);
    for (const a of doc.querySelectorAll("a[href]")) assert.match(a.getAttribute("href"), /^(#|https:\/\/|(privacy|terms|faq)\.html$)/, `unsafe link (${where})`);
  };
  const click = async (sel) => {
    const el = doc.querySelector(sel);
    assert.ok(el, `missing ${sel}`);
    el.click();
    await wait(80);
    checkClean(sel);
  };
  await wait(300);

  // Visit every tab, open a friend, open movies, open the privacy panel.
  for (const tab of ["home", "search", "library", "friends", "taste"]) {
    window.location.hash = `#${tab}`;
    await wait(80);
    assert.ok(doc.querySelector("#view section"), `${tab} drew nothing`);
    checkClean(tab);
  }
  window.location.hash = "#friends";
  await wait(80);
  assert.ok(doc.querySelector('[data-action="friend-add"][data-id="u_stranger"]'), "the request should show with Accept");
  checkClean("friends list with a request");
  await click('[data-friend="u_evil"]');
  const friendPage = doc.querySelector("#view").textContent;

  // Friends read all reviews (NOD-479): Heat (both watched) and Nope (only they watched).
  assert.ok(friendPage.includes("Seen-together review"), "shared review should be readable");
  assert.ok(friendPage.includes("SPOILER"), "a friend's review of a movie I haven't watched shows too");
  assert.ok(!friendPage.includes("Watch it to read this review"));

  // The attack text shows as plain text (it was escaped), never as markup.
  assert.ok(friendPage.includes("window.__pwned"), "attack text should show as plain text");

  await click('[data-open="evil-1"]');
  await click('[data-action="get-details"]');
  assert.equal(doc.querySelectorAll('#sheet a[href*="youtube"]').length, 0, "a trailer that isn't a YouTube id must not become a link");
  await click('[data-action="close"]');
  await click('[data-open="heat-1995"]');
  await click('[data-action="get-details"]');
  assert.ok(doc.querySelector("#sheet").textContent.includes("window.__pwned"), "saved details should show as plain text");
  const trailer = doc.querySelector('#sheet a[href*="youtube"]');
  assert.equal(trailer?.getAttribute("href"), "https://www.youtube.com/watch?v=Ab_c-12345Z", "the trailer button should open that video");
  assert.equal(trailer.getAttribute("target"), "_blank");
  await click('[data-action="settings-open"]');
  assert.ok(doc.querySelector(".side #exclude-input"), "settings should open");
  await click('.side [data-action="privacy"]');
  window.location.hash = "#home";
  await wait(120);
  checkClean("home with inbox");
  assert.ok(doc.querySelector(".inbox"), "the friend's recommendation should be in the inbox");
  assert.ok(checks >= 12);
  assert.ok(doc.querySelector('[data-action="ask-markey"]'), "AI buttons should show when AI is available");

  assert.deepEqual(errors, []);
  window.close();
});

test("with no Claude at all, the page still works on this device", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom;
  const doc = window.document;
  await wait(200);
  assert.equal(doc.querySelector("#mode").textContent, "Saved on this device only");
  assert.equal(doc.querySelector('[data-action="ask-markey"]'), null, "AI buttons should hide when there's no AI");
  doc.querySelector('[data-action="welcome-done"]').click();
  doc.querySelector('[data-open="the-dark-knight-2008"]').click();
  await wait(50);
  // Bug from Dec 2026: the page got the class "locked" while a movie was open, which is also
  // the 🔒 review line's style (display:flex), so the whole page turned into a sideways row.
  assert.ok(doc.body.classList.contains("no-scroll"), "the page should stop scrolling behind an open movie");
  assert.equal(window.getComputedStyle(doc.body).display, "block", "an open movie must not change the page's layout");
  doc.querySelector('[data-status="watched"]').click();
  await wait(50);
  doc.querySelector('[data-rate="4.5"]').click();
  const saved = await savedWhen(window, (s) => s.me.entries["the-dark-knight-2008"].r > 0, "the rating");
  assert.equal(saved.me.entries["the-dark-knight-2008"].r, 4.5);
  assert.deepEqual(errors, []);
  window.close();
});

test("settings: excluding an actor removes their movies from For You", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom;
  const doc = window.document;
  await wait(200);
  const shown = async (sel) => {
    for (const end = Date.now() + 5000; Date.now() < end; await wait(10)) {
      const el = doc.querySelector(sel);
      if (el) return el;
    }
    assert.fail(`${sel} never showed up`);
  };
  const rate = async (id, r) => {
    const open = () => doc.querySelector(`[data-open="${id}"]`)?.click() ?? (() => { const b = doc.createElement("button"); b.dataset.open = id; doc.body.append(b); b.click(); b.remove(); })();
    // Open the movie, and wait for its buttons to really be there. On a busy machine the
    // page can still be closing the last movie when the click lands, so ask again if needed.
    let watched = null;
    for (let tries = 0; tries < 5 && !watched; tries++) {
      open();
      for (const end = Date.now() + 1500; Date.now() < end && !watched; await wait(10)) watched = doc.querySelector('[data-status="watched"]');
    }
    assert.ok(watched, `the page for ${id} never opened`);
    watched.click();
    (await shown(`[data-rate="${r}"]`)).click();
    await wait(30);
    (await shown('[data-action="close"]')).click();
    // Wait until the movie's page is really gone (it closes with a short animation).
    for (const end = Date.now() + 3000; Date.now() < end && doc.querySelector('[data-action="close"]'); await wait(10));
    await wait(220);
  };
  doc.querySelector('[data-action="welcome-done"]').click();
  for (const id of ["inception-2010", "the-dark-knight-2008", "the-prestige-2006"]) await rate(id, 5);
  // For You = the big pick at the top (the hero) plus the Top picks row; both are marked data-recs.
  const recs = () => [...doc.querySelectorAll("[data-recs] [data-open]")].map((b) => b.dataset.open);
  assert.ok(recs().length > 0, "For You should show");
  assert.ok(recs().includes("the-dark-knight-rises-2012"), "a Nolan fan should get The Dark Knight Rises");

  doc.querySelector('[data-action="settings-open"]').click();
  // Wait for the box to really be there. A fixed 50ms was too short on a busy machine.
  const input = await shown("#exclude-input");
  input.value = "Christian Bale";
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  await wait(50);
  assert.ok(doc.querySelector('.side [data-unexclude="people"]'), "the actor chip should show");
  doc.querySelector('.side [data-maxrating="PG-13"]').click();
  const saved = await savedWhen(window, (s) => s.me.settings.maxRating === "PG-13", "the settings");
  assert.ok(!recs().includes("the-dark-knight-rises-2012"), "excluded actor's movie still showing");
  assert.deepEqual(saved.me.settings.exclude.people, ["Christian Bale"]);
  assert.equal(saved.me.settings.maxRating, "PG-13");
  assert.deepEqual(errors, []);
  window.close();
});

test("taste page: badges unlock with a toast, get equipped, and the page can be customized safely", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom;
  const doc = window.document;
  const $ = (s) => doc.querySelector(s);
  const ATTACK = '<img src=x onerror="window.__pwned=1">';
  await wait(200);
  $('[data-action="welcome-done"]').click();
  await wait(50);

  // Watching a first movie earns "Opening Night" (the very first check saved quietly).
  $('[data-open="the-dark-knight-2008"]').click();
  await wait(50);
  $('[data-status="watched"]').click();
  await wait(120);
  assert.match($("#toast").textContent, /Badge unlocked|badges unlocked/);
  let saved = await savedWhen(window, (s) => s.me.badges["watched-1"], "the first achievement");
  assert.ok(saved.me.badges["watched-1"] > 0, "earned badge is saved");
  assert.ok(saved.me.badgesSince > 0);

  // Customize: line, about, a favourite, hide a section, accent.
  $('[data-action="close"]').click();
  window.location.hash = "#taste";
  await wait(250);
  assert.match($(".bdgs .bdg-count").textContent, /^\d+$/, "the Badges button says how many are earned");
  $('[data-action="profile-edit"]').click();
  await wait(50);
  const line = $("#pe-tagline");
  line.value = ATTACK;
  line.dispatchEvent(new window.Event("input", { bubbles: true }));
  const bio = $("#pe-bio");
  bio.value = `First paragraph ${ATTACK}\n\n\n\nSecond paragraph`;
  bio.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal($("#pe-bio-count").textContent, String(bio.value.length));
  $('[data-action="pe-fav-add"][data-id="the-dark-knight-2008"]').click();
  await wait(50);
  $('[data-action="pe-section"][data-id="genres"]').click();
  await wait(50);
  $('[data-action="pe-accent"][data-id="teal"]').click();
  await wait(50);
  $('[data-action="pe-save"]').click();
  saved = await savedWhen(window, (s) => s.me.profile.accent === "teal", "the customized taste page");
  assert.deepEqual(saved.me.profile.favs, ["the-dark-knight-2008"]);
  assert.deepEqual(saved.me.profile.hide, ["genres"]);
  assert.equal(saved.me.profile.accent, "teal");
  assert.equal(window.__pwned, undefined);
  assert.equal(doc.querySelectorAll("img[onerror]").length, 0, "what you write stays plain text");
  const about = $(".about");
  assert.equal(about.querySelectorAll("p").length, 3, "line + two paragraphs");
  assert.ok(about.textContent.includes("First paragraph <img"));
  assert.ok(!$(".panels")?.textContent.includes("Top genres"), "hidden section is gone");
  assert.ok($(".fav4 [data-open='the-dark-knight-2008']"));

  // Equip an earned badge: the shelf shows empty slots, the badge case opens over the page.
  assert.equal(doc.querySelectorAll(".bdg-row .bdg").length, 0, "nothing equipped yet");
  assert.ok($(".bdg-row .bdg-slot"), "an empty slot to equip into");
  assert.ok(!$(".ach-group"), "the full list isn't on the Taste page any more");
  $('.bdg-slot').click();
  await wait(50);
  assert.ok($("#sheet .bcase"), "the badge case opened");
  assert.ok($(".bwall"), "earned badges show as a wall of medals");
  $('[data-action="badge-equip"][data-id="watched-1"]').click();
  saved = await savedWhen(window, (s) => s.me.profile.showcase.length, "the equipped badge");
  assert.deepEqual(saved.me.profile.showcase, ["watched-1"]);
  await wait(50);
  assert.equal($('[data-action="badge-equip"][data-id="watched-1"]').getAttribute("aria-pressed"), "true");
  $('#sheet [data-action="close"].x').click();
  await wait(300);
  assert.equal(doc.querySelectorAll(".bdg-row .bdg").length, 1, "the equipped badge is on the Taste page");
  assert.ok($(".bdg-row .bdg").textContent.includes("Opening Night"));
  assert.deepEqual(errors, []);
  window.close();
});
