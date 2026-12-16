// Public profile link (NOD-443): the rules (logic/friends/public-profile.js), the public page
// (src/public/), the Settings switch (ui/settings/public-profile.js) and the adapter's part.
// The database side is in tests/database/migrations-sql.test.js ("public profile: ...").
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { SITE_URL } from "../../src/share.js";
import { SITE, cleanHandle, handleProblem, suggestHandle, retryHandle, snapshot, sameSnapshot, readProfile, publicLink, SEES, NEVER } from "../../src/logic/friends/public-profile.js";
import { profileHtml, stateHtml, titleFor, listWords, ACCENT_COLOURS } from "../../src/public/view.js";
import { show, handleFromHash, fetchProfile } from "../../src/public/u.js";
import { ACCENT_COLOURS as TASTE_ACCENTS } from "../../src/ui/views/profile.js";
import { WORDS_MSG } from "../../src/logic/words.js";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause } from "../wait.js";
import { publicBlock } from "../../src/ui/settings/public-profile.js";
import { privacyView } from "../../src/ui/settings/privacy.js";
import { createSupabaseAdapter } from "../../src/store/adapters/supabase.js";

const HEAT = { id: "heat-1995", title: "Heat", year: 1995, genres: ["Crime"] };
const NOPE = { id: "nope-2022", title: "Nope", year: 2022, genres: ["Horror"] };
const byId = new Map([HEAT, NOPE].map((m) => [m.id, m]));

test("handles: typed names are tidied, and bad ones say what's wrong", () => {
  assert.equal(cleanHandle("  Titus_K! "), "titus-k");
  assert.equal(cleanHandle("Zoë Saldaña"), "zoe-saldana");
  assert.equal(cleanHandle("--a--"), "a");
  assert.equal(cleanHandle("x".repeat(40)).length, 30);
  assert.equal(handleProblem("titus"), "");
  assert.match(handleProblem(""), /Pick a name/);
  assert.match(handleProblem("ab"), /at least 3/);
  assert.match(handleProblem("Titus"), /letters, numbers and dashes/);
  assert.equal(suggestHandle("Titus MacPhee"), "titus"); // first name only, never the full name
  assert.equal(suggestHandle("Al"), "al-movies");
  assert.equal(suggestHandle(""), "movie-fan");
  assert.equal(retryHandle("titus", () => 0.5), "titus-550");
  assert.equal(handleProblem(retryHandle("x".repeat(30), () => 0.99)), "");
  assert.equal(publicLink("titus"), "https://moviemarkey.com/u.html#titus");
  assert.equal(SITE, SITE_URL);
});

test("the public copy holds only the safe fields, never ratings or reviews", () => {
  const taste = { watchedCount: 42, genres: [{ name: "Crime" }, { name: "Horror" }, { name: "Drama" }, { name: "War" }] };
  const snap = snapshot({ profile: { favs: ["heat-1995", "gone-1999", "nope-2022"], accent: "teal", bio: "My address is..." }, badges: ["favs-1", "BAD id"], taste, byId });
  assert.deepEqual(snap, {
    favs: [{ id: "heat-1995", title: "Heat", year: 1995 }, { id: "nope-2022", title: "Nope", year: 2022 }],
    genres: ["Crime", "Horror", "Drama"],
    badges: ["favs-1"],
    accent: "teal",
    watched: 42,
  });
  assert.deepEqual(Object.keys(snap).sort(), ["accent", "badges", "favs", "genres", "watched"]);
  assert.ok(sameSnapshot(snap, { ...snap, handle: "titus" }));
  assert.ok(!sameSnapshot(snap, { ...snap, watched: 43 }));
  assert.equal(snapshot({}).accent, "red");
});

test("what comes back from the database is checked before it's drawn", () => {
  assert.equal(readProfile(null), null);
  assert.equal(readProfile({ handle: "<b>" }), null);
  const p = readProfile({ handle: "titus", name: "Titus", favs: [{ id: "heat-1995", title: "Heat", year: 1995, poster: "javascript:x" }, { id: "<x>", title: "bad" }],
    genres: ["Crime", "Not a genre"], badges: ["favs-1", "<img>"], accent: "hot pink", watched: -3 });
  assert.deepEqual(p.favs, [{ id: "heat-1995", title: "Heat", year: 1995, poster: "" }]);
  assert.deepEqual(p.genres, ["Crime"]);
  assert.deepEqual(p.badges, ["favs-1"]);
  assert.equal(p.accent, "red");
  assert.equal(p.watched, 0);
});

test("the public page: name, favourite four, genres, badges, and everything escaped", () => {
  assert.deepEqual(ACCENT_COLOURS, TASTE_ACCENTS); // the same colours as the Taste page
  const p = readProfile({ handle: "titus", name: "<script>x</script>", favs: [{ id: "heat-1995", title: "Heat <i>", year: 1995, poster: "/heat.jpg" }, { id: "nope-2022", title: "Nope", year: null,
    poster: null }],
    genres: ["Crime", "Horror"], badges: ["favs-4"], accent: "teal", watched: 1 });
  const html = profileHtml(p);
  assert.ok(!html.includes("<script>x"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Heat &lt;i&gt;"));
  assert.ok(html.includes("https://image.tmdb.org/t/p/w342/heat.jpg"));
  assert.ok(html.includes('class="pp-poster none"')); // Nope has no poster: drawn card
  assert.ok(html.includes("1 movie watched"));
  assert.ok(html.includes("Into Crime and Horror"));
  assert.ok(html.includes("Favourite Four")); // the favs-1 badge's name
  assert.ok(html.includes(`--acc:${ACCENT_COLOURS.teal}`));
  // Nothing on the page links into someone's Library, ratings or reviews.
  assert.doesNotMatch(html, /review|rating|★/i);
  // Empty sections say so instead of vanishing.
  const empty = profileHtml(readProfile({ handle: "sam", name: "Sam", favs: [], genres: [], badges: [], watched: 0 }));
  assert.ok(empty.includes("hasn't picked a favourite four yet"));
  assert.ok(empty.includes("Not enough movies watched"));
  assert.ok(empty.includes("No badges on show yet"));
  assert.equal(titleFor({ name: "James" }), "James's movie taste · MovieMarkey");
  assert.equal(titleFor({ name: "Titus" }), "Titus's movie taste · MovieMarkey");
  assert.equal(listWords(["A", "B", "C"]), "A, B and C");
});

function page(hash) {
  const dom = new JSDOM(`<main id="pp"></main>`, { url: `https://moviemarkey.com/u.html${hash}` });
  return dom.window.document;
}
const answer = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => body });

test("the public page: asks for one handle, and handles not found, offline and no handle", async () => {
  assert.equal(handleFromHash("#Titus-K"), "titus-k");
  assert.equal(handleFromHash("#/titus"), "titus");
  assert.equal(handleFromHash(""), "");
  let asked = null;
  const spy = async (url, opts) => { asked = { url, body: JSON.parse(opts.body), key: opts.headers.apikey }; return { ok: true, status: 200, json: async () => null }; };
  assert.equal(await fetchProfile("titus", spy), null);
  assert.match(asked.url, /\/rest\/v1\/rpc\/public_profile$/);
  assert.deepEqual(asked.body, { handle: "titus" });
  assert.match(asked.key, /^sb_publishable_/); // the public key only, never a secret one

  let doc = page("#titus");
  assert.equal(await show(doc, answer({ handle: "titus", name: "Titus", favs: [], genres: ["Crime"], badges: [], accent: "red", watched: 3 })), "found");
  assert.equal(doc.title, "Titus's movie taste · MovieMarkey");
  assert.equal(doc.querySelector("h1").textContent, "Titus");

  doc = page("#nobody");
  assert.equal(await show(doc, answer(null)), "missing");
  assert.match(doc.querySelector("h1").textContent, /isn't public/);

  doc = page("#titus");
  assert.equal(await show(doc, async () => { throw new TypeError("offline"); }), "error");
  assert.ok(doc.querySelector("[data-retry]"), "a Try again button");
  assert.equal(await show(page("#titus"), answer({}, false)), "error");

  doc = page("");
  assert.equal(await show(doc, answer(null)), "nohandle");
});

test("the public page's file: link preview tags, not listed by search engines, no tracking", async () => {
  const html = await readFile(new URL("../../src/public/u.html", import.meta.url), "utf8");
  for (const tag of ['property="og:title"', 'property="og:image" content="https://moviemarkey.com/og.png"', 'name="twitter:card"', '<meta name="robots" content="noindex">', "<!--CSS-->",
    "<!--JS-->"]) {
    assert.ok(html.includes(tag), tag);
  }
  assert.ok(stateHtml("missing").includes("Go to MovieMarkey"));
  const yml = await readFile(new URL("../../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(yml, /cp dist\/site\/u\.html public\//);
  const css = await readFile(new URL("../../src/styles/public-profile.css", import.meta.url), "utf8");
  for (const m of css.matchAll(/z-index:(\d+)/g)) assert.ok(Number(m[1]) < 50, "stays under the app's overlay layer");
});

const ctx = (pub) => ({ ui: { pub } });
test("Settings: off by default, and says exactly what strangers see and never see", () => {
  const off = publicBlock(ctx({ ready: true, row: null }));
  assert.match(off, /id="set-public" (?!checked)/);
  assert.ok(off.includes("Off"));
  for (const s of [...SEES, ...NEVER]) assert.ok(off.includes(s.replace(/'/g, "&#39;")), s);
  assert.ok(NEVER.some((s) => /reviews/.test(s)));
  assert.ok(!off.includes("pub-link"));

  const on = publicBlock(ctx({ ready: true, row: { handle: "titus" } }));
  assert.ok(on.includes('id="set-public" checked'));
  assert.ok(on.includes('value="https://moviemarkey.com/u.html#titus"'));
  assert.ok(on.includes('data-pub="copy"'));
  assert.ok(on.includes('data-pub="edit"'));

  const editing = publicBlock(ctx({ ready: true, row: { handle: "titus" }, editing: true, draft: "ti", err: "Use at least 3 letters or numbers." }));
  assert.ok(editing.includes('aria-invalid="true"'));
  assert.ok(editing.includes('<label for="pub-handle">'));

  // Before the switch has been read (or if the database doesn't have it yet) it can't be flipped.
  assert.match(publicBlock(ctx({ ready: false })), /id="set-public"\s+disabled/);
  assert.ok(publicBlock(ctx({ ready: true, broken: true })).includes("aren't available"));
});

test("What we store and the Privacy Policy both describe the public link", async () => {
  const panel = privacyView({}).replace(/\s+/g, " "); // the words, however the lines wrap
  assert.ok(panel.includes("public profile link"));
  assert.ok(panel.includes("first name, favourite four, top 3 genres, equipped badges"));
  const policy = await readFile(new URL("../../site/privacy.html", import.meta.url), "utf8");
  for (const words of ["Public profile link (only if you turn it on)", "Anyone with your public profile link", "Never your ratings, reviews", "Turn off your public profile link"]) {
    assert.ok(policy.includes(words), words);
  }
});

// A tiny pretend Supabase for the public_profiles table.
function fakeDb({ taken = false, row = null } = {}) {
  const calls = [];
  const from = (table) => {
    const q = { table, op: "select", filters: [] };
    const api = {
      select: () => api, eq: (k, v) => { q.filters.push([k, v]); return api; }, in: () => api, order: () => api, range: () => api,
      upsert: (p, o) => { q.op = "upsert"; q.payload = p; q.opts = o; return api; },
      update: (p) => { q.op = "update"; q.payload = p; return api; },
      delete: () => { q.op = "delete"; return api; },
      maybeSingle: async () => ({ data: table === "public_profiles" ? row : null, error: null }),
      then: (ok, bad) => { calls.push(q); return Promise.resolve({ data: [], error: q.op === "upsert" && taken ? { code: "23505", message: "duplicate key" } : null }).then(ok, bad); },
    };
    return api;
  };
  return { calls, from, auth: { getUser: async () => ({ data: { user: { id: "me", identities: [] } }, error: null }) }, functions: { invoke: async () => ({ data: { count: 0 }, error: null }) } };
}

test("adapter: saves your own row, a taken handle says so, and Copy my data includes it", async () => {
  const row = { handle: "titus", favs: [], genres: ["Crime"], badges: [], accent: "red", watched: 1 };
  let db = fakeDb();
  const a = createSupabaseAdapter(db);
  await a.savePublic("me", row);
  const up = db.calls.find((c) => c.op === "upsert");
  assert.equal(up.table, "public_profiles");
  assert.deepEqual(up.payload, { owner_id: "me", ...row });
  assert.deepEqual(up.opts, { onConflict: "owner_id" });

  await assert.rejects(createSupabaseAdapter(fakeDb({ taken: true })).savePublic("me", row), (e) => e.code === "taken");

  await a.deletePublic("me");
  assert.ok(db.calls.some((c) => c.op === "delete" && c.table === "public_profiles" && c.filters[0][1] === "me"));

  db = fakeDb({ row: { ...row, updated_at: "2026-12-12" } });
  const out = await createSupabaseAdapter(db).exportExtras("me");
  assert.equal(out.publicProfile.on, true);
  assert.equal(out.publicProfile.link, "https://moviemarkey.com/u.html#titus");
  assert.equal((await createSupabaseAdapter(fakeDb()).exportExtras("me")).publicProfile.on, false);
});

// The Settings switch on the page (bindPublicProfile), drawn with publicBlock after every change.
async function pubPage(t, { row = null, read, save = async () => ({ ok: true }), remove = async () => ({ ok: true }), names = async () => ({ me: { name: "Titus Mac" } }), shareSheet = false } = {}) {
  const { window, document } = useBrowser(t);
  if (shareSheet) Object.defineProperty(window.navigator, "share", { configurable: true, value: async (what) => { shared.push(what); } });
  const shared = [];
  const { bindPublicProfile } = await import("../../src/ui/settings/public-profile.js");
  const listeners = [];
  const saves = [];
  const store = {
    state: { mode: "loading", meId: "me", me: { profile: { favs: ["heat-1995"], accent: "blue" }, badges: {} } },
    subscribe: (fn) => listeners.push(fn),
    readPublic: read || (async () => row),
    savePublic: async (r) => { saves.push(r); return save(r, saves.length); },
    removePublic: remove,
    names,
  };
  const ui = {};
  const pageCtx = { state: store.state, ui, taste: { genres: [{ name: "Crime" }], watchedCount: 12 }, byId: new Map([["heat-1995", { id: "heat-1995", title: "Heat", year: 1995 }]]) };
  const toasts = [];
  const render = () => { document.body.innerHTML = publicBlock(pageCtx); };
  bindPublicProfile({ store, ui, render, toast: (m) => toasts.push(m), getCtx: () => pageCtx });
  const emit = async (mode = "shared") => { store.state.mode = mode; listeners.forEach((f) => f()); await pause(0); };
  const settle = () => pause(0);
  const q = (sel) => document.querySelector(sel);
  const flip = async (on) => { const box = q("#set-public"); box.checked = on; box.dispatchEvent(new window.Event("change", { bubbles: true })); await settle(); await settle(); };
  return { window, document, store, ui, ctx: pageCtx, saves, toasts, shared, emit, settle, q, flip };
}

test("Settings: the link is read once you're connected, and the switch waits until then", async (t) => {
  let reads = 0;
  const { emit, q, ui } = await pubPage(t, { read: async () => { reads++; return null; } });
  await emit("loading");
  assert.equal(reads, 0, "not connected yet");
  await emit();
  await emit();
  assert.equal(reads, 1, "read once");
  assert.equal(ui.pub.ready, true);
  assert.equal(q("#pub-status").textContent, "Off");
  assert.equal(q("#set-public").disabled, false);
});

test("Settings: when the link can't be read, the switch says so and stays off", async (t) => {
  const { emit, q } = await pubPage(t, { read: async () => { throw new Error("offline"); } });
  await emit();
  assert.match(q("#pub-status").textContent, /Public links aren't available right now/);
  assert.equal(q("#set-public").disabled, true);
});

test("Settings: turning it on saves the safe copy under your first name, trying another when it's taken", async (t) => {
  const { emit, flip, saves, toasts, q, ui } = await pubPage(t, { save: async (_r, n) => (n === 1 ? { ok: false, code: "taken" } : { ok: true }) });
  await emit();
  await flip(true);
  assert.equal(saves[0].handle, "titus");
  assert.match(saves[1].handle, /^titus-\d{3}$/, "taken: a number on the end");
  assert.deepEqual(saves[1].favs, [{ id: "heat-1995", title: "Heat", year: 1995 }]);
  assert.deepEqual(saves[1].genres, ["Crime"]);
  assert.equal(saves[1].accent, "blue");
  assert.equal(saves[1].watched, 12);
  assert.equal(ui.pub.row.handle, saves[1].handle);
  assert.deepEqual(toasts, ["Your profile link is on"]);
  assert.equal(q("#pub-link").value, `https://moviemarkey.com/u.html#${saves[1].handle}`);
  assert.equal(q("#pub-status").textContent, "On");
});

test("Settings: turning on still works without your name, and says so when it can't save", async (t) => {
  const { emit, flip, saves, q, ui } = await pubPage(t, { names: async () => { throw new Error("x"); }, save: async () => ({ ok: false }) });
  await emit();
  await flip(true);
  assert.equal(saves[0].handle, "movie-fan");
  assert.equal(saves.length, 1, "only a taken name is tried again");
  assert.equal(ui.pub.row, null);
  assert.match(q(".err").textContent, /Couldn't turn it on/);
});

test("Settings: turning it off deletes the copy at once; if that fails it stays on and says why", async (t) => {
  let ok = false;
  const row = { handle: "titus", favs: [], genres: [], badges: [], accent: "red", watched: 0 };
  const { emit, flip, toasts, q, ui } = await pubPage(t, { row, remove: async () => ({ ok }) });
  await emit();
  await flip(false);
  assert.ok(ui.pub.row, "still on");
  assert.match(q(".err").textContent, /Couldn't turn it off/);
  ok = true;
  await flip(false);
  assert.equal(ui.pub.row, null);
  assert.deepEqual(toasts, ["Your profile link is off. The link no longer works."]);
  assert.equal(q("#pub-link"), null);
});

test("Settings: Copy link copies it, or selects it for you when copying is blocked", async (t) => {
  const row = { handle: "titus", favs: [], genres: [], badges: [], accent: "red", watched: 0 };
  const { emit, document, toasts, window, settle } = await pubPage(t, { row });
  await emit();
  const copied = [];
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText: async (s) => { copied.push(s); } } });
  tap(document, '[data-pub="copy"]');
  await settle();
  assert.deepEqual(copied, ["https://moviemarkey.com/u.html#titus"]);
  assert.deepEqual(toasts, ["Link copied"]);
  Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("blocked"); } } });
  tap(document, '[data-pub="copy"]');
  await settle();
  assert.equal(document.activeElement.id, "pub-link");
  assert.equal(toasts.at(-1), "Select the link and copy it");
});

test("Settings: Share opens the phone's share sheet when there is one", async (t) => {
  const row = { handle: "titus", favs: [], genres: [], badges: [], accent: "red", watched: 0 };
  const { emit, document, shared, settle } = await pubPage(t, { row, shareSheet: true });
  await emit();
  tap(document, '[data-pub="share"]');
  await settle();
  assert.deepEqual(shared, [{ title: "My movie taste on MovieMarkey", url: "https://moviemarkey.com/u.html#titus" }]);
});

test("Settings: changing the link name checks it, refuses taken and blocked names, and keeps the old one on Cancel", async (t) => {
  const row = { handle: "titus", favs: [], genres: [], badges: [], accent: "red", watched: 0 };
  let nextAnswer = { ok: false, code: "taken" };
  const { emit, document, q, saves, toasts, ui, window, settle } = await pubPage(t, { row, save: async () => nextAnswer });
  await emit();
  tap(document, '[data-pub="edit"]');
  assert.equal(q("#pub-handle").value, "titus");
  const submit = async (name) => {
    type(q("#pub-handle"), name);
    q("[data-pub-form]").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await settle();
  };
  await submit("ab");
  assert.equal(q("#pub-handle-msg").textContent, "Use at least 3 letters or numbers.");
  assert.equal(q("#pub-handle").getAttribute("aria-invalid"), "true");
  await submit("titus");
  assert.equal(ui.pub.editing, false, "the same name: nothing to save");
  assert.equal(saves.length, 0);
  tap(document, '[data-pub="edit"]');
  await submit("Film-Buff");
  assert.equal(saves[0].handle, "film-buff", "tidied to lower case");
  assert.equal(q("#pub-handle-msg").textContent, "Someone already has “film-buff”. Try another.");
  nextAnswer = { ok: false, code: "words" };
  await submit("film-fan");
  assert.equal(q("#pub-handle-msg").textContent, WORDS_MSG);
  nextAnswer = { ok: false };
  await submit("film-fan");
  assert.match(q("#pub-handle-msg").textContent, /Couldn't save it/);
  tap(document, '[data-pub="cancel"]');
  assert.equal(q("#pub-handle"), null);
  assert.equal(ui.pub.row.handle, "titus", "Cancel keeps the old name");
  tap(document, '[data-pub="edit"]');
  nextAnswer = { ok: true };
  await submit("film-fan");
  assert.equal(ui.pub.row.handle, "film-fan");
  assert.deepEqual(toasts, ["Link name changed"]);
});

test("Settings: while it's on, the public copy follows your record a few seconds after things settle", async (t) => {
  const row = { handle: "titus", favs: [{ id: "heat-1995", title: "Heat", year: 1995 }], genres: ["Crime"], badges: [], accent: "blue", watched: 12 };
  const { emit, store, saves, ui } = await pubPage(t, { row });
  await emit();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await emit();
  t.mock.timers.tick(2500);
  assert.equal(saves.length, 0, "nothing changed: nothing saved");
  store.state.me.profile.accent = "gold";
  await emit();
  await emit(); // a second change within the wait starts the wait over
  t.mock.timers.tick(2499);
  assert.equal(saves.length, 0);
  t.mock.timers.tick(1);
  await pause(0);
  assert.equal(saves.length, 1, "one save for a burst of changes");
  assert.equal(saves[0].accent, "gold");
  assert.equal(ui.pub.row.accent, "gold");
});

test("Settings: 'What does the link show?' stays open when Settings redraws", async (t) => {
  const { emit, q, ui, window } = await pubPage(t);
  await emit();
  const d = q(".pub-what-d");
  d.open = true;
  d.dispatchEvent(new window.Event("toggle"));
  assert.equal(ui.pub.whatOpen, true);
});
