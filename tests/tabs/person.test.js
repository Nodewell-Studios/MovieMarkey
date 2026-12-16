// Actor and director pages (NOD-433): the counting (src/logic/person.js) and the page
// itself in the real built site (src/ui/views/person.js).
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { personSlug, personHash, peopleDirectory, findPerson, hasPage, roleOf, personPage, filmography, byDecade, progressText, versusUsual } from "../../src/logic/person.js";
import { CATALOG } from "../../src/data/movies.js";
import { testPage } from "../built-page.js";
import { pause, until, timeoutForFakes } from "../wait.js";
import { useBrowser, tap } from "../helpers/browser.js";


// A small made-up movie list, so the numbers below can be checked by hand.
const MOVIES = [
  { id: "a", title: "Alpha", year: 1999, genres: ["Drama", "Crime"], director: "Ana Lima", cast: ["Bo Chen", "Cy Dunn"], runtime: 100 },
  { id: "b", title: "Beta", year: 2004, genres: ["Drama"], director: "Ana Lima & Bo Chen", cast: ["Cy Dunn", "Solo Star"], runtime: 120 },
  { id: "c", title: "Gamma", year: 2011, genres: ["Comedy"], director: "Ana Lima", cast: ["Ana Lima", "Bo Chen"], runtime: 90 },
  { id: "d", title: "Delta", year: 2012, genres: ["Drama"], director: "Unknown", cast: ["Bo Chen", "Unknown"], runtime: 95 },
  { id: "e", title: "Epsilon", year: null, genres: ["Sci-Fi"], director: "Ana Lima", cast: [] },
];

test("a name becomes a safe address, whatever is in it", () => {
  assert.equal(personSlug("Christopher Nolan"), "christopher-nolan");
  assert.equal(personSlug("  Penélope  CRUZ "), "penelope-cruz");
  assert.equal(personSlug("Robert Downey Jr."), "robert-downey-jr");
  assert.equal(personHash("Lupita Nyong'o"), "#person/lupita-nyong-o");
  assert.match(personSlug(`<img src=x onerror="alert(1)">`), /^[a-z0-9-]*$/);
  assert.equal(personSlug("!!!"), "");
  assert.ok(personSlug("x".repeat(500)).length <= 80);
});

test("the directory: co-directors are two people, Unknown is nobody, nobody counts twice", () => {
  const dir = peopleDirectory(MOVIES);
  assert.equal(dir.has("unknown"), false);
  assert.deepEqual(dir.get("ana-lima").directed.map((m) => m.id), ["a", "b", "c", "e"]);
  assert.deepEqual(dir.get("ana-lima").acted.map((m) => m.id), ["c"]);
  assert.deepEqual(dir.get("bo-chen").directed.map((m) => m.id), ["b"]);
  assert.deepEqual(dir.get("bo-chen").acted.map((m) => m.id), ["a", "c", "d"]);
  assert.equal(peopleDirectory(MOVIES), dir, "built once per movie list");
  assert.equal(findPerson(MOVIES, "nobody-at-all"), null);
  assert.equal(findPerson(MOVIES, ""), null);
});

test("a name gets a page at 2 movies, and a job title that fits", () => {
  assert.equal(hasPage(MOVIES, "Ana Lima"), true);
  assert.equal(hasPage(MOVIES, "ana lima"), true, "capitals don't matter");
  assert.equal(hasPage(MOVIES, "Solo Star"), false, "1 movie is not a page");
  assert.equal(hasPage(MOVIES, "Unknown"), false);
  const dir = peopleDirectory(MOVIES);
  assert.equal(roleOf(dir.get("ana-lima")), "Director", "4 directed, 1 acted");
  assert.equal(roleOf(dir.get("bo-chen")), "Actor", "3 acted, 1 directed");
  assert.equal(roleOf(dir.get("cy-dunn")), "Actor");
  assert.equal(roleOf({ directed: [1, 2], acted: [1, 2, 3] }), "Director and actor");
});

test("the page's numbers: seen, average, time, next and favourite", () => {
  const entries = {
    a: { s: "watched", r: 5, at: 10 },
    b: { s: "watched", r: 4, at: 20 },
    c: { s: "watched", r: null, at: 30 }, // watched, not rated yet
    e: { s: "want", r: null, at: 40 },
    d: { s: "watched", r: 1, at: 50 },     // not hers: must not count
  };
  const page = personPage(findPerson(MOVIES, "ana-lima"), { entries, movies: MOVIES });
  assert.equal(page.name, "Ana Lima");
  assert.equal(page.total, 4);
  assert.deepEqual(page.films.map((f) => f.movie.id), ["c", "b", "a", "e"], "newest first, no year last");
  assert.equal(page.directedCount, 4);
  assert.equal(page.actedCount, 1);
  assert.equal(page.seenCount, 3);
  assert.equal(page.markedCount, 1);
  assert.equal(page.leftCount, 1);
  assert.equal(page.percent, 75);
  assert.equal(page.done, false);
  assert.equal(page.avg, 4.5, "only her rated movies: (5 + 4) / 2");
  assert.equal(page.ratedCount, 2);
  assert.equal(page.minutes, 310);
  assert.equal(page.firstYear, 1999);
  assert.equal(page.lastYear, 2011);
  assert.equal(page.genres[0].name, "Drama");
  assert.equal(page.best.movie.id, "a");
  assert.equal(page.next.movie.id, "e");
  const c = page.films.find((f) => f.movie.id === "c");
  assert.equal(c.directed && c.acted, true, "she directed and acted in Gamma");
});

test("what to watch next: a Marked movie first, then Markey's best guess, then the newest", () => {
  const person = findPerson(MOVIES, "ana-lima");
  const guessFor = (id) => ({ a: 3, b: 4.5, c: 4 }[id] ?? null);
  assert.equal(personPage(person, { guessFor }).next.movie.id, "b", "the best guess");
  assert.equal(personPage(person, { guessFor, entries: { a: { s: "want" } } }).next.movie.id, "a", "Marked wins");
  assert.equal(personPage(person, {}).next.movie.id, "c", "no guesses: the newest");
  const all = Object.fromEntries(["a", "b", "c", "e"].map((id) => [id, { s: "watched", r: 4, at: 1 }]));
  const done = personPage(person, { entries: all, guessFor });
  assert.equal(done.next, null);
  assert.equal(done.done, true);
  assert.equal(done.films.every((f) => f.guess === null), true, "no guesses for what you've seen");
});

test("often works with: 2 movies together or more, most first, never themselves", () => {
  const page = personPage(findPerson(MOVIES, "ana-lima"), { movies: MOVIES });
  assert.deepEqual(page.collaborators.map((c) => [c.name, c.n]), [["Bo Chen", 3], ["Cy Dunn", 2]]);
  assert.ok(!page.collaborators.some((c) => c.slug === "ana-lima" || c.slug === "unknown" || c.slug === "solo-star"));
});

test("friends on the page: counts and average ratings only", () => {
  const friends = [
    { id: "f1", entries: { a: { s: "watched", r: 3 }, b: { s: "watched", r: 4 }, d: { s: "watched", r: 5 } } },
    { id: "f2", entries: { a: { s: "want" } } },
    { id: "f3", entries: { a: { s: "watched", r: 5 }, b: { s: "watched", r: 5 }, c: { s: "watched", r: null } } },
  ];
  const page = personPage(findPerson(MOVIES, "ana-lima"), { friends });
  assert.deepEqual(page.friends, [{ id: "f3", seen: 3, avg: 5 }, { id: "f1", seen: 2, avg: 3.5 }]);
});

test("the list: job, seen or not, and the four orders", () => {
  const entries = { a: { s: "watched", r: 3, at: 1 }, b: { s: "watched", r: 5, at: 2 }, e: { s: "want" } };
  const page = personPage(findPerson(MOVIES, "ana-lima"), { entries, guessFor: (id) => ({ c: 4, e: 4.5 }[id] ?? null) });
  const ids = (opts) => filmography(page, opts).map((f) => f.movie.id);
  assert.deepEqual(ids({}), ["c", "b", "a", "e"]);
  assert.deepEqual(ids({ role: "acted" }), ["c"]);
  assert.deepEqual(ids({ role: "directed", show: "seen" }), ["b", "a"]);
  assert.deepEqual(ids({ show: "unseen" }), ["c", "e"]);
  assert.deepEqual(ids({ show: "marked" }), ["e"]);
  assert.deepEqual(ids({ sort: "oldest" }), ["a", "b", "c", "e"]);
  assert.deepEqual(ids({ sort: "rating" }), ["b", "a", "c", "e"], "your highest first, unrated after");
  assert.deepEqual(ids({ sort: "match" }), ["e", "c", "b", "a"], "Markey's best guess first, seen ones last");
  assert.deepEqual(ids({ sort: "nonsense" }), ["c", "b", "a", "e"]);
  assert.deepEqual(byDecade(filmography(page, {})).map((d) => [d.decade, d.films.length]), [["2010s", 1], ["2000s", 1], ["1990s", 1], ["Year unknown", 1]]);
});

test("the words: progress and your average next to your usual", () => {
  assert.equal(progressText({ total: 12, seenCount: 0, leftCount: 12, percent: 0 }), "You haven't seen any of the 12 yet.");
  assert.equal(progressText({ total: 12, seenCount: 3, leftCount: 9, percent: 25 }), "9 to go.");
  assert.equal(progressText({ total: 12, seenCount: 7, leftCount: 5, percent: 58 }), "Over halfway. 5 to go.");
  assert.equal(progressText({ total: 12, seenCount: 11, leftCount: 1, percent: 92 }), "One more and you've seen them all.");
  assert.equal(progressText({ total: 12, seenCount: 12, leftCount: 0, percent: 100, done: true }), "You've seen all 12. The whole set.");
  assert.equal(versusUsual(4.4, 3.9), "0.5 above your usual");
  assert.equal(versusUsual(3, 3.9), "0.9 below your usual");
  assert.equal(versusUsual(4, 3.9), "Right at your usual");
  assert.equal(versusUsual(null, 3.9), "");
  assert.equal(versusUsual(4, null), "");
});

test("the real catalog: Christopher Nolan's page has his movies, and every slug is unique per name", () => {
  const nolan = findPerson(CATALOG, "christopher-nolan");
  assert.ok(nolan.directed.length >= 8);
  const page = personPage(nolan, { movies: CATALOG });
  assert.equal(page.role, "Director");
  assert.ok(page.films.some((f) => f.movie.id === "inception-2010"));
  assert.ok(page.collaborators.some((c) => c.name === "Christian Bale"));
  for (const [slug, p] of peopleDirectory(CATALOG)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(personSlug(p.name), slug);
  }
});

// ---- in the real page ----------------------------------------------------------------
const ATTACK = `<img src=x onerror="window.__pwned=1">`;
function fakeDb(entries = {}, { friend = false } = {}) {
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: friend ? ["u_sam"] : [], entries } },
      ...(friend ? [{ id: "u_sam", data: { joinedAt: 1, friends: ["u_me"], entries: {
        "inception-2010": { s: "watched", r: 5, at: 3 }, "memento-2000": { s: "watched", r: 4, at: 3 }, "tenet-2020": { s: "watched", r: 3, at: 3 } } } }] : []),
    ],
    "people/u_sam/reviews": [{ id: "tenet-2020", data: { text: "SPOILER: it all runs backwards", at: 5 } }],
    // Two movies someone added, with attack text as the director's name.
    movies: [
      { id: "evil-1", data: { title: "Evil One", year: 2020, genres: ["Horror"], director: ATTACK } },
      { id: "evil-2", data: { title: "Evil Two", year: 2021, genres: ["Horror"], director: ATTACK } },
    ],
  };
  const saved = [];
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async (d) => { saved.push(d); }, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({ u_me: { id: "u_me", name: "Titus" }, u_sam: { id: "u_sam", name: "Sam" } }) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null), saved };
}

async function openAt(hash, entries, opts) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries, opts); } });
  const doc = dom.window.document;
  await until(() => doc.querySelector("#view section") && !doc.querySelector("#view .skel") && doc.querySelector("#mode").textContent !== "Loading…", { what: "the page to load" });
  await pause(60);
  return { window: dom.window, doc, errors };
}
const NOLAN_SEEN = {
  "inception-2010": { s: "watched", r: 5, at: 5 },
  "memento-2000": { s: "watched", r: 4, at: 4 },
  "interstellar-2014": { s: "watched", r: null, at: 3 },
  "dunkirk-2017": { s: "want", r: null, at: 2 },
};
const text = (doc, sel) => doc.querySelector(sel)?.textContent.replace(/\s+/g, " ").trim() || "";

test("the page: opened by its link, it shows the name, the ring, your average and every movie", async () => {
  const { window, doc, errors } = await openAt("#person/christopher-nolan", NOLAN_SEEN);
  const total = findPerson(CATALOG, "christopher-nolan").directed.length;
  assert.equal(text(doc, "#pp-name"), "Christopher Nolan");
  assert.equal(text(doc, ".pp-hero .eyebrow"), "Director");
  assert.equal(doc.title, "Christopher Nolan · MovieMarkey");
  assert.equal(doc.querySelector(".pp-ring").getAttribute("aria-label"), `You've seen 3 of ${total}`);
  assert.match(text(doc, ".pp-facts"), /Your average ?★ 4\.5/);
  assert.match(text(doc, ".pp-facts"), /Marked ?1 ?waiting/);
  assert.equal(doc.querySelectorAll(".pp-movies .card").length, total, "every movie of his is listed");
  assert.ok(doc.querySelectorAll(".pp-decade").length >= 3, "split by decade");
  assert.equal(doc.querySelector('nav [aria-current="page"]'), null, "no tab is lit: this isn't one of the five");
  // Your favourite, and what to watch next (the Marked one).
  assert.match(text(doc, ".pp-spot"), /Your favourite of theirs Inception/);
  assert.match(text(doc, ".pp-spot"), /Watch next Dunkirk/);
  // People he works with link to their own pages.
  const bale = [...doc.querySelectorAll(".pp-person")].find((a) => a.textContent.includes("Christian Bale"));
  assert.equal(bale.getAttribute("href"), "#person/christian-bale");
  assert.deepEqual(errors, []);
  window.close();
});

test("the page: filters, sorting, and Mark the rest (which asks first)", async () => {
  const { window, doc, errors } = await openAt("#person/christopher-nolan", NOLAN_SEEN);
  const total = findPerson(CATALOG, "christopher-nolan").directed.length;
  const tapWait = async (sel) => { const el = doc.querySelector(sel); assert.ok(el, `missing ${sel}`); el.click(); await pause(80); };
  const shown = () => [...doc.querySelectorAll(".pp-movies .card .poster")].map((p) => p.dataset.open);

  await tapWait('[data-pp="show"][data-v="seen"]');
  assert.deepEqual(shown().sort(), ["inception-2010", "interstellar-2014", "memento-2000"]);
  assert.equal(doc.querySelector('[data-pp="show"][data-v="seen"]').getAttribute("aria-pressed"), "true");
  await tapWait('[data-pp="sort"][data-v="rating"]');
  assert.deepEqual(shown(), ["inception-2010", "memento-2000", "interstellar-2014"], "your highest first");
  await tapWait('[data-pp="show"][data-v="seen"]');
  assert.equal(shown().length, total, "tapping the chip again goes back to All");
  await tapWait('[data-pp="show"][data-v="marked"]');
  assert.deepEqual(shown(), ["dunkirk-2017"]);
  await tapWait('[data-pp="show"][data-v="all"]');

  // Mark the rest: the first tap asks, a tap elsewhere takes the question back.
  const left = total - 4;
  assert.match(text(doc, '[data-pp="mark-all"]'), new RegExp(`Mark the other ${left}`));
  await tapWait('[data-pp="mark-all"]');
  assert.match(text(doc, '[data-pp="mark-all"]'), new RegExp(`Tap again to Mark all ${left}`));
  await tapWait("#pp-name");
  assert.match(text(doc, '[data-pp="mark-all"]'), /Mark the other/);
  await tapWait('[data-pp="mark-all"]');
  await tapWait('[data-pp="mark-all"]');
  assert.equal(doc.querySelector('[data-pp="mark-all"]'), null, "nothing left to Mark");
  assert.match(text(doc, ".pp-btns"), /All on your lists/);
  assert.match(text(doc, ".pp-facts"), new RegExp(`Marked ?${left + 1} ?waiting`));
  assert.equal(doc.querySelector(".pp-ring").getAttribute("aria-label"), `You've seen 3 of ${total}`, "Marking isn't watching");

  // A poster opens the movie over the page, like everywhere else.
  await tapWait('.pp-movies [data-open="inception-2010"]');
  assert.ok(doc.querySelector("#sheet .sheet"));
  assert.deepEqual(errors, []);
  window.close();
});

test("getting there: a cast name on a movie, Home's billboard, Search and Taste all lead to the page", async () => {
  const seen = { ...NOLAN_SEEN, "the-dark-knight-2008": { s: "watched", r: 5, at: 6 }, "the-prestige-2006": { s: "watched", r: 4.5, at: 7 } };
  const { window, doc, errors } = await openAt("#taste", seen);
  // Taste: go-to directors.
  const onTaste = doc.querySelector('#view a.bl-go[href="#person/christopher-nolan"]');
  assert.ok(onTaste, "Taste's director bar links to his page");
  onTaste.click();
  await until(() => doc.querySelector("#pp-name"), { what: "the page to open from Taste" });
  assert.equal(window.location.hash, "#person/christopher-nolan");

  // From his page to a collaborator's: the page changes and starts at the top with filters cleared.
  doc.querySelector('[data-pp="show"][data-v="seen"]').click();
  await pause(60);
  window.location.hash = "#person/christian-bale";
  await until(() => text(doc, "#pp-name") === "Christian Bale", { what: "Christian Bale's page" });
  assert.equal(text(doc, ".pp-hero .eyebrow"), "Actor");
  assert.equal(doc.querySelector('[data-pp="show"][data-v="all"]').getAttribute("aria-pressed"), "true");
  assert.equal(doc.title, "Christian Bale · MovieMarkey");

  // Search: the row's title is the link.
  window.location.hash = "#search";
  await until(() => doc.querySelector("#q"), { what: "Search" });
  const q = doc.querySelector("#q");
  q.focus(); q.value = "Nolan"; q.dispatchEvent(new window.Event("input", { bubbles: true }));
  await until(() => doc.querySelector('#view .shelf-h a[href="#person/christopher-nolan"]'), { what: "the person row's link in Search" });

  // Home's billboard names link too (when there is one).
  window.location.hash = "#home";
  await until(() => doc.querySelector("#view .hero-by a.pname"), { what: "the billboard's director and cast as links" });
  for (const a of doc.querySelectorAll("#view a.pname")) assert.match(a.getAttribute("href"), /^#person\/[a-z0-9-]+$/);

  // A movie's director: the movie closes and the page opens.
  doc.querySelector('#view [data-open]').click();
  await until(() => doc.querySelector('#sheet [data-sheet="person"]'), { what: "a name on the movie" });
  const name = doc.querySelector('#sheet [data-sheet="person"]').textContent;
  doc.querySelector('#sheet [data-sheet="person"]').click();
  await until(() => text(doc, "#pp-name") === name, { what: `${name}'s page` });
  assert.equal(doc.querySelector("#sheet .sheet"), null, "the movie closed");
  assert.deepEqual(errors, []);
  window.close();
});

test("friends on the page show counts and ratings, never a review", async () => {
  const { window, doc, errors } = await openAt("#person/christopher-nolan", NOLAN_SEEN, { friend: true });
  await until(() => doc.querySelector(".pp-friends"), { what: "the friends block" });
  await until(() => /Sam/.test(text(doc, ".pp-friends")), { what: "the friend's name" });
  assert.match(text(doc, ".pp-flist li"), /Sam ?seen 3 of \d+ · ★ 4\.0 on average/);
  assert.ok(!doc.querySelector("#view").textContent.includes("SPOILER"), "this block shows ratings only, never a review");
  assert.deepEqual(errors, []);
  window.close();
});

test("a link to nobody, and a name made of attack text, are both harmless", async () => {
  const { window, doc, errors } = await openAt("#person/not-a-real-person-zz", {});
  assert.match(text(doc, "#view"), /Nobody here by that name/);
  assert.ok(doc.querySelector('#view a[href="#search"]'));
  assert.equal(doc.title, "MovieMarkey");

  // The attack director has 2 added movies, so they get a page. Its address is only
  // letters and dashes, and the name is shown as text, not run.
  window.location.hash = `#person/${personSlug(ATTACK)}`;
  await until(() => doc.querySelector("#pp-name"), { what: "the attack name's page" });
  assert.equal(doc.querySelector("#pp-name").textContent, ATTACK);
  assert.equal(window.__pwned, undefined, "attack code ran");
  assert.equal(doc.querySelectorAll("img[onerror]").length, 0);
  for (const a of doc.querySelectorAll("a[href]")) assert.match(a.getAttribute("href"), /^(#|https:\/\/|(privacy|terms|faq)\.html$)/);

  // Junk after the slash never reaches the page as anything but letters.
  window.location.hash = `#person/${encodeURIComponent(ATTACK)}`;
  await until(() => /Nobody here/.test(text(doc, "#view")), { what: "the not-found page" });
  assert.equal(window.__pwned, undefined);
  assert.deepEqual(errors, []);
  window.close();
});

// The taps themselves (src/ui/person-events.js), called straight with a pretend store and the
// small movie list above: Back, Share, and Mark the rest when saving fails.
async function personTaps(t, { routed = 1, share, clipboard, saves = true, slug = "ana-lima" } = {}) {
  const { window, document } = useBrowser(t, { url: `https://moviemarkey.com/#person/${slug}`,
    html: '<!doctype html><body><button data-pp="back">Back</button><button data-pp="share">Share</button><button data-pp="mark-all">Mark</button></body>' });
  const calls = [], toasts = [];
  window.history.back = () => calls.push(["back"]);
  if (share) window.navigator.share = async (data) => { calls.push(["share", data]); return share(data); };
  Object.defineProperty(window.navigator, "clipboard", { configurable: true,
    value: { writeText: async (words) => { calls.push(["copy", words]); if (clipboard === "fails") throw new Error("not allowed"); } } });
  const { bindPerson, openPerson } = await import("../../src/ui/person-events.js");
  const ui = { tab: "person", routed };
  openPerson(ui, slug);
  const ctx = { movies: MOVIES, state: { me: { entries: {} } }, friends: [] };
  const store = { setStatus: (id, s) => { calls.push(["mark", id, s]); return saves; } };
  bindPerson({ store, ui, render: () => {}, toast: (m) => toasts.push(m), getCtx: () => ctx });
  const press1 = async (what) => { tap(document, `[data-pp="${what}"]`); await pause(0); };
  return { window, ui, calls, toasts, press1 };
}

test("the page's Back: where you came from, or Home when the page was opened from a link", async (t) => {
  const deep = await personTaps(t, { routed: 3 });
  await deep.press1("back");
  assert.deepEqual(deep.calls, [["back"]]);
  const fresh = await personTaps(t, { routed: 1 });
  await fresh.press1("back");
  assert.deepEqual(fresh.calls, [], "no page before this one to go back to");
  assert.equal(fresh.window.location.hash, "#home");
});

test("Share: the phone's share sheet with the page's link, or a copied link elsewhere", async (t) => {
  const link = "https://moviemarkey.com/#person/ana-lima";
  const phone = await personTaps(t, { share: async () => {} });
  await phone.press1("share");
  assert.deepEqual(phone.calls, [["share", { title: "Ana Lima", text: "Ana Lima on MovieMarkey", url: link }]]);
  assert.deepEqual(phone.toasts, [], "the share sheet is the answer: no toast on top");

  // Closing the share sheet without picking anything is not a failure: nothing else happens.
  const closed = await personTaps(t, { share: async () => { throw Object.assign(new Error("closed"), { name: "AbortError" }); } });
  await closed.press1("share");
  assert.deepEqual(closed.calls.map((c) => c[0]), ["share"]);
  assert.deepEqual(closed.toasts, []);

  // A share sheet that breaks falls back to copying, the same as a computer without one.
  const broken = await personTaps(t, { share: async () => { throw new Error("no"); } });
  await broken.press1("share");
  assert.deepEqual(broken.calls.map((c) => c[0]), ["share", "copy"]);
  assert.deepEqual(broken.toasts, ["Link copied"]);
  const computer = await personTaps(t);
  await computer.press1("share");
  assert.deepEqual(computer.calls, [["copy", link]]);
  assert.deepEqual(computer.toasts, ["Link copied"]);
  const blocked = await personTaps(t, { clipboard: "fails" });
  await blocked.press1("share");
  assert.deepEqual(blocked.toasts, ["Couldn't copy the link. Try again."]);
});

test("Share on a page for nobody, and Mark the rest when saving fails", async (t) => {
  const nobody = await personTaps(t, { slug: "no-such-person" });
  await nobody.press1("share");
  assert.deepEqual([nobody.calls, nobody.toasts], [[], []], "nothing to share");

  const page = await personTaps(t, { saves: false });
  await page.press1("mark-all");
  assert.equal(page.ui.person.markAsk, true, "the first tap only asks");
  await page.press1("mark-all");
  assert.deepEqual(page.calls.map((c) => c[2]), ["want", "want", "want", "want"], "all four of Ana Lima's movies tried");
  assert.deepEqual(page.toasts, ["Couldn't Mark them. Try again."]);
  assert.equal(page.ui.person.markAsk, false);
});
