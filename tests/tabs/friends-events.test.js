// The Friends tab's view-only taps and keys (src/ui/friends-events.js): Feed or Friends, the
// order of your friends, the kind of news, the order of a friend's movies, Show more, a name
// that opens a profile, and Esc back to all friends. Nothing here is saved; it changes `ui`.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, press, tap } from "../helpers/browser.js";

const PAGE = `<!doctype html><body>
  <button data-fr-view="list" id="v-list">Friends</button><button data-fr-view="feed" id="v-feed">Feed</button>
  <button data-fr-view="other" id="v-odd">?</button>
  <button data-fr-sort="name" id="sort">A to Z</button>
  <button data-fr-feed="reviews" id="feed">Reviews</button>
  <button data-fr-msort="top" id="msort">Top rated</button>
  <button data-fr-more id="more">Show more</button>
  <button data-friend="u_ana" id="ana">Ana</button>
  <button data-movie="m1" id="movie"><span data-who="u sam/1" id="who">Sam</span></button>
  <p id="plain">words</p><input id="box">
</body>`;

async function friendsTab(t, ui = {}) {
  const { window, document } = useBrowser(t, { url: "https://moviemarkey.com/#friends", html: PAGE });
  const { bindFriendsEvents } = await import("../../src/ui/friends-events.js");
  const state = { tab: "friends", peopleQ: "sam", ...ui };
  let draws = 0;
  bindFriendsEvents({ ui: state, render: () => draws++ });
  return { window, document, ui: state, draws: () => draws };
}

test("friends-events: Feed or Friends, and going back to the Feed lets a name search go", async (t) => {
  const { document, ui, draws } = await friendsTab(t);
  tap(document, "#v-list");
  assert.equal(ui.friendsView, "list");
  assert.equal(ui.peopleQ, "sam", "the search stays on Friends");
  tap(document, "#v-odd");
  assert.equal(ui.friendsView, "feed", "anything but list is the Feed");
  assert.equal(ui.peopleQ, "");
  assert.equal(draws(), 2);
});

test("friends-events: the orders, the kind of news and Show more", async (t) => {
  const { document, ui, draws } = await friendsTab(t, { feedAll: true });
  tap(document, "#sort");
  assert.equal(ui.friendSort, "name");
  tap(document, "#feed");
  assert.equal(ui.feedKind, "reviews");
  assert.equal(ui.feedAll, false, "a new kind starts short");
  tap(document, "#more");
  assert.equal(ui.theirShown, 120, "Show more adds a page of 60");
  tap(document, "#msort");
  assert.equal(ui.theirSort, "top");
  assert.equal(ui.theirShown, 60, "a new order starts at one page");
  tap(document, "#more");
  assert.equal(ui.theirShown, 120);
  assert.equal(draws(), 5);
});

test("friends-events: another friend starts short and recent, and leaves the redraw to ui/events.js", async (t) => {
  const { document, ui, draws } = await friendsTab(t, { theirShown: 180, theirSort: "top" });
  tap(document, "#ana");
  assert.equal(ui.theirShown, 60);
  assert.equal(ui.theirSort, "recent");
  assert.equal(draws(), 0);
  tap(document, "#plain");
  assert.equal(draws(), 0, "a tap on nothing of ours changes nothing");
});

test("friends-events: a name inside a movie button opens that person, not the movie", async (t) => {
  const { window, document } = await friendsTab(t);
  let movieSaw = false;
  document.querySelector("#movie").addEventListener("click", () => { movieSaw = true; });
  const ev = new window.MouseEvent("click", { bubbles: true, cancelable: true });
  document.querySelector("#who").dispatchEvent(ev);
  assert.equal(window.location.hash, "#friends/u%20sam%2F1");
  assert.equal(ev.defaultPrevented, true);
  assert.equal(movieSaw, false, "the button around it never hears the tap");
});

test("friends-events: Esc on a friend's page goes back to all friends, but not while typing or elsewhere", async (t) => {
  const { document, ui, draws } = await friendsTab(t, { friend: "u_ana", unfriend: "u_ana" });
  press(document.querySelector("#box"), "Escape");
  assert.equal(ui.friend, "u_ana", "Esc in a text box is the box's");
  press(document.body, "Enter");
  assert.equal(ui.friend, "u_ana");
  press(document.body, "Escape");
  assert.equal(ui.friend, null);
  assert.equal(ui.unfriend, null);
  assert.equal(draws(), 1);
  ui.friend = "u_ana";
  ui.tab = "home";
  press(document.body, "Escape");
  assert.equal(ui.friend, "u_ana", "only on the Friends tab");
});
