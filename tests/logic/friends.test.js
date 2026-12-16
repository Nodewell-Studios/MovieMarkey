// Friend requests, Watch together, You vs them and the activity feed (src/logic/friends/friends.js).
import test from "node:test";
import assert from "node:assert/strict";
import { relationships, watchTogether, youVsThem, activityFeed } from "../../src/logic/friends/friends.js";

const person = (doc) => ({ doc: { joinedAt: 1, ...doc } });

test("requests: friends only when both added each other", () => {
  const people = new Map([
    ["me", person({})],
    ["sam", person({ friends: ["me"] })],     // both added -> friend
    ["ava", person({ friends: ["me"] })],     // they added me -> request
    ["leo", person({})],                      // I added them -> waiting
    ["zed", person({})],                      // nobody added -> stranger
    ["ig", person({ friends: ["me"] })],      // they added me, I ignored
    ["new", { doc: {} }],                     // never joined -> not shown
  ]);
  const r = relationships("me", { friends: ["sam", "leo"], ignored: ["ig"] }, people);
  assert.deepEqual(r, { friends: ["sam"], incoming: ["ava"], outgoing: ["leo"], others: ["zed", "ig"] });
});

test("watch together: movies you've both marked", () => {
  const mine = { a: { s: "want" }, b: { s: "want" }, c: { s: "watched" } };
  const theirs = { a: { s: "want" }, b: { s: "watched" }, c: { s: "want" } };
  assert.deepEqual(watchTogether(mine, theirs), ["a"]);
});

test("you vs them: loved together, disagreements, and their favourites you haven't seen", () => {
  const w = (r) => ({ s: "watched", r });
  const mine = { heat: w(5), up: w(1.5), alien: w(4), dune: { s: "want" } };
  const theirs = { heat: w(4.5), up: w(4.5), alien: w(4), dune: w(5), nope: w(4.5), hidden1: w(5), meh: w(3) };
  const v = youVsThem(mine, theirs, { hidden: { hidden1: 1 } });
  assert.deepEqual(v.bothLoved.map((x) => x.id), ["heat", "alien"]);
  assert.deepEqual(v.disagreements.map((x) => x.id), ["up"]);
  assert.deepEqual(v.theirFaves.map((x) => x.id), ["dune", "nope"]); // hidden1 left out
});

test("activity: newest first, last 30 days, and review text never appears", () => {
  const now = 100 * 86400000;
  const friends = [{
    id: "sam",
    entries: { heat: { s: "watched", r: 5, at: now - 1000 }, up: { s: "want", at: now - 5000 }, old: { s: "watched", r: 3, at: now - 40 * 86400000 }, nope: { s: "watched", r: 4, at: now - 3000 } },
    reviews: { heat: { text: "SECRET ENDING", at: now - 900 }, nope: { text: "SECRET TOO", at: now - 2900 } },
  }];
  const feed = activityFeed(friends, { heat: { s: "watched", r: 4 } }, { now });
  assert.deepEqual(feed.map((e) => `${e.kind}:${e.movieId}`), ["reviewed:heat", "rated:heat", "reviewed:nope", "rated:nope", "marked:up"]);
  assert.ok(!JSON.stringify(feed).includes("SECRET"));
});
