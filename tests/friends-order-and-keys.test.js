// The second round of Friends and site-wide improvements:
//   Friends    the order of your friends, Best match, last active, kinds of news in Lately,
//              a readable review's first lines (through the privacy gate), a friend's movies
//   Site-wide  number keys for tabs, comma for Settings, Back to top, the browser tab's
//              count and friend name, how long pop-up messages stay, keyboard focus in panels
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { sortFriends, bestMatch, lastActive, feedOfKind, sortTheirMovies, snippet } from "../src/logic/friend-lists.js";
import { pageTitle, toastTime, TAB_KEYS } from "../src/ui/chrome.js";
import { nextStop } from "../src/ui/panel-focus.js";
import { friendsView } from "../src/ui/views/friends.js";
import { testPage } from "./built-page.js";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const friend = (id, score, at) => ({ id, match: { score, shared: 3 }, entries: { x: { s: "watched", r: 4, at } }, taste: { watchedCount: 1, genres: [] } });

test("your friends can be listed by best match, by name, or by who was active last", () => {
  const friends = [friend("zed", 40, 300), friend("amy", 90, 100), friend("bob", null, 200)];
  const ids = (how) => sortFriends(friends, how).map((f) => f.id);
  assert.deepEqual(ids("match"), ["amy", "zed", "bob"], "no match yet goes last");
  assert.deepEqual(ids("name"), ["amy", "bob", "zed"]);
  assert.deepEqual(ids("active"), ["zed", "bob", "amy"]);
  assert.deepEqual(ids("nonsense"), ids("match"), "an unknown order falls back to best match");
  assert.equal(friends[0].id, "zed", "the list handed in is not re-ordered");
  assert.equal(lastActive({ a: { at: 5 }, b: { at: 9 }, c: {} }), 9);
  assert.equal(lastActive(undefined), 0);
});

test("Best match needs a real winner", () => {
  assert.equal(bestMatch([friend("a", 80), friend("b", 60)]), "a");
  assert.equal(bestMatch([friend("a", 80)]), "", "one friend: nobody to beat");
  assert.equal(bestMatch([friend("a", 80), friend("b", 80)]), "", "a tie has no winner");
  assert.equal(bestMatch([friend("a", 80), friend("b", null)]), "", "only one has a score");
});

test("Lately can be narrowed to one kind of news, and a friend's movies re-ordered", () => {
  const events = [{ kind: "rated" }, { kind: "watched" }, { kind: "reviewed" }, { kind: "marked" }];
  assert.equal(feedOfKind(events, "all").length, 4);
  assert.deepEqual(feedOfKind(events, "ratings").map((e) => e.kind), ["rated", "watched"]);
  assert.deepEqual(feedOfKind(events, "reviews").map((e) => e.kind), ["reviewed"]);
  assert.deepEqual(feedOfKind(events, "marked").map((e) => e.kind), ["marked"]);
  const rows = [{ movieId: "new", rating: 2, at: 9 }, { movieId: "old", rating: 5, at: 1 }, { movieId: "none", rating: null, at: 5 }];
  assert.deepEqual(sortTheirMovies(rows, "recent"), rows);
  assert.deepEqual(sortTheirMovies(rows, "top").map((r) => r.movieId), ["old", "new", "none"]);
});

test("a long review is cut to a line or two at a word", () => {
  assert.equal(snippet("  Loved   it.  "), "Loved it.");
  const cut = snippet("word ".repeat(80), 50);
  assert.ok(cut.length <= 51 && cut.endsWith("…") && !cut.includes("  "));
});

// A pretend Friends tab: me, and one friend who reviewed two movies. I've watched only one.
function friendsCtx(ui = {}) {
  const now = Date.now();
  const movies = [["seen", "Seen Movie"], ["unseen", "Unseen Movie"]].map(([id, title]) => [id, { id, title, year: 2000, genres: ["Drama"] }]);
  const entries = { seen: { s: "watched", r: 4, at: now - 1000 }, unseen: { s: "watched", r: 5, at: now - 2000 } };
  const reviews = { seen: { text: "A review I am allowed to read", at: now - 1000 }, unseen: { text: "SPOILER the twist is", at: now - 2000 } };
  const me = { entries: { seen: { s: "watched", r: 3, at: 1 } }, hidden: {} };
  return {
    ui: { peopleQ: "", feedAll: true, ...ui },
    state: { mode: "shared", platform: "web", meId: "me", me, people: new Map([["sam", { doc: { entries }, reviews }]]) },
    rel: { friends: ["sam"], incoming: [], outgoing: [], others: [] },
    friends: [{ id: "sam", entries, match: { score: null, shared: 1 }, taste: { watchedCount: 2, genres: [] } }],
    publicPeople: [],
    byId: new Map(movies),
    profileOf: (id) => ({ name: id === "sam" ? "Sam" : id }),
    nameOf: (id) => (id === "sam" ? "Sam" : id),
  };
}

test("Lately shows the first lines of every friend's review, watched or not (NOD-479)", () => {
  const html = friendsView(friendsCtx());
  assert.match(html, /A review I am allowed to read/, "watched it too: the review's words show");
  assert.match(html, /SPOILER the twist is/, "not watched: the words show too");
  assert.doesNotMatch(html, /watch it to read/, "no lock line any more");
  assert.match(html, /Active today/, "the friend's row says when they were last active");
});

test("Lately's kind buttons narrow the list", () => {
  const html = friendsView(friendsCtx({ feedKind: "marked" }));
  assert.match(html, /data-fr-feed="marked" aria-pressed="true"/);
  assert.match(html, /Nothing of that kind/);
});

test("the browser tab shows what's waiting and whose page is open", () => {
  assert.equal(pageTitle({ tab: "home" }, { waiting: 3 }), "(3) Home · MovieMarkey");
  assert.equal(pageTitle({ tab: "friends" }, { friend: "Sam" }), "Sam · Friends · MovieMarkey");
  assert.equal(pageTitle({ tab: "home" }, { friend: "Sam" }), "Home · MovieMarkey", "a friend's name only on the Friends tab");
  assert.equal(pageTitle({ tab: "home", signIn: true }, { waiting: 3 }), "Sign in · MovieMarkey");
  assert.equal(pageTitle({ tab: "library" }), "Library · MovieMarkey");
});

test("pop-up messages stay longer the longer they are, within limits", () => {
  assert.equal(toastTime("Marked it!"), 2200);
  assert.ok(toastTime("Saved to your downloads as moviemarkey-my-data.json") > 2200);
  assert.equal(toastTime("x".repeat(900)), 6000);
});

test("Tab goes round inside a panel", () => {
  const stops = ["a", "b", "c"];
  assert.equal(nextStop(stops, "c", false), "a", "Tab on the last goes to the first");
  assert.equal(nextStop(stops, "a", true), "c", "Shift+Tab on the first goes to the last");
  assert.equal(nextStop(stops, "b", false), null, "in the middle the browser does its usual thing");
  assert.equal(nextStop(stops, "outside", false), "a", "from the page behind, Tab comes into the panel");
  assert.equal(nextStop([], "a", false), null);
});

test("real page: number keys change tab, comma opens Settings, focus stays in it and goes back to the gear", async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(String(e.message || e)); });
  const dom = new JSDOM(await testPage(), { url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    // Past Markey's tutorial (ui/tutorial.js): it would catch the keys first on a brand-new account.
    beforeParse(w) { w.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, toured: true, entries: {} } })); } });
  const { window } = dom;
  const doc = window.document;
  const press = (key, more = {}) => {
    const ev = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
    (doc.activeElement || doc.body).dispatchEvent(ev);
    return ev;
  };
  try {
    await wait(300);
    assert.deepEqual(Object.values(TAB_KEYS), ["home", "search", "library", "friends", "taste"]);
    press("3");
    await wait(150);
    assert.equal(window.location.hash, "#library");
    assert.equal(doc.title, "Library · MovieMarkey");
    press("4", { ctrlKey: true });
    await wait(100);
    assert.equal(window.location.hash, "#library", "Ctrl+4 belongs to the browser");

    // Back to top is on the page, hidden until you scroll.
    assert.equal(doc.querySelector("#totop").hidden, true);
    assert.ok(doc.querySelector("#totop").getAttribute("aria-label"));

    // Comma opens Settings; the cursor moves into it.
    press(",");
    await wait(200);
    const side = doc.querySelector("#sheet .side");
    assert.ok(side, "Settings opened");
    assert.ok(side.contains(doc.activeElement), "the cursor is inside Settings");
    press("1");
    await wait(100);
    assert.equal(window.location.hash, "#library", "number keys do nothing while a panel is open");
    // New in Settings.
    assert.ok(side.querySelector("[data-action='export-file']"), "Download my data");
    assert.ok(side.querySelector("[data-action='sound-test']"), "Play a test sound");

    // Tab on the last stop comes round to the first; it never reaches the page behind.
    const stops = [...side.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), textarea")];
    stops[stops.length - 1].focus();
    assert.ok(press("Tab").defaultPrevented);
    assert.ok(side.contains(doc.activeElement));
    assert.equal(doc.activeElement, side.querySelector(".x"), "back at the first stop, the close button");

    // Esc closes it and the cursor goes back to the gear.
    press("Escape");
    await wait(400);
    assert.equal(doc.querySelector("#sheet .side"), null);
    assert.equal(doc.activeElement, doc.querySelector(".gear"));
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("the page-not-found page links to every tab and mends a broken friend link", async () => {
  const html = await read("site/404.html");
  for (const tab of ["search", "library", "friends", "taste"]) assert.ok(html.includes(`href="/#${tab}"`), tab);
  const id = "0b9e4d7a-1c2f-4a6b-8d3e-5f7a9b1c2d3e";
  const dom = new JSDOM(html, { url: `https://moviemarkey.com/friend/${id}`, runScripts: "dangerously", virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  assert.equal(doc.getElementById("lost-link").hidden, false);
  assert.equal(doc.getElementById("lost-fix").getAttribute("href"), `/?friend=${id}#friends`);
  dom.window.close();
  const plain = new JSDOM(html, { url: "https://moviemarkey.com/nope", runScripts: "dangerously", virtualConsole: new VirtualConsole() });
  assert.equal(plain.window.document.getElementById("lost-link").hidden, true, "any other wrong address: no friend hint");
  plain.window.close();
});

// NOD-483: Lately became the Feed, with your own news next to your friends'.
test("the Feed mixes your news with your friends', newest first, and is the default side", () => {
  const ctx = friendsCtx({ feedAll: true });
  const now = Date.now();
  ctx.state.me = { entries: { seen: { s: "watched", r: 3, at: now - 500 }, unseen: { s: "want", at: now - 1500 } }, hidden: {} };
  ctx.state.myReviews = { seen: { text: "My own words", at: now - 400 } };
  const html = friendsView(ctx);
  const feed = html.slice(html.indexOf('id="fr-feed"'), html.indexOf('id="fr-list"'));
  assert.match(html, /data-fr-view="feed" aria-pressed="true"/, "Feed is picked first");
  assert.match(html, /id="fr-list"[^>]*hidden/, "the Friends side waits, hidden");
  const lines = [...feed.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  assert.match(lines[0], /You reviewed Seen Movie.*My own words/, "your newest news on top");
  assert.match(lines[1], /You rated Seen Movie/);
  assert.ok(lines.some((l) => /You marked Unseen Movie/.test(l)), "your marks too");
  assert.ok(lines.some((l) => /Sam rated Seen Movie/.test(l)), "and your friend's");
  assert.ok(lines.filter((l) => /^ *You /.test(l)).every((l) => !/\(you: /.test(l)), "no 'you:' stars on your own lines");
  assert.equal((feed.match(/class="feed-you"/g) || []).length, 3, "three of your own lines, none with reactions");
});

test("the Friends side shows your friends, and a search keeps you there", () => {
  const list = friendsView(friendsCtx({ friendsView: "list" }));
  assert.match(list, /data-fr-view="list" aria-pressed="true"/);
  assert.match(list, /id="fr-feed"[^>]*hidden/);
  const searching = friendsView(friendsCtx({ peopleQ: "sa" }));
  assert.match(searching, /id="fr-feed"[^>]*hidden/, "typing a name never hides the box you typed in");
});

test("a friend's mark only shows in the Feed when you marked that movie too", () => {
  const now = Date.now();
  const ctx = friendsCtx({ feedAll: true });
  const sam = { both: { s: "want", at: now - 100 }, theirs: { s: "want", at: now - 200 } };
  ctx.friends[0].entries = sam;
  ctx.byId.set("both", { id: "both", title: "Both Marked", year: 2000, genres: [] });
  ctx.byId.set("theirs", { id: "theirs", title: "Only Theirs", year: 2000, genres: [] });
  ctx.state.me = { entries: { both: { s: "want", at: now - 300 } }, hidden: {} };
  const html = friendsView(ctx);
  const feed = html.slice(html.indexOf('id="fr-feed"'), html.indexOf('id="fr-list"'));
  assert.match(feed, /Sam<\/span><\/b> marked <b>Both Marked|Sam.*marked.*Both Marked/s, "a movie you both marked shows");
  assert.doesNotMatch(feed, /Only Theirs/, "a movie only they marked stays out");
  assert.match(feed, /You<\/b> marked <b>Both Marked/, "your own marks always show");
});
