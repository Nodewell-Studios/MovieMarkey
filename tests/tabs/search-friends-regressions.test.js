// Small bugs the code reviewer found in the rebuilt Search and the Friends tab (PR 7).
// One test per finding, so none of them can sneak back in:
//   1  a movie vanished from Search's browse rows when its short genre row was dropped
//   2  poster tooltips showed "&amp;" instead of "&"
//   3  search remembers each movie's text: safe, as long as a changed movie is a new object
//   4  someone you sent a request to showed twice (the invited card AND the waiting list)
//   5  a person with no name was "Someone" in one spot and "A friend" in another
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { searchView } from "../../src/ui/views/search.js";
import { friendsView } from "../../src/ui/views/friends.js";
import { card } from "../../src/ui/shelves.js";
import { esc } from "../../src/ui/dom.js";
import { buildCtx } from "../../src/ui/derive.js";
import { EMPTY_FILTERS } from "../../src/logic/filter.js";
import { searchMovies } from "../../src/logic/catalog.js";
import { validatePerson } from "../../src/logic/validate.js";
import { createStore } from "../../src/store/store.js";
import { takeFriend } from "../../src/shared/friend-link.js";

const dom = (html) => new JSDOM(`<body>${html}</body>`).window.document;
const texts = (doc, sel) => [...doc.querySelectorAll(sel)].map((el) => el.textContent.trim());
const movie = (id, title, year, genres, director = "Unknown") => ({ id, title, year, genres, director, cast: [] });

// Just enough of the page's data for Search to draw itself.
function searchCtx(movies, { favGenres = [] } = {}) {
  return {
    ui: { q: "", filters: { ...EMPTY_FILTERS }, filtersOpen: false, searchSort: "newest", browseAll: false, add: {} },
    movies,
    taste: { genres: favGenres.map((name) => ({ name })) },
    state: { me: { entries: {} } },
    guessFor: () => null,
    badge: () => "",
  };
}

// ---- 1: browse rows ------------------------------------------------------------------
test("Search browse: a movie from a dropped short genre row still shows in a later row", () => {
  const movies = [
    // 20 new Dramas fill the Newest row.
    ...Array.from({ length: 20 }, (_, i) => movie(`new-drama-${i}-2025`, `New Drama ${i}`, 2025, ["Drama"])),
    // 2 Westerns that are Dramas too: too few for a Western row (a row needs 4).
    movie("lonesome-trail-1970", "Lonesome Trail", 1970, ["Western", "Drama"]),
    movie("dust-and-spurs-1971", "Dust and Spurs", 1971, ["Western", "Drama"]),
    // 3 older Dramas: with the 2 Westerns, the Drama row has 5.
    ...Array.from({ length: 3 }, (_, i) => movie(`old-drama-${i}-1990`, `Old Drama ${i}`, 1990, ["Drama"])),
  ];
  // Western is the favourite genre, so its row is worked out first, then dropped.
  const doc = dom(searchView(searchCtx(movies, { favGenres: ["Western"] })));
  const rows = new Map([...doc.querySelectorAll(".shelf")].map((s) => [s.querySelector("h2").textContent.trim(), texts(s, ".card .pt")]));

  assert.deepEqual([...rows.keys()], ["Newest", "Drama"], "the 2-movie Western row is not shown");
  assert.ok(rows.get("Drama").includes("Lonesome Trail"), "Lonesome Trail moves on to the Drama row");
  assert.ok(rows.get("Drama").includes("Dust and Spurs"), "Dust and Spurs moves on to the Drama row");
  assert.equal(rows.get("Drama").length, 5);
  // Still one row per movie: nothing is drawn twice.
  const all = texts(doc, ".card .pt");
  assert.equal(new Set(all).size, all.length, "no movie shows in two rows");
});

// ---- 2: poster tooltips --------------------------------------------------------------
test("poster caption: the tooltip shows the real characters, not &amp;", () => {
  const ctx = searchCtx([]);
  const m = movie("o-brother-2000", "O Brother, Where Art Thou?", 2000, ["Comedy"], "Joel & Ethan Coen");
  const words = `2000 · Joel & Ethan Coen's "best"`;
  const cap = dom(card(ctx, m, `<b class="fit">★ 4.5</b> <span>${esc(words)}</span>`)).querySelector(".cap");
  assert.equal(cap.title, `★ 4.5 ${words}`);
  assert.equal(cap.title, cap.textContent, "pointing at a caption shows the same words as the caption");

  // And through Search itself: year and director under a poster.
  const doc = dom(searchView({ ...searchCtx([m]), ui: { ...searchCtx([]).ui, q: "brother" } }));
  assert.equal(doc.querySelector(".hero.compact .hero-t").textContent, m.title);
  const one = dom(searchView({ ...searchCtx([m, movie("brother-bear-2003", "Brother Bear", 2003, ["Family"], "Aaron Blaise & Robert Walker")]), ui: { ...searchCtx([]).ui, q: "brother" } }));
  const tips = [...one.querySelectorAll(".grid.cards .cap")].map((el) => el.title);
  assert.ok(tips.length > 0 && tips.every((t) => !/&amp;|&#39;|&quot;/.test(t)), `no escaped text in tooltips: ${tips.join(" | ")}`);
  assert.ok(tips.some((t) => t.includes(" & ")), "the & is shown as &");

  // The tooltip can't be ended early by a loose quote in a caption.
  const sneaky = dom(card(ctx, m, `<span>say "hi" onmouseover="x"</span>`)).querySelector(".cap");
  assert.equal(sneaky.hasAttribute("onmouseover"), false);
  assert.equal(sneaky.title, `say "hi" onmouseover="x"`);
});

// ---- 3: remembered search text -------------------------------------------------------
// The reviewer's worry: search remembers each movie's text, so a movie edited in place
// would be searched by its old text. Nothing in the app edits a movie in place: the store
// builds a new object whenever a movie changes. This pins that down.
test("search: a changed movie arrives as a new object, and is found by its new text only", async () => {
  let pushMovies = null;
  const adapter = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople() {}, watchReviews() {}, watchSentTo() {},
    watchMovies(cb) { pushMovies = cb; },
    async names() { return {}; },
  };
  const store = createStore(async () => adapter);
  await store.start();

  pushMovies([{ id: "my-film-2020", data: { title: "Mystery Machine", year: 2020, genres: ["Drama"], director: "Old Name" } }]);
  const before = store.state.added.get("my-film-2020");
  assert.equal(searchMovies([before], "mystery").length, 1); // its text is remembered now

  pushMovies([{ id: "my-film-2020", data: { title: "Sunrise Road", year: 2020, genres: ["Drama"], director: "New Name" } }]);
  const after = store.state.added.get("my-film-2020");
  assert.notEqual(after, before, "the store hands over a new object, never an edited old one");
  assert.equal(searchMovies([after], "sunrise").length, 1, "found by the new title");
  assert.equal(searchMovies([after], "new name").length, 1, "found by the new director");
  assert.equal(searchMovies([after], "mystery").length, 0, "the old title is gone");
  assert.equal(searchMovies([after], "old name").length, 0, "the old director is gone");
});

// ---- 4 and 5: the Friends tab --------------------------------------------------------
const INVITER = "0b6b9c1e-6a8d-4a37-9a51-8c1b2a3d4e5f"; // whose friend link you opened

// The Friends tab drawn from real derived data (ui/derive.js), with a pretend store.
//   me      my record (who I've added)
//   people  id -> their record (who they've added)
//   names   id -> name. Leave someone out and their name "hasn't loaded".
function friendsDoc({ me, people, names = {}, ui = {} }) {
  const person = (doc) => ({ doc: validatePerson({ joinedAt: 1, ...doc }), reviews: {}, sentToMe: [] });
  const state = {
    rev: 1, mode: "shared", meId: "u_me",
    me: validatePerson({ joinedAt: 1, ...me }), myReviews: {},
    people: new Map(Object.entries(people).map(([id, doc]) => [id, person(doc)])),
    added: new Map(),
  };
  const profiles = new Map(Object.entries(names).map(([id, name]) => [id, { name }]));
  const ctx = buildCtx({ store: { state }, profiles,
    ui: { friend: null, friendLink: "", inviteHidden: false, peopleQ: "", peopleAll: false, feedAll: false, ...ui } });
  return dom(friendsView(ctx));
}
const openLink = (id) => takeFriend(id ? `https://moviemarkey.com/?friend=${id}` : "https://moviemarkey.com/", null);
const count = (doc, name) => doc.body.textContent.split(name).length - 1;

test("Friends: someone you sent a request to from their friend link shows once, not twice", (t) => {
  t.after(() => openLink(null));
  openLink(INVITER);
  // I added Sam (from the link) and Jordan. Neither has accepted yet.
  const setup = {
    me: { friends: [INVITER, "u_b"] },
    people: { [INVITER]: { friends: [] }, u_b: { friends: [] } },
    names: { [INVITER]: "Sam Rivera", u_b: "Jordan Lee" },
  };
  const doc = friendsDoc(setup);
  assert.match(doc.querySelector(".invited strong").textContent, /Request sent to Sam Rivera/);
  assert.equal(count(doc, "Sam Rivera"), 1, "Sam is on the card only");
  assert.deepEqual(texts(doc, ".prow strong"), ["Jordan Lee"], "the waiting list holds everyone else");
  // The card is the only place Sam shows, so it carries the Cancel button the list had.
  const cancel = doc.querySelector('.invited [data-action="friend-remove"]');
  assert.equal(cancel?.dataset.id, INVITER, "the request can still be cancelled, from the card");

  // Sam is the only one waiting: no empty "Waiting for them to accept" list.
  const alone = friendsDoc({ ...setup, me: { friends: [INVITER] } });
  assert.equal(count(alone, "Sam Rivera"), 1);
  assert.equal(count(alone, "Waiting for them to accept"), 0);

  // With the card put away, Sam is in the waiting list instead: once, never lost.
  const hidden = friendsDoc({ ...setup, ui: { inviteHidden: true } });
  assert.equal(hidden.querySelector(".invited"), null);
  assert.deepEqual(texts(hidden, ".prow strong").sort(), ["Jordan Lee", "Sam Rivera"]);
});

test("Friends: a person with no name is called the same thing everywhere", (t) => {
  t.after(() => openLink(null));
  openLink(INVITER);
  // No names have loaded. u_f is a friend; the rest are not friends (yet).
  const setup = {
    me: { friends: ["u_f", "u_out"] },
    people: {
      [INVITER]: { friends: [] },    // opened their link: the invited card
      u_f: { friends: ["u_me"] },    // a friend
      u_in: { friends: ["u_me"] },   // asked to be my friend
      u_out: { friends: [] },        // I asked them
      u_other: { friends: [] },      // someone to add
    },
  };
  const doc = friendsDoc(setup);
  assert.equal(doc.querySelector(".invited strong").textContent, "Someone invited you");
  assert.deepEqual(texts(doc, ".prow strong"), ["Someone", "Someone", "Someone"], "requests, waiting and Add friends agree with the card");
  assert.deepEqual(texts(doc, ".person strong"), ["A friend"], "only a real friend is called A friend");

  // "Not now" moves the invited person into Add friends: still Someone, not A friend.
  const later = friendsDoc({ ...setup, ui: { inviteHidden: true } });
  assert.equal(later.querySelectorAll(".prow").length, 4);
  assert.ok(texts(later, ".prow strong").every((n) => n === "Someone"));

  // Real names always win over the stand-in.
  const named = friendsDoc({ ...setup, names: { [INVITER]: "Sam Rivera", u_f: "Ava Chen", u_in: "Jordan Lee" } });
  assert.equal(named.querySelector(".invited strong").textContent, "Sam Rivera invited you");
  assert.deepEqual(texts(named, ".person strong"), ["Ava Chen"]);
  assert.ok(texts(named, ".prow strong").includes("Jordan Lee"));
});
