// You and your friends in the store (src/store/social.js): Find by name and Block, sending a
// movie, movie notes, reactions and movie nights. Each one hands the work to the database
// adapter, shows a change at once where it can, and puts it back if the database says no.
import test from "node:test";
import assert from "node:assert/strict";
import { socialMethods } from "../../src/store/social.js";
import { WORDS_MSG } from "../../src/logic/words.js";

const HOUR = 60 * 60 * 1000;

// The store's insides that social.js uses, with a pretend adapter. `seen` records what it did.
function fakeCore({ adapter = {}, canChange = true, state = {} } = {}) {
  const seen = { emits: 0, problems: [], changed: [], calls: [] };
  const core = {
    state: {
      mode: "shared", meId: "u_me", blocked: [], canReact: true, nightsOn: true, nights: [], reactions: [],
      me: { friends: ["u_sam", "u_kai"], ignored: ["u_zed"] },
      people: new Map([["u_sam", { doc: { friends: ["u_me"] } }], ["u_kai", { doc: { friends: [] } }]]),
      replies: new Map(),
      ...state,
    },
    seen,
    adapter,
    emit: () => seen.emits++,
    problem: (e) => seen.problems.push(e),
    canChange: () => canChange,
    changeMe: (patch) => seen.changed.push(patch),
    retryOnce: (fn) => fn(),
    titleOf: (id) => `Title of ${id}`,
  };
  return { core, store: socialMethods(core), seen, state: core.state };
}

// An adapter whose every method records its call, and throws `fail` for the names in `failing`.
function recorder(calls, { failing = [], fail = { code: "unavailable" }, answers = {} } = {}) {
  const names = ["findPeople", "block", "unblock", "sendRec", "sendReply", "deleteReply", "react", "unreact",
    "planNight", "replyNight", "cancelNight", "sayInNight", "unsayInNight"];
  return Object.fromEntries(names.map((n) => [n, async (...args) => {
    calls.push([n, ...args]);
    if (failing.includes(n)) throw fail;
    return answers[n];
  }]));
}

test("Find by name: 3 letters at least, never you or someone you blocked, and a failure says why", async () => {
  const calls = [];
  const people = [{ id: "u_me" }, { id: "u_ann" }, { id: "u_bad" }];
  let { store } = fakeCore({ adapter: recorder(calls, { answers: { findPeople: people } }), state: { blocked: [{ id: "u_bad", at: 1 }] } });
  assert.deepEqual(await store.findPeople("  an "), { ok: true, people: [] }, "under 3 letters asks nothing");
  assert.deepEqual(calls, []);
  assert.deepEqual(await store.findPeople(`  ann${"x".repeat(80)}`), { ok: true, people: [{ id: "u_ann" }] });
  assert.equal(calls[0][1].length, 60, "what was typed is cut to 60 letters");
  ({ store } = fakeCore({ adapter: recorder([], { failing: ["findPeople"], fail: { code: "rate" } }) }));
  assert.deepEqual(await store.findPeople("annie"), { ok: false, people: [], code: "rate" });
  ({ store } = fakeCore({ adapter: recorder([], { failing: ["findPeople"], fail: new Error("x") }) }));
  assert.equal((await store.findPeople("annie")).code, "unavailable");
  ({ store } = fakeCore());
  assert.deepEqual(await store.findPeople("annie"), { ok: true, people: [] }, "no finder, no people");
});

test("Block takes them off your friends and ignored lists; Unblock lets them back", async () => {
  const calls = [];
  const { store, seen, state } = fakeCore({ adapter: recorder(calls), state: { me: { friends: ["u_sam", "u_kai"], ignored: ["u_zed"] } } });
  assert.equal(store.canBlock(), true);
  assert.equal(await store.block("u_me"), false, "you can't block yourself");
  assert.equal(await store.block(""), false);
  assert.equal(await store.block("u_sam"), true);
  assert.deepEqual(state.blocked.map((b) => b.id), ["u_sam"]);
  assert.deepEqual(seen.changed, [{ friends: ["u_kai"], ignored: ["u_zed"] }]);
  assert.equal(await store.block("u_new"), true, "blocking a stranger changes no list");
  assert.equal(seen.changed.length, 1);
  assert.equal(await store.unblock("u_sam"), true);
  assert.deepEqual(state.blocked.map((b) => b.id), ["u_new"]);
  assert.deepEqual(calls.map((c) => c[0]), ["block", "block", "unblock"]);
});

test("Block and Unblock answer false when the database says no, or nothing can change", async () => {
  let { store, state } = fakeCore({ adapter: recorder([], { failing: ["block", "unblock"] }), state: { blocked: [{ id: "u_x", at: 1 }] } });
  assert.equal(await store.block("u_sam"), false);
  assert.equal(await store.unblock("u_x"), false);
  assert.deepEqual(state.blocked, [{ id: "u_x", at: 1 }], "nothing changed on screen");
  ({ store } = fakeCore({ adapter: recorder([]), canChange: false }));
  assert.equal(await store.block("u_sam"), false);
  assert.equal(await store.unblock("u_sam"), false);
  ({ store } = fakeCore({ state: { mode: "offline" } }));
  assert.equal(store.canBlock(), false);
});

test("Sending a movie: only to someone you know, a real movie id, and a note of 280 letters at most", async () => {
  const calls = [];
  const { store, seen } = fakeCore({ adapter: recorder(calls) });
  assert.equal(await store.sendRec("u_stranger", "heat-1995", "hi"), false);
  assert.equal(await store.sendRec("u_sam", "../bad", "hi"), false);
  assert.equal(await store.sendRec("u_sam", "heat-1995", "y".repeat(400)), true);
  const [name, me, rec, extra] = calls[0];
  assert.equal(name, "sendRec");
  assert.equal(me, "u_me");
  assert.deepEqual([rec.to, rec.movieId, rec.note.length], ["u_sam", "heat-1995", 280]);
  assert.deepEqual(extra, { title: "Title of heat-1995" });
  const failing = fakeCore({ adapter: recorder([], { failing: ["sendRec"] }) });
  assert.equal(await failing.store.sendRec("u_sam", "heat-1995"), false);
  assert.deepEqual(failing.seen.problems, [{ code: "unavailable" }], "a failed send is reported");
  assert.equal(seen.problems.length, 0);
});

test("Movie notes: a reply goes under the sent movie's own id; you delete only your own", async () => {
  const calls = [];
  const replies = new Map([["u_sam:r1", [{ id: "n1", from: "u_me" }, { id: "n2", from: "u_sam" }]]]);
  const { store, seen, state } = fakeCore({ adapter: recorder(calls), state: { replies } });
  assert.equal(await store.sendReply("u_sam:r1", "   "), false, "an empty reply isn't sent");
  assert.equal(await store.sendReply("u_sam:r1", " good one "), true);
  assert.deepEqual([calls[0][0], calls[0][2].recId, calls[0][2].text], ["sendReply", "r1", "good one"]);
  assert.equal(await store.deleteReply("n2"), false, "someone else's note stays");
  assert.equal(await store.deleteReply("n1"), true);
  assert.deepEqual(state.replies.get("u_sam:r1").map((r) => r.id), ["n2"], "gone from the screen at once");
  assert.equal(seen.emits, 1);
  const failing = fakeCore({ adapter: recorder([], { failing: ["sendReply", "deleteReply"] }), state: { replies } });
  assert.equal(await failing.store.sendReply("u_sam:r1", "hi"), false);
  assert.equal(await failing.store.deleteReply("n1"), false);
  assert.equal(failing.seen.problems.length, 2);
  assert.equal((await fakeCore({ state: { mode: "offline" }, adapter: recorder([]) }).store.sendReply("u_sam:r1", "hi")), false);
});

test("Reactions: a tap adds, another emoji swaps, the same one takes it away", async () => {
  const calls = [];
  const { store, state } = fakeCore({ adapter: recorder(calls) });
  assert.equal(await store.react("u_sam", "heat-1995", "mark", "popcorn"), "add");
  assert.deepEqual(state.reactions.map((r) => r.kind), ["popcorn"]);
  assert.equal(await store.react("u_sam", "heat-1995", "mark", "laugh"), "swap");
  assert.deepEqual(state.reactions.map((r) => r.kind), ["laugh"]);
  assert.equal(await store.react("u_sam", "heat-1995", "mark", "laugh"), "remove");
  assert.deepEqual(state.reactions, []);
  assert.deepEqual(calls.map((c) => c[0]), ["react", "react", "unreact"]);
  for (const bad of [["u_sam", "heat-1995", "mark", "angry"], ["u_sam", "heat-1995", "diary", "popcorn"],
    ["u_me", "heat-1995", "mark", "popcorn"], ["u_stranger", "heat-1995", "mark", "popcorn"], ["u_sam", "../x", "mark", "popcorn"]]) {
    assert.equal(await store.react(...bad), false, bad.join(" "));
  }
});

test("Reactions: one the database refuses is put back, and stops nothing else", async () => {
  const { store, state, seen } = fakeCore({ adapter: recorder([], { failing: ["react"] }) });
  assert.equal(await store.react("u_sam", "heat-1995", "review", "scream"), false);
  assert.deepEqual(state.reactions, []);
  assert.equal(seen.emits, 2, "shown, then put back");
  assert.deepEqual(seen.problems, [], "a refused reaction doesn't stop the site saving");
});

test("Planning a movie night: what's wrong in plain words, or \"\" once it's saved", async () => {
  const calls = [];
  const { store } = fakeCore({ adapter: recorder(calls) });
  const at = Date.now() + 2 * HOUR;
  assert.equal(await store.planNight({ movieId: "../x", at, invite: ["u_sam"] }), "That movie can't be planned.");
  assert.equal(await store.planNight({ movieId: "heat-1995", at: Date.now() - 2 * HOUR, invite: ["u_sam"] }), "That time has already passed. Pick a later one.");
  assert.equal(await store.planNight({ movieId: "heat-1995", at, invite: ["u_kai"] }), "You can only invite friends.", "u_kai hasn't added you back");
  assert.equal(await store.planNight({ movieId: "heat-1995", at, invite: ["u_sam", "u_sam"], note: "  bring snacks  " }), "");
  const [name, me, night, extra] = calls[0];
  assert.deepEqual([name, me, night.movieId, night.at, night.note, night.invite], ["planNight", "u_me", "heat-1995", at, "bring snacks", ["u_sam"]]);
  assert.match(night.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(extra, { title: "Title of heat-1995" });
  assert.equal(await fakeCore({ state: { nightsOn: false } }).store.planNight({ movieId: "heat-1995", at, invite: ["u_sam"] }), "Movie nights can't be saved right now.");
});

test("Planning a movie night: each refusal from the database has its own words", async () => {
  const at = Date.now() + HOUR;
  const plan = async (fail) => {
    const { store, seen } = fakeCore({ adapter: recorder([], { failing: ["planNight"], fail }) });
    return [await store.planNight({ movieId: "heat-1995", at, invite: ["u_sam"] }), seen.problems.length];
  };
  assert.deepEqual(await plan({ code: "words" }), [WORDS_MSG, 0]);
  assert.deepEqual(await plan({ code: "invalid_argument" }), ["That night couldn't be saved. Check everyone you picked is still your friend, then try again.", 0]);
  assert.deepEqual(await plan({ code: "unavailable" }), ["That night didn't save. Check your connection and try again.", 1]);
});

test("Movie night answers, cancelling and the chat show at once and are put back if the save fails", async () => {
  const night = () => ({ id: "n1", host: "u_me", invites: [{ person: "u_me", reply: "invited" }, { person: "u_sam", reply: "going" }],
    comments: [{ id: "c1", person: "u_me" }, { id: "c2", person: "u_sam" }] });
  const calls = [];
  let { store, state } = fakeCore({ adapter: recorder(calls), state: { nights: [night()] } });
  assert.equal(await store.replyNight("n1", "maybe"), false, "only going, no or invited");
  assert.equal(await store.replyNight("n1", "going"), true);
  assert.deepEqual(state.nights[0].invites.map((i) => i.reply), ["going", "going"], "only your own answer changes");
  assert.equal(await store.sayInNight("n1", "   "), false);
  assert.equal(await store.sayInNight("n9", "hi"), false, "no such night");
  assert.equal(await store.sayInNight("n1", " see you there "), true);
  assert.equal(calls.at(-1)[3], "see you there");
  assert.equal(await store.unsayInNight("n1", "c2"), false, "someone else's line stays");
  assert.equal(await store.unsayInNight("n1", "c1"), true);
  assert.deepEqual(state.nights[0].comments.map((c) => c.id), ["c2"]);
  assert.equal(await store.cancelNight("n1"), true);
  assert.deepEqual(state.nights, []);

  ({ store, state } = fakeCore({ adapter: recorder([], { failing: ["replyNight", "cancelNight", "sayInNight", "unsayInNight"] }), state: { nights: [night()] } }));
  const before = state.nights;
  assert.equal(await store.replyNight("n1", "no"), false);
  assert.equal(await store.unsayInNight("n1", "c1"), false);
  assert.equal(await store.cancelNight("n1"), false);
  assert.equal(await store.sayInNight("n1", "hi"), false);
  assert.equal(state.nights, before, "every change was put back");
  ({ store, state } = fakeCore({ adapter: recorder([]), state: { nights: [{ ...night(), host: "u_sam" }] } }));
  assert.equal(await store.cancelNight("n1"), false, "only the host cancels");
});
