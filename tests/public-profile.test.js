// Public profile link (NOD-443): the rules (logic/public-profile.js), the public page
// (src/public/), the Settings switch (ui/public-profile.js) and the adapter's part.
// The database side is in tests/sql.test.js ("public profile: ...").
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { SITE_URL } from "../src/share.js";
import { SITE, cleanHandle, handleProblem, suggestHandle, retryHandle, snapshot, sameSnapshot, readProfile, publicLink, SEES, NEVER } from "../src/logic/public-profile.js";
import { profileHtml, stateHtml, titleFor, listWords, ACCENT_COLOURS } from "../src/public/view.js";
import { show, handleFromHash, fetchProfile } from "../src/public/u.js";
import { ACCENT_COLOURS as TASTE_ACCENTS } from "../src/ui/views/profile.js";
import { publicBlock } from "../src/ui/public-profile.js";
import { privacyView } from "../src/ui/privacy.js";
import { createSupabaseAdapter } from "../src/store/adapters/supabase.js";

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
  const p = readProfile({ handle: "titus", name: "<script>x</script>", favs: [{ id: "heat-1995", title: "Heat <i>", year: 1995, poster: "/heat.jpg" }, { id: "nope-2022", title: "Nope", year: null, poster: null }],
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
  const html = await readFile(new URL("../src/public/u.html", import.meta.url), "utf8");
  for (const tag of ['property="og:title"', 'property="og:image" content="https://moviemarkey.com/og.png"', 'name="twitter:card"', '<meta name="robots" content="noindex">', "<!--CSS-->", "<!--JS-->"]) {
    assert.ok(html.includes(tag), tag);
  }
  assert.ok(stateHtml("missing").includes("Go to MovieMarkey"));
  const yml = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(yml, /cp dist\/v2\/u\.html public\//);
  const css = await readFile(new URL("../src/styles/public-profile.css", import.meta.url), "utf8");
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
  const panel = privacyView({});
  assert.ok(panel.includes("public profile link"));
  assert.ok(panel.includes("first name, favourite four, top 3 genres, equipped badges"));
  const policy = await readFile(new URL("../site/privacy.html", import.meta.url), "utf8");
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

test("adapter: saves your own row, a taken handle says so, and Copy my data / Delete include it", async () => {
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

  db = fakeDb();
  await createSupabaseAdapter(db).deleteAllMine("me");
  assert.ok(db.calls.some((c) => c.op === "delete" && c.table === "public_profiles"), "Delete my data turns the link off");
});
