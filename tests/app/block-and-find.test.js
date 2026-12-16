// NOD-465, Snapchat-easy friends: find people by name, Block and Unblock, the Settings
// switches (find me by name, which notifications), and reacting on a friend's profile.
// The database side is in tests/database/block-and-find-sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { friendsView } from "../../src/ui/views/friends.js";
import { buildCtx } from "../../src/ui/derive.js";
import { validatePerson } from "../../src/logic/validate.js";
import { buildInbox, BELL_GROUPS } from "../../src/logic/friends/inbox.js";
import { createStore } from "../../src/store/store.js";
import { fakeClock } from "../wait.js";
import { blockHandle, handleProblem } from "../../src/logic/friends/public-profile.js";

const now = Date.now();
function ctxWith({ friends = ["u_a"], requests = [], blocked = [], ui = {}, canBlock = true, canReact = true } = {}) {
  const person = (doc) => ({ doc: validatePerson({ joinedAt: 1, ...doc }), reviews: {}, sentToMe: [] });
  const people = new Map([
    ...friends.map((id) => [id, person({ friends: ["u_me"], entries: { "heat-1995": { s: "watched", r: 4, at: now - 1000 } } })]),
    ...requests.map((id) => [id, person({ friends: ["u_me"] })]),
  ]);
  const state = {
    rev: 1, mode: "shared", meId: "u_me", canReact, reactions: [], blocked,
    me: validatePerson({ joinedAt: 1, friends, entries: { "heat-1995": { s: "watched", r: 5, at: 1 } } }), myReviews: {},
    people, added: new Map(),
  };
  const names = { u_me: "Titus M", u_a: "Aliyah Burse", u_r: "Rory Request", u_bad: "Bad Actor" };
  const profiles = new Map(Object.entries(names).map(([id, name]) => [id, { name, avatarUrl: "" }]));
  return buildCtx({ store: { state, canEditProfile: () => true, canBlock: () => canBlock }, profiles,
    ui: { friend: null, friendLink: "", inviteHidden: false, peopleQ: "", peopleAll: false, feedAll: false, peopleFound: null, blockAsk: null, ...ui } });
}
const doc = (html) => new JSDOM(html).window.document;

test("find by name: people found in the database show with an Add button", () => {
  const found = { q: "sam", people: [{ id: "u_s", name: "Sam Stone", avatarUrl: "" }, { id: "u_a", name: "Aliyah Burse", avatarUrl: "" }] };
  const d = doc(friendsView(ctxWith({ ui: { peopleQ: "sam", peopleFound: found } })));
  const rows = [...d.querySelectorAll(".fr-found li")];
  assert.equal(rows.length, 1, "a friend already in Your friends isn't listed twice");
  assert.match(rows[0].textContent, /Sam Stone/);
  assert.equal(rows[0].querySelector('[data-action="friend-add"]').dataset.id, "u_s");
  assert.match(d.querySelector("#people-q").placeholder, /Search a name/);
});

test("find by name: an old answer for different letters is never shown", () => {
  const found = { q: "sam", people: [{ id: "u_s", name: "Sam Stone", avatarUrl: "" }] };
  const d = doc(friendsView(ctxWith({ ui: { peopleQ: "samx", peopleFound: found } })));
  assert.equal(d.querySelector(".fr-found"), null);
});

test("find by name: nobody found explains the switch", () => {
  const d = doc(friendsView(ctxWith({ ui: { peopleQ: "zzzz", peopleFound: { q: "zzzz", people: [] } } })));
  assert.match(d.body.textContent, /No one called “zzzz” here yet\.\s*Only people who turned on “Let people find me by name” show up/);
});

test("a friend request has Accept, Ignore and Block; Block asks first", () => {
  const d = doc(friendsView(ctxWith({ requests: ["u_r"] })));
  const btns = [...d.querySelectorAll(".people .prow button")].map((b) => b.textContent.trim());
  assert.deepEqual(btns, ["Accept", "Ignore", "Block"]);
  const asked = doc(friendsView(ctxWith({ requests: ["u_r"], ui: { blockAsk: "u_r" } })));
  const box = asked.querySelector(".fr-block-ask");
  assert.match(box.textContent, /Block Rory Request\?.*aren't told/s);
  assert.ok(box.querySelector('[data-action="block"][data-id="u_r"]'));
  assert.ok(box.querySelector('[data-action="block-cancel"]'));
});

test("people you blocked vanish from every list", () => {
  const d = doc(friendsView(ctxWith({ friends: ["u_a"], requests: ["u_bad"], blocked: [{ id: "u_bad", at: 1 }] })));
  assert.doesNotMatch(d.body.textContent, /Bad Actor/);
});

test("no Block button where blocking can't work (the offline copy)", () => {
  const d = doc(friendsView(ctxWith({ requests: ["u_r"], canBlock: false })));
  assert.equal(d.querySelector('[data-action="block-ask"]'), null);
});

test("a friend's profile: react to a movie they watched, and Block at the bottom", () => {
  const d = doc(friendsView(ctxWith({ ui: { friend: "u_a" } })));
  const row = d.querySelector(".reviews li");
  const bar = row.querySelector(".rct");
  assert.ok(bar, "the 🍿 😂 😱 buttons are on their movie");
  assert.equal(bar.querySelector("[data-react]").dataset.target, "mark");
  assert.ok(d.querySelector('[data-action="block-ask"][data-id="u_a"]'));
  const off = doc(friendsView(ctxWith({ ui: { friend: "u_a" }, canReact: false })));
  assert.equal(off.querySelector(".reviews .rct"), null, "no reactions where they can't be saved");
});

test("settings: find-me is off unless turned on, and only known notification kinds are kept", () => {
  const s = validatePerson({ settings: {} }).settings;
  assert.equal(s.findable, false);
  assert.deepEqual(s.bellOff, []);
  const t = validatePerson({ settings: { findable: "yes", bellOff: ["reactions", "nope", "reactions", "nights"] } }).settings;
  assert.equal(t.findable, false, "only a real true turns it on");
  assert.deepEqual(t.bellOff, ["reactions", "nights"]);
});

test("notifications: a kind you turned off never reaches the bell", () => {
  const rel = { friends: [], incoming: ["u_r"], outgoing: [], others: [] };
  const base = { meId: "u_me", me: { entries: {} }, rel, people: new Map(), memory: null, now };
  assert.equal(buildInbox(base).items.filter((i) => i.kind === "request").length, 1);
  assert.equal(buildInbox({ ...base, off: ["friends"] }).items.length, 0);
  assert.equal(buildInbox({ ...base, off: ["reactions"] }).items.length, 1);
  assert.deepEqual(BELL_GROUPS.map((g) => g.id), ["friends", "recs", "nights", "reviews", "reactions"], "never rename an id: they're saved");
});

test("store: Block takes them off your friends, keeps a list, and Unblock takes them off it", async (t) => {
  const clock = fakeClock(t);
  let peopleCb = null;
  const calls = [];
  const saved = [];
  const a = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(cb) { peopleCb = cb; }, watchReviews() {}, watchSentTo() {}, watchMovies() {},
    async saveMe(id, d) { saved.push(d); }, async saveReview() {}, async names() { return {}; },
    async blockedList() { return []; },
    async block(id) { calls.push(["block", id]); },
    async unblock(id) { calls.push(["unblock", id]); },
    async findPeople(q) { calls.push(["find", q]); return [{ id: "u_me", name: "Me" }, { id: "u_x", name: "X" }, { id: "u_s", name: "Sam" }]; },
  };
  const store = createStore(async () => a);
  await store.start();
  peopleCb([{ id: "u_me", data: { joinedAt: 1, friends: ["u_s", "u_x"] } }], { confirmed: true });
  assert.equal(store.canBlock(), true);
  assert.equal(await store.block("u_x"), true);
  assert.deepEqual(store.state.blocked.map((b) => b.id), ["u_x"]);
  assert.deepEqual(store.state.me.friends, ["u_s"]);
  const r = await store.findPeople("  sa ");
  assert.deepEqual(r.people, [], "under 3 letters: no question asked");
  const r2 = await store.findPeople("sam");
  assert.deepEqual(r2.people.map((p) => p.id), ["u_s"], "never yourself, never someone you blocked");
  assert.equal(await store.unblock("u_x"), true);
  assert.deepEqual(store.state.blocked, []);
  assert.deepEqual(calls.filter((c) => c[0] !== "find"), [["block", "u_x"], ["unblock", "u_x"]]);
  await clock.advance(700);
  assert.deepEqual(saved.at(-1).friends, ["u_s"], "the friend list without them is saved");
});

// NOD-539: the public page works without signing in, so the only way to shut someone you
// block out of it is a new link name. Without this, they still see your first name.
test("store: blocking gives your public link a new, hard-to-guess name", async () => {
  let peopleCb = null;
  const saves = [];
  let row = { handle: "titus", favs: [], genres: ["Crime"], badges: [], accent: "red", watched: 4 };
  let firstFails = true;
  const a = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(cb) { peopleCb = cb; }, watchReviews() {}, watchSentTo() {}, watchMovies() {},
    async saveMe() {}, async saveReview() {}, async names() { return {}; },
    async blockedList() { return []; },
    async block() {}, async unblock() {},
    async readPublic() { return row; },
    async savePublic(id, r) {
      saves.push([id, r]);
      if (firstFails) { firstFails = false; throw { code: "taken" }; }
      row = r;
    },
  };
  const store = createStore(async () => a);
  await store.start();
  peopleCb([{ id: "u_me", data: { joinedAt: 1, friends: ["u_x"] } }], { confirmed: true });
  assert.equal(await store.block("u_x"), true);
  assert.equal(saves.length, 2, "a name someone has: another one is tried");
  assert.match(row.handle, /^titus-[a-z0-9]{6}$/);
  assert.equal(handleProblem(row.handle), "");
  assert.notEqual(saves[0][1].handle, saves[1][1].handle);
  assert.equal(row.watched, 4, "only the name changes");
  assert.equal(store.state.linkAfterBlock, row.handle, "Settings and the toast learn the new name");

  row = null; // link off: nothing to rename
  assert.equal(await store.block("u_y"), true);
  assert.equal(store.state.linkAfterBlock, null);
  assert.equal(saves.length, 2);

  row = { handle: "titus", favs: [], genres: [], badges: [], accent: "red", watched: 0 };
  a.savePublic = async () => { throw new Error("offline"); };
  assert.equal(await store.block("u_z"), true, "the block itself still counts");
  assert.equal(store.state.linkAfterBlock, false, "the toast says to change it in Settings");
});

test("blockHandle: 6 random letters or numbers on the end, never past 30", () => {
  const zeros = (n) => new Uint8Array(n);
  assert.equal(blockHandle("titus", zeros), "titus-aaaaaa");
  assert.equal(blockHandle("titus", (n) => new Uint8Array(n).fill(35)), "titus-999999");
  const long = blockHandle("a".repeat(30));
  assert.ok(long.length <= 30 && handleProblem(long) === "", long);
  assert.equal(blockHandle("abc-def-ghi-jkl-mno-pq-rstu", zeros), "abc-def-ghi-jkl-mno-pq-aaaaaa", "no double dash");
  assert.notEqual(blockHandle("titus"), blockHandle("titus"));
});
