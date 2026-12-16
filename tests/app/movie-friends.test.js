// A movie's one Friends section (ui/movie-page/sheet.js friendsBlock) and its "Recommended by" line.
import test from "node:test";
import assert from "node:assert/strict";
import { friendsBlock, sentLine } from "../../src/ui/movie-page/sheet-friends.js";

const ID = "heat-1995";
function ctxWith({ mine = {}, people = {}, mySent = [], ui = {}, mode = "shared", nightsOn = true } = {}) {
  const ids = Object.keys(people);
  const names = { sam: "Sam", ana: "Ana", leo: "Leo", kim: "Kim", jo: "Jo", max: "Max" };
  return {
    state: { mode, nightsOn, me: { entries: mine }, mySent, nights: [], meId: "me",
      people: new Map(ids.map((id) => [id, { doc: { entries: people[id].entries || {} }, reviews: people[id].reviews || {}, sentToMe: people[id].sent || [] }])) },
    friends: ids.map((id) => ({ id })),
    ui: { sheetOpen: new Set(), ...ui },
    nameOf: (id) => names[id] || "A friend",
    profileOf: (id) => ({ name: names[id] }),
    byId: new Map([[ID, { id: ID, title: "Heat" }]]),
  };
}

test("every friend shows Seen or Not seen; Recommend only on those who haven't seen it", () => {
  const html = friendsBlock(ctxWith({ people: {
    sam: { entries: { [ID]: { s: "watched", r: 4 } } },
    ana: { entries: { [ID]: { s: "want" } } },
    leo: {},
  } }), ID, "");
  assert.match(html, /1 of 3 seen/);
  assert.match(html, /Seen<\/span> <b class="gold">/);
  assert.match(html, /Marked it/);
  assert.match(html, /Not seen/);
  assert.equal((html.match(/data-sheet="rec"/g) || []).length, 2, "Ana and Leo, not Sam");
  assert.doesNotMatch(html, /data-v="sam"/);
  assert.match(html, /data-night-plan="heat-1995"/, "one Plan a movie night button");
  assert.ok(html.indexOf("Sam") < html.indexOf("Ana") && html.indexOf("Ana") < html.indexOf("Leo"), "seen, then Marked, then the rest");
});

test("a friend's review shows even if you haven't watched it (NOD-479)", () => {
  const people = { sam: { entries: { [ID]: { s: "watched", r: 5 } }, reviews: { [ID]: { text: "Diner scene!", at: 1 } } } };
  assert.match(friendsBlock(ctxWith({ people }), ID, ""), /Diner scene/);
  assert.doesNotMatch(friendsBlock(ctxWith({ people }), ID, ""), /Mark it Watched to read/);
  assert.match(friendsBlock(ctxWith({ people, mine: { [ID]: { s: "watched", r: 4 } } }), ID, "watched"), /Diner scene/);
});

test("Recommend opens a note box; someone you already sent it to says Recommended", () => {
  const people = { sam: {}, ana: {} };
  const open = friendsBlock(ctxWith({ people, ui: { recTo: { id: ID, to: "sam", sending: false } } }), ID, "");
  assert.match(open, /data-form="send" data-id="heat-1995" data-to="sam"/);
  const done = friendsBlock(ctxWith({ people, mySent: [{ to: "ana", movieId: ID }] }), ID, "");
  assert.match(done, /Recommended<\/span>/);
  assert.equal((done.match(/data-sheet="rec"/g) || []).length, 1);
});

test("many friends: the first five, then View all", () => {
  const people = Object.fromEntries(["sam", "ana", "leo", "kim", "jo", "max"].map((n) => [n, {}]));
  assert.equal((friendsBlock(ctxWith({ people }), ID, "").match(/class="fr-li"/g) || []).length, 5);
  assert.match(friendsBlock(ctxWith({ people }), ID, ""), /View all 6 friends/);
  assert.equal((friendsBlock(ctxWith({ people, ui: { friendsAll: ID } }), ID, "").match(/class="fr-li"/g) || []).length, 6);
});

test("no friends or not signed in: no section", () => {
  assert.equal(friendsBlock(ctxWith(), ID, ""), "");
  assert.equal(friendsBlock(ctxWith({ people: { sam: {} }, mode: "offline" }), ID, ""), "");
});

test("Recommended by: every friend who sent it, and the newest note", () => {
  const people = { sam: { sent: [{ movieId: ID, note: "Trust me", at: 2 }] }, ana: { sent: [{ movieId: ID, note: "", at: 1 }] } };
  const line = sentLine(ctxWith({ people }), ID);
  assert.match(line, /Recommended by: <b>.*Sam.*<\/b>, <b>.*Ana/);
  assert.match(line, /“Trust me”/);
  assert.equal(sentLine(ctxWith({ people: { sam: {} } }), ID), "");
});
