// The group picker: the math (logic/group-pick.js), then the real built page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../src/data/movies.js";
import { memberOf, groupPicks, likedGenres, commonGenres, fitPercent, GROUP, MIN_RATED, STRETCH } from "../src/logic/group-pick.js";
import { computeTaste } from "../src/logic/taste.js";
import { namesOf, groupReason } from "../src/ui/views/group-pick.js";

// A small catalog so every number below can be checked by hand.
const mv = (id, genres, extra = {}) => ({ id, title: id, year: 2000, genres, director: `dir-${id}`, cast: [], runtime: 100, rating: "PG", ...extra });
const MOVIES = [
  mv("space-1", ["Sci-Fi"]), mv("space-2", ["Sci-Fi"]), mv("space-3", ["Sci-Fi"]), mv("space-4", ["Sci-Fi"]),
  mv("laugh-1", ["Comedy"]), mv("laugh-2", ["Comedy"]), mv("laugh-3", ["Comedy"]), mv("laugh-4", ["Comedy"]),
  mv("scare-1", ["Horror"]), mv("scare-2", ["Horror"]), mv("scare-3", ["Horror"]), mv("scare-4", ["Horror"]),
  mv("both-1", ["Sci-Fi", "Comedy"], { runtime: 85 }), mv("long-1", ["Sci-Fi", "Comedy"], { runtime: 200 }),
];
const w = (r) => ({ s: "watched", r, at: 1 });
const want = { s: "want", at: 1 };
// A loves Sci-Fi and Comedy and can't stand Horror. B loves Comedy and Horror, is cool on Sci-Fi.
const A = { "space-1": w(5), "space-2": w(5), "laugh-1": w(4.5), "scare-1": w(1), "scare-2": w(1) };
const B = { "laugh-1": w(5), "laugh-2": w(5), "scare-1": w(4.5), "space-1": w(2.5), "space-2": w(2.5) };
const member = (id, entries, extra = {}) => memberOf({ id, entries, movies: MOVIES, ...extra });
const ids = (r) => r.picks.map((p) => p.movie.id);

test("group pick: nobody in the group has watched any pick", () => {
  const r = groupPicks({ members: [member("a", A), member("b", B)], movies: MOVIES });
  const seen = new Set([...Object.keys(A), ...Object.keys(B)]);
  assert.ok(r.picks.length > 0);
  for (const p of r.picks) assert.ok(!seen.has(p.movie.id), `${p.movie.id} was watched by someone`);
  assert.equal(r.unseen, MOVIES.length - seen.size);
  assert.equal(r.voters, 2);
});

test("group pick: what everyone likes beats what one person loves and the other hates", () => {
  const r = groupPicks({ members: [member("a", A), member("b", B)], movies: MOVIES });
  const at = (id) => ids(r).indexOf(id);
  // Comedy: both love it. Horror: B loves it, A hates it. Sci-Fi: A loves it, B is cool on it.
  assert.ok(at("laugh-3") < at("scare-3"), "a comedy both would like should beat a horror A would hate");
  assert.ok(at("laugh-3") < at("space-3"), "and beat a sci-fi only A is keen on");
  const horror = r.picks.find((p) => p.movie.id === "scare-3");
  assert.equal(horror.stretch, "a", "the horror is flagged as a stretch for A");
  assert.ok(horror.people.find((p) => p.id === "b").lift - horror.people.find((p) => p.id === "a").lift >= STRETCH);
  // Best first, and the fit shown never climbs as you read down.
  for (let i = 1; i < r.picks.length; i++) {
    assert.ok(r.picks[i - 1].rank >= r.picks[i].rank);
    assert.ok(r.picks[i - 1].fit >= r.picks[i].fit);
  }
});

test("group pick: a generous rater and a harsh rater get an equal say", () => {
  // G hands out high stars: Sci-Fi 5, Horror 3. H is harsh: Horror 3, Sci-Fi 1.
  // So Horror is G's LEAST favourite and H's MOST favourite, at the very same 3 stars.
  const G = { "space-1": w(5), "space-2": w(5), "space-3": w(5), "scare-1": w(3), "scare-2": w(3), "scare-3": w(3) };
  const H = { "scare-1": w(3), "scare-2": w(3), "scare-3": w(3), "space-1": w(1), "space-2": w(1), "space-3": w(1) };
  const r = groupPicks({ members: [member("g", G), member("h", H)], movies: MOVIES });
  const horror = r.picks.find((x) => x.movie.id === "scare-4");
  const [g, h] = horror.people;
  // On raw stars G's guess for a horror still tops H's, so H would always look like the
  // one holding the group back. Compared with their own usual rating, it's G who isn't keen.
  assert.ok(g.guess > h.guess, "the generous rater's star guess is higher");
  assert.ok(g.lift < 0 && h.lift > 0, "but G is below their usual and H above theirs");
  const scifi = r.picks.find((x) => x.movie.id === "space-4");
  assert.ok(scifi.people[0].lift > 0 && scifi.people[1].lift < 0);
});

test("group pick: a Marked movie gets a push, and a bigger one when everyone Marked it", () => {
  const base = groupPicks({ members: [member("a", A), member("b", B)], movies: MOVIES }).picks.find((p) => p.movie.id === "scare-4").rank;
  const one = groupPicks({ members: [member("a", A), member("b", { ...B, "scare-4": want })], movies: MOVIES }).picks.find((p) => p.movie.id === "scare-4");
  const both = groupPicks({ members: [member("a", { ...A, "scare-4": want }), member("b", { ...B, "scare-4": want })], movies: MOVIES }).picks.find((p) => p.movie.id === "scare-4");
  assert.ok(Math.abs(one.rank - (base + GROUP.marked / 2)) < 1e-9);
  assert.ok(Math.abs(both.rank - (base + GROUP.marked + GROUP.allMarked)) < 1e-9);
  assert.deepEqual(one.marked, ["b"]);
  assert.deepEqual(one.reasons[0], { type: "marked", who: ["b"], all: false });
  assert.equal(both.reasons[0].all, true);
});

test("group pick: time, mood and Marked-only filters", () => {
  const members = [member("a", { ...A, "both-1": want }), member("b", { ...B, "both-1": want, "laugh-4": want })];
  assert.deepEqual(ids(groupPicks({ members, movies: MOVIES, time: "short" })), ["both-1"]);
  assert.ok(ids(groupPicks({ members, movies: MOVIES, genre: "Horror" })).every((id) => id.startsWith("scare")));
  assert.deepEqual(ids(groupPicks({ members, movies: MOVIES, source: "marked" })).sort(), ["both-1", "laugh-4"]);
  assert.deepEqual(ids(groupPicks({ members, movies: MOVIES, source: "shared" })), ["both-1"]);
  assert.deepEqual(groupPicks({ members, movies: MOVIES, genre: "Western" }).picks, []);
});

test("group pick: someone with under 3 ratings gets no guess, but what they watched still counts", () => {
  const newbie = member("n", { "laugh-3": w(5) });
  assert.equal(newbie.ready, false);
  assert.equal(MIN_RATED, 3);
  const r = groupPicks({ members: [member("a", A), newbie], movies: MOVIES });
  assert.equal(r.voters, 1);
  assert.ok(!ids(r).includes("laugh-3"), "the movie the new person watched is left out");
  const p = r.picks[0].people.find((x) => x.id === "n");
  assert.equal(p.guess, null);
  assert.equal(p.lift, null);
  // A taste starter is enough to guess from.
  assert.equal(member("s", {}, { starter: { love: ["Comedy"] } }).ready, true);
  // Nobody ready: the list falls back to well-known movies (catalog order) and shows no fit.
  const blind = groupPicks({ members: [member("x", {}), member("y", {})], movies: MOVIES });
  assert.equal(blind.picks[0].movie.id, "space-1");
  assert.equal(blind.picks[0].fit, null);
});

test("group pick: a movie you marked Not interested never shows, and your For You guesses are reused", () => {
  // The page hands in your ranked list; a hidden movie isn't in it.
  const ranked = MOVIES.filter((m) => !A[m.id] && m.id !== "laugh-3").map((movie, i) => ({ movie, rank: 4 - i * 0.01, score: 4 - i * 0.01, reasons: [] }));
  const me = member("a", A, { ranked });
  const r = groupPicks({ members: [me, member("b", B)], movies: MOVIES });
  assert.ok(!ids(r).includes("laugh-3"));
  assert.equal(r.picks.find((p) => p.movie.id === "laugh-4").people[0].guess, ranked.find((x) => x.movie.id === "laugh-4").score);
});

test("group pick: shared genres, the fit number, and an empty group", () => {
  assert.deepEqual(commonGenres([["Comedy", "Sci-Fi", "Drama"], ["Drama", "Comedy"]]), ["Comedy", "Drama"]);
  assert.deepEqual(commonGenres([]), []);
  const byId = new Map(MOVIES.map((m) => [m.id, m]));
  assert.ok(likedGenres(computeTaste(A, byId)).includes("Sci-Fi"));
  assert.ok(!likedGenres(computeTaste(A, byId)).includes("Horror"));
  assert.equal(fitPercent(-1), 0);
  assert.ok(fitPercent(1) < fitPercent(2));
  assert.equal(fitPercent(99), 99, "never a perfect 100: it's a guess");
  assert.deepEqual(groupPicks({ members: [], movies: MOVIES }), { picks: [], unseen: 0, voters: 0, common: [] });
  const likes = new Map([["a", ["Comedy", "Sci-Fi"]], ["b", ["Comedy", "Horror"]]]);
  const r = groupPicks({ members: [member("a", A), member("b", B)], movies: MOVIES, likes });
  assert.deepEqual(r.common, ["Comedy"]);
  assert.ok(r.picks.find((p) => p.movie.id === "laugh-3").reasons.some((x) => x.type === "genre" && x.genre === "Comedy"));
});

test("group pick: the real catalog, three people, quick enough to feel instant", () => {
  const top = CATALOG.slice(0, 1500);
  const fans = (genre, r) => Object.fromEntries(top.filter((m) => m.genres.includes(genre)).slice(0, 25).map((m) => [m.id, w(r)]));
  const people = [fans("Sci-Fi", 5), { ...fans("Comedy", 4.5), ...fans("Horror", 1.5) }, fans("Thriller", 3.5)];
  const t = Date.now();
  const members = people.map((entries, i) => memberOf({ id: `p${i}`, entries, movies: CATALOG }));
  const r = groupPicks({ members, movies: CATALOG });
  assert.ok(Date.now() - t < 5000, "three people over the whole catalog should take well under 5 seconds");
  assert.equal(r.picks.length, 40);
  assert.equal(new Set(ids(r)).size, 40, "no movie twice");
  for (const p of r.picks) for (const e of people) assert.notEqual(e[p.movie.id]?.s, "watched");
});

test("group pick words: names read naturally and attack text stays text", () => {
  const ctx = { state: { meId: "me" }, nameOf: (id) => ({ maya: "Maya", sam: "Sam" }[id] || "A friend"), byId: new Map([["heat-1995", { title: "Heat" }]]) };
  assert.equal(namesOf(ctx, ["maya", "me"]), "You and Maya");
  assert.equal(namesOf(ctx, ["sam", "maya", "me"]), "You, Sam and Maya");
  assert.equal(groupReason(ctx, { type: "marked", who: ["maya"], all: false }, 3), "Maya Marked it");
  assert.equal(groupReason(ctx, { type: "marked", who: ["me", "maya"], all: true }, 2), "You both Marked it");
  assert.equal(groupReason(ctx, { type: "genre", genre: "Thriller" }, 3), "You all like Thriller");
  assert.equal(groupReason(ctx, { type: "actor", who: ["maya"], actor: "Al Pacino" }, 2), "Maya likes Al Pacino");
  assert.equal(groupReason(ctx, { type: "actor", who: ["me", "maya"], actor: "Al Pacino" }, 2), "You and Maya like Al Pacino");
  assert.equal(groupReason(ctx, { type: "director", who: ["maya"], movieId: "heat-1995" }, 2), "Maya loved Heat, from the same director");
  assert.equal(groupReason(ctx, { type: "similar", who: ["me"], movieId: "heat-1995" }, 2), "A lot like Heat, which you loved");
});

// ---- the real page ------------------------------------------------------------------
const ATTACK = `<img src=x onerror="window.__pwned=1">`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await wait(25); }
  assert.fail(`timed out waiting for ${what}`);
};

function fakeClaude() {
  const top = CATALOG.slice(0, 600);
  const some = (genre, r, n = 12) => Object.fromEntries(top.filter((m) => m.genres.includes(genre)).slice(0, n).map((m) => [m.id, { s: "watched", r, at: 2 }]));
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: ["u_pal", "u_evil"], entries: { ...some("Sci-Fi", 4.5), "heat-1995": { s: "watched", r: 4, at: 2 } } } },
      { id: "u_pal", data: { joinedAt: 1, friends: ["u_me"], entries: { ...some("Comedy", 4.5), "nope-2022": { s: "watched", r: 5, at: 3 } } } },
      { id: "u_evil", data: { joinedAt: 1, friends: ["u_me"], entries: { ...some("Thriller", 4), "evil-1": { s: "want", at: 4 } } } },
    ],
    "people/u_pal/reviews": [{ id: "nope-2022", data: { text: "SPOILER: the ending is ...", at: 5 } }],
    movies: [{ id: "evil-1", data: { title: ATTACK, year: 2020, genres: ["Horror"], director: ATTACK } }],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({ where() { return this; }, onSnapshot(next) { setTimeout(() => next(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc: (id) => doc(`${path}/${id}`) });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: id === "u_evil" ? ATTACK : "Pal", avatarUrl: "" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { rows, claude: { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) } };
}

test("group pick on the page: pick friends, get movies nobody has seen, open one, and close", async () => {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const fake = fakeClaude();
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#friends", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc, beforeParse(window) { window.claude = fake.claude; } });
  const { window } = dom;
  const doc = window.document;
  try {
    window.addEventListener("error", (e) => errors.push(String(e.message)));
    const $ = (s) => doc.querySelector(s);
    const gp = () => $("#gp");
    await until(() => $("#gp-open"), "the Pick for the group button on Friends");
    assert.equal(gp().hidden, true);

    // Open it: "Who's watching?" with you always in and nobody else picked.
    $("#gp-open").click();
    await until(() => !gp().hidden && $(".gp-who"), "Who's watching?");
    assert.equal(doc.querySelectorAll("[data-gp-who]").length, 2);
    assert.equal($('[data-gp="go"]').disabled, true, "can't go with nobody picked");
    assert.ok(gp().textContent.includes("window.__pwned"), "a friend's attack name shows as plain text");

    // Pick both friends, then go.
    $('[data-gp-who="u_pal"]').click();
    await until(() => $('[data-gp-who="u_pal"]').getAttribute("aria-pressed") === "true", "Pal picked");
    $('[data-gp-who="u_evil"]').click();
    await until(() => !$('[data-gp="go"]').disabled && /2 friends/.test(gp().textContent), "two friends picked");
    $('[data-gp="go"]').click();
    await until(() => $(".gp-hero"), "the top pick");

    // Nobody in the group has watched anything on screen.
    const watched = new Set(fake.rows.people.flatMap((p) => Object.entries(p.data.entries).filter(([, e]) => e.s === "watched").map(([id]) => id)));
    const shown = [...gp().querySelectorAll(".poster[data-open]")].map((el) => el.dataset.open);
    assert.ok(shown.length > 5);
    for (const id of shown) assert.ok(!watched.has(id), `${id} was already watched by someone in the group`);
    assert.equal(gp().querySelectorAll(".gp-person").length, 3, "a guess line for each of the three");
    assert.ok(!gp().textContent.includes("SPOILER"), "no review text anywhere in the picker");
    assert.ok(!$("[data-gp-plan]"), "v1 has no movie nights, so no planner button");

    // "Not this one" moves to the next pick. "Only ones we Marked" finds the one Marked movie.
    const first = $("#gp-pick-title").textContent;
    $('[data-gp="next"]').click();
    await until(() => $("#gp-pick-title").textContent !== first, "the next pick");
    assert.match($(".gp-hero .eyebrow").textContent, /Pick 2 of/);
    $('[data-gp-source="marked"]').click();
    await until(() => $(".gp-hero .poster")?.dataset.open === "evil-1", "the Marked movie");
    assert.ok($("#gp-pick-title").textContent.includes("window.__pwned"), "attack title shows as plain text");
    assert.equal(window.__pwned, undefined, "attack code ran");
    assert.equal(gp().querySelectorAll("img[onerror]").length, 0, "attack became an element");

    // A filter nothing fits says so instead of showing an empty screen.
    $('[data-gp-time="short"]').click();
    await until(() => $(".gp-none"), "the nothing-fits message");
    $('[data-gp-time="any"]').click();
    await until(() => $(".gp-hero"), "the pick back");

    // Opening the movie puts it on top; the picker stays underneath. Esc closes the movie
    // first, then the picker.
    $('.gp-hero .btn[data-open="evil-1"]').click();
    await until(() => $("#sheet .sheet"), "the movie on top");
    assert.equal(gp().hidden, false);
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !$("#sheet .sheet"), "the movie closed");
    assert.equal(gp().hidden, false, "the picker is still there under the movie");
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => gp().hidden, "the picker closed");
    assert.equal(doc.body.classList.contains("gp-lock"), false);

    // From a friend's page it skips "Who's watching?" and goes straight to picks for two.
    $('[data-friend="u_pal"]').click();
    await until(() => $("#gp-with"), "the button on a friend's page");
    $("#gp-with").click();
    await until(() => !gp().hidden && $(".gp-hero"), "picks for two");
    assert.equal(gp().querySelectorAll(".gp-person").length, 2);
    $('[data-gp="close"]').click();
    await until(() => gp().hidden, "closed with the button");
    assert.deepEqual(errors, []);
  } finally {
    window.close();
  }
});
