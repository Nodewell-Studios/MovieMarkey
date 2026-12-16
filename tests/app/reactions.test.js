// Reactions (NOD-399): who may react, what a tap does, the bell's lines and the store.
// The database rules are tested in reactions-sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { validateReaction, canReact, myReaction, tapResult, reactionsToMe, onMyMovie, bellGroups, targetWords, KINDS } from "../../src/logic/friends/reactions.js";
import { buildInbox, lineWords } from "../../src/logic/friends/inbox.js";
import { createStore } from "../../src/store/store.js";
import { reactBar, reactedLine, bindReactions } from "../../src/ui/reactions.js";
import { useBrowser, tap } from "../helpers/browser.js";
import { pause, until } from "../wait.js";

const DAY = 86400000;
const NOW = 100 * DAY;
const r = (from, to, movieId, target, kind, at = NOW - DAY) => ({ from, to, movieId, target, kind, at });

test("three reactions, each with an emoji and a name", () => {
  assert.deepEqual(KINDS.map((k) => k.emoji), ["🍿", "😂", "😱"]);
});

test("rows are checked as they arrive; odd ones are dropped", () => {
  assert.deepEqual(validateReaction(r("me", "sam", "heat-1995", "mark", "popcorn", 5)), r("me", "sam", "heat-1995", "mark", "popcorn", 5));
  assert.equal(validateReaction(r("me", "me", "heat-1995", "mark", "popcorn")), null, "yourself");
  assert.equal(validateReaction(r("me", "sam", "heat-1995", "mark", "heart")), null, "not one of the three");
  assert.equal(validateReaction(r("me", "sam", "heat-1995", "story", "popcorn")), null, "not mark or review");
  assert.equal(validateReaction(r("me", "sam", "__proto__", "mark", "popcorn")), null, "unsafe movie id");
  assert.equal(validateReaction(null), null);
});

test("the page follows the database's rule: friends only, real updates, any friend's review (NOD-479)", () => {
  const friendIds = new Set(["sam"]);
  const friend = { entries: { "heat-1995": { s: "watched", r: 4 }, "up-2009": { s: "want" } }, reviews: { "heat-1995": { text: "Diner scene", at: 1 } } };
  const base = { meId: "me", owner: "sam", friendIds, friend, myEntries: {} };
  assert.equal(canReact({ ...base, movieId: "heat-1995", target: "mark" }), true);
  assert.equal(canReact({ ...base, movieId: "up-2009", target: "mark" }), true, "a Marked movie");
  assert.equal(canReact({ ...base, movieId: "jaws-1975", target: "mark" }), false, "not on their lists");
  assert.equal(canReact({ ...base, movieId: "heat-1995", target: "review" }), true, "I haven't watched it: friends still read and react");
  assert.equal(canReact({ ...base, movieId: "heat-1995", target: "review", myEntries: { "heat-1995": { s: "watched" } } }), true);
  assert.equal(canReact({ ...base, movieId: "up-2009", target: "review", myEntries: { "up-2009": { s: "watched" } } }), false, "no review there");
  assert.equal(canReact({ ...base, owner: "stranger", movieId: "heat-1995", target: "mark" }), false, "not a friend");
  assert.equal(canReact({ ...base, owner: "me", friendIds: new Set(["me"]), movieId: "heat-1995", target: "mark" }), false, "yourself");
});

test("a tap adds, swaps, or (same emoji again) takes away", () => {
  const list = [r("me", "sam", "heat-1995", "mark", "popcorn"), r("sam", "me", "heat-1995", "mark", "laugh")];
  const mine = myReaction(list, "me", "sam", "heat-1995", "mark");
  assert.equal(mine.kind, "popcorn");
  assert.equal(myReaction(list, "me", "sam", "heat-1995", "review"), null);
  assert.equal(tapResult(null, "popcorn"), "add");
  assert.equal(tapResult(mine, "laugh"), "swap");
  assert.equal(tapResult(mine, "popcorn"), "remove");
});

test("reactions to me: only from friends, only on updates that still stand", () => {
  const reactions = [
    r("sam", "me", "heat-1995", "mark", "popcorn"),
    r("sam", "me", "heat-1995", "review", "laugh"),
    r("ana", "me", "heat-1995", "mark", "scream"),  // not a friend any more
    r("sam", "me", "nope-2022", "mark", "popcorn"),  // I took Nope off my lists
    r("sam", "me", "up-2009", "review", "popcorn"),  // I deleted that review
    r("me", "sam", "heat-1995", "mark", "popcorn"),  // mine, on Sam's
  ];
  const out = reactionsToMe({
    reactions, meId: "me", friendIds: new Set(["sam"]),
    myEntries: { "heat-1995": { s: "watched", r: 5 }, "up-2009": { s: "watched" } }, myReviews: { "heat-1995": { text: "Great" } },
  });
  assert.deepEqual(out.map((x) => `${x.movieId}:${x.target}`), ["heat-1995:mark", "heat-1995:review"]);
  const grouped = onMyMovie(out, "heat-1995");
  assert.equal(grouped.mark.length, 1);
  assert.equal(grouped.review.length, 1);
});

test("the bell: one line per update, newest reaction leads, old ones leave", () => {
  const mine = [
    r("sam", "me", "heat-1995", "mark", "popcorn", NOW - 3 * DAY),
    r("ana", "me", "heat-1995", "mark", "scream", NOW - DAY),
    r("sam", "me", "heat-1995", "review", "laugh", NOW - 2 * DAY),
    r("sam", "me", "up-2009", "mark", "laugh", NOW - 40 * DAY),
  ];
  const g = bellGroups(mine, { now: NOW });
  assert.equal(g.length, 2);
  assert.equal(g[0].latest.from, "ana");
  assert.equal(g[0].others, 1);
  assert.equal(g[0].kinds, "🍿😱");
  assert.equal(g[1].target, "review");
});

test("words: rating, watching, marking or review", () => {
  assert.equal(targetWords("mark", { s: "watched", r: 4 }), "your rating of");
  assert.equal(targetWords("mark", { s: "watched", r: null }), "you watching");
  assert.equal(targetWords("mark", { s: "want" }), "you marking");
  assert.equal(targetWords("review", { s: "watched" }), "your review of");
});

test("inbox: reactions to my updates become bell lines; a new one shows as new again", () => {
  const people = new Map([["sam", { doc: { entries: {} }, reviews: {}, sentToMe: [] }]]);
  const args = {
    meId: "me", me: { entries: { "heat-1995": { s: "watched", r: 5, at: 1 } }, seen: {} },
    rel: { friends: ["sam"], incoming: [], outgoing: [] }, people, myReviews: {}, now: NOW, memory: { since: 1 },
  };
  const one = buildInbox({ ...args, reactions: [r("sam", "me", "heat-1995", "mark", "popcorn")] });
  const line = one.items.find((i) => i.kind === "reaction");
  assert.ok(line && line.unread);
  const w = lineWords(line, "Sam", "Heat");
  assert.equal(`${w.who} ${w.did} ${w.title}`, "Sam reacted 🍿 to your rating of Heat");
  // Swapping to 😂 later is a new line (a new key), so it rings again.
  const two = buildInbox({ ...args, reactions: [r("sam", "me", "heat-1995", "mark", "laugh", NOW - 1000)] });
  assert.notEqual(two.items.find((i) => i.kind === "reaction").key, line.key);
  // My own reactions on Sam's movies never land in my bell.
  const three = buildInbox({ ...args, reactions: [r("me", "sam", "heat-1995", "mark", "popcorn")] });
  assert.equal(three.items.filter((i) => i.kind === "reaction").length, 0);
});

test("inbox: two people on one update read as one line", () => {
  const people = new Map([["sam", { doc: { entries: {} }, reviews: {}, sentToMe: [] }], ["ana", { doc: { entries: {} }, reviews: {}, sentToMe: [] }]]);
  const out = buildInbox({
    meId: "me", me: { entries: { "up-2009": { s: "want", at: 1 } }, seen: {} },
    rel: { friends: ["sam", "ana"], incoming: [], outgoing: [] }, people, now: NOW, memory: { since: 1 },
    reactions: [r("sam", "me", "up-2009", "mark", "popcorn", NOW - 2000), r("ana", "me", "up-2009", "mark", "laugh", NOW - 1000)],
  });
  const lines = out.items.filter((i) => i.kind === "reaction");
  assert.equal(lines.length, 1);
  const w = lineWords(lines[0], "Ana", "Up");
  assert.equal(`${w.who} ${w.did} ${w.title}`, "Ana and 1 other reacted 🍿😂 to you marking Up");
});

// ---- the store ----------------------------------------------------------------------
function fakeAdapter({ refuse = false } = {}) {
  const calls = [];
  let push = () => {};
  return {
    calls,
    send: (rows) => push(rows),
    adapter: {
      kind: "shared",
      connect: async () => ({ meId: "me", canWrite: true }),
      watchPeople: (cb) => cb([
        { id: "me", data: { joinedAt: 1, friends: ["sam"], entries: {} } },
        { id: "sam", data: { joinedAt: 1, friends: ["me"], entries: { "heat-1995": { s: "watched", r: 4, at: 1 } } } },
      ], { confirmed: true }),
      watchReviews: () => {}, watchSentTo: () => {}, watchMovies: () => {},
      watchReactions: (cb) => { push = cb; cb([]); },
      react: async (id, x) => { calls.push(["react", id, x.to, x.movieId, x.target, x.kind]); if (refuse) throw { code: "invalid_argument" }; },
      unreact: async (id, x) => { calls.push(["unreact", id, x.to, x.movieId, x.target]); },
      saveMe: async () => {},
      names: async () => ({}),
    },
  };
}

test("store: add, swap and take back, shown straight away", async () => {
  const f = fakeAdapter();
  const store = createStore(async () => f.adapter);
  await store.start();
  assert.equal(store.state.canReact, true);
  assert.equal(await store.react("sam", "heat-1995", "mark", "popcorn"), "add");
  assert.equal(store.state.reactions.length, 1);
  assert.equal(await store.react("sam", "heat-1995", "mark", "laugh"), "swap");
  assert.equal(store.state.reactions[0].kind, "laugh");
  assert.equal(await store.react("sam", "heat-1995", "mark", "laugh"), "remove");
  assert.equal(store.state.reactions.length, 0);
  assert.deepEqual(f.calls.map((c) => c[0]), ["react", "react", "unreact"]);
  // Live rows from the database are checked: the bad one is dropped.
  f.send([{ from: "sam", to: "me", movieId: "heat-1995", target: "mark", kind: "popcorn", at: 3 }, { from: "sam", to: "me", movieId: "heat-1995", target: "mark", kind: "fire", at: 3 }]);
  assert.equal(store.state.reactions.length, 1);
});

test("store: a refused reaction is put back, and does NOT stop the site saving", async () => {
  const f = fakeAdapter({ refuse: true });
  const store = createStore(async () => f.adapter);
  await store.start();
  assert.equal(await store.react("sam", "heat-1995", "mark", "popcorn"), false);
  assert.deepEqual(store.state.reactions, []);
  assert.equal(store.state.canWrite, true);
  assert.equal(store.state.note, "");
});

test("store: nonsense taps never reach the database", async () => {
  const f = fakeAdapter();
  const store = createStore(async () => f.adapter);
  await store.start();
  assert.equal(await store.react("sam", "heat-1995", "mark", "heart"), false);
  assert.equal(await store.react("sam", "heat-1995", "story", "popcorn"), false);
  assert.equal(await store.react("me", "heat-1995", "mark", "popcorn"), false);
  assert.equal(await store.react("nobody", "heat-1995", "mark", "popcorn"), false);
  assert.equal(f.calls.length, 0);
});

// ---- how it's drawn -------------------------------------------------------------------
function drawCtx({ reactions = [], myEntries = {}, myReviews = {}, canReact: allowed = true, mode = "shared" } = {}) {
  const people = new Map([["sam", { doc: { entries: { "heat-1995": { s: "watched", r: 4 }, "nope-2022": { s: "watched", r: 5 } } }, reviews: { "heat-1995": { text: "Diner scene", at: 1 } } }]]);
  return {
    state: { canReact: allowed, mode, meId: "me", people, reactions, me: { entries: myEntries }, myReviews },
    rel: { friends: ["sam"] },
    nameOf: (id) => (id === "sam" ? "Sam" : "Someone"),
    profileOf: (id) => ({ name: id === "sam" ? "Sam" : "Someone", avatarUrl: "" }),
  };
}

test("drawn: three labelled buttons, yours lit and pressed", () => {
  const html = reactBar(drawCtx({ reactions: [r("me", "sam", "heat-1995", "mark", "laugh")] }), { owner: "sam", movieId: "heat-1995", target: "mark", about: "Sam's rating of Heat" });
  assert.equal((html.match(/data-react=/g) || []).length, 3);
  assert.match(html, /role="group" aria-label="React to Sam&#39;s rating of Heat"|aria-label="React to Sam's rating of Heat"/);
  assert.match(html, /class="rct-b on" data-react="laugh"[^>]*aria-pressed="true"/);
  assert.match(html, /data-react="popcorn"[^>]*aria-pressed="false"/);
  assert.match(html, /You reacted/);
});

test("drawn: any friend's review, nothing off the website", () => {
  assert.notEqual(reactBar(drawCtx(), { owner: "sam", movieId: "heat-1995", target: "review" }), "", "haven't watched Heat: still fine");
  assert.notEqual(reactBar(drawCtx({ myEntries: { "heat-1995": { s: "watched" } } }), { owner: "sam", movieId: "heat-1995", target: "review" }), "");
  assert.equal(reactBar(drawCtx({ canReact: false }), { owner: "sam", movieId: "heat-1995", target: "mark" }), "", "where reactions can't be saved");
  assert.equal(reactBar(drawCtx({ mode: "offline" }), { owner: "sam", movieId: "heat-1995", target: "mark" }), "", "the offline copy");
  assert.equal(reactBar(drawCtx(), { owner: "stranger", movieId: "heat-1995", target: "mark" }), "", "not a friend");
});

test("drawn: your own movie says who reacted, and to what", () => {
  const ctx = drawCtx({
    myEntries: { "heat-1995": { s: "watched", r: 5 } }, myReviews: { "heat-1995": { text: "Mine" } },
    reactions: [r("sam", "me", "heat-1995", "mark", "popcorn"), r("sam", "me", "heat-1995", "review", "scream")],
  });
  const html = reactedLine(ctx, "heat-1995");
  assert.match(html, /🍿.*Sam.*reacted to your rating/s);
  assert.match(html, /😱.*Sam.*reacted to your review/s);
  assert.equal(reactedLine(ctx, "nope-2022"), "");
});

// The taps (bindReactions), with a pretend store whose saving you control.
function reactTaps(t, { calm = false } = {}) {
  const { document } = useBrowser(t, { html: `<!doctype html><html${calm ? ' class="calm"' : ""}><body>
    <div class="bar-a">${["popcorn", "laugh"].map((k) => `<button data-react="${k}" data-owner="sam" data-movie="heat-1995" data-target="mark">${k}</button>`).join("")}</div>
    <div class="bar-b"><button data-react="popcorn" data-owner="sam" data-movie="heat-1995" data-target="mark">again</button></div>
    <button id="other">Other</button></body></html>` });
  const calls = [], toasts = [];
  let answer = () => true;
  const store = {
    state: { meId: "me", reactions: [] },
    react: (owner, movie, target, kind) => {
      calls.push([owner, movie, target, kind]);
      // Like the real store: the change shows at once, the save comes later.
      store.state.reactions = [{ from: "me", to: owner, movieId: movie, target, kind }];
      return Promise.resolve().then(() => answer());
    },
  };
  bindReactions({ store, toast: (m) => toasts.push(m) });
  return { document, calls, toasts, answer: (fn) => { answer = fn; } };
}

test("tapped: the store gets the reaction, and every copy of that emoji bounces", async (t) => {
  const page = reactTaps(t);
  tap(page.document, '.bar-a [data-react="popcorn"]');
  assert.deepEqual(page.calls, [["sam", "heat-1995", "mark", "popcorn"]]);
  await until(() => page.document.querySelectorAll(".pop").length === 2, { what: "both popcorn buttons to bounce" });
  assert.equal(page.document.querySelector('[data-react="laugh"]').classList.contains("pop"), false, "only the one picked");
  await pause(0);
  assert.deepEqual(page.toasts, [], "saved: nothing to say");
  tap(page.document, "#other");
  assert.equal(page.calls.length, 1, "a tap on anything else isn't a reaction");
});

test("tapped: a failed save says so, and a double tap only sends once", async (t) => {
  const page = reactTaps(t);
  let finish;
  page.answer(() => new Promise((resolve) => { finish = resolve; }));
  tap(page.document, '.bar-a [data-react="laugh"]');
  tap(page.document, '.bar-a [data-react="laugh"]');
  await until(() => finish, { what: "the save to start" });
  assert.equal(page.calls.length, 1, "the second tap came while the first was saving");
  finish(false);
  await until(() => page.toasts.length, { what: "the toast" });
  assert.deepEqual(page.toasts, ["That reaction didn't go through. Try again."]);
  // Once it's done, the same button works again.
  page.answer(() => true);
  tap(page.document, '.bar-a [data-react="laugh"]');
  assert.equal(page.calls.length, 2);
});

test("tapped with animations reduced: saved the same, no bounce", async (t) => {
  const page = reactTaps(t, { calm: true });
  tap(page.document, '.bar-a [data-react="popcorn"]');
  await pause(50);
  assert.equal(page.calls.length, 1);
  assert.equal(page.document.querySelectorAll(".pop").length, 0);
});
