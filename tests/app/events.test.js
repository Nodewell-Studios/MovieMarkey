// The main tap file (src/ui/events.js), called straight with a pretend store: the taps the
// page tests don't reach. Triggers, Find it on TMDB, friends and blocking, your friend link,
// your data, the quick start's genre chips, replies and recommendations, and Find by name.
// Supabase's calls are pretend ones, so nothing reaches the internet.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause, until } from "../wait.js";
import { EMPTY_FILTERS } from "../../src/logic/filter.js";
import { BLOCKED } from "../../src/data/blocked-words.js";

// events.js reaches the real Supabase client (store/auth.js), whose BroadcastChannel would
// keep Node running: close it.
after(async () => {
  const { supabase } = await import("../../src/store/auth.js");
  await supabase.auth.stopAutoRefresh();
  supabase.auth.broadcastChannel?.close();
});

const ME = "11111111-1111-4111-8111-111111111111";
const SWEAR = `you ${BLOCKED.always.word[0]}`;
const SAYS_WORD = `MovieMarkey doesn't allow “${BLOCKED.always.word[0]}”. Try saying it another way.`; // the page check names the word (NOD-561)
const HEAT = { id: "heat-1995", title: "Heat", year: 1995, director: "Michael Mann", cast: ["Al Pacino", "Robert De Niro"], genres: ["Crime"] };

async function app(t, { html = "", store: more = {}, ctx: moreCtx = {}, ui: moreUi = {}, share, clipboard = "works" } = {}) {
  const { window, document } = useBrowser(t, { url: "https://moviemarkey.com/#friends", html: `<!doctype html><body>${html}</body>` });
  window.scrollTo = () => {};
  t.mock.method(globalThis, "fetch", async (url) => { throw new Error(`a test tried the internet: ${url}`); });
  const calls = [], toasts = [];
  if (share) window.navigator.share = async (data) => { calls.push(["share", data]); return share(data); };
  Object.defineProperty(window.navigator, "clipboard", { configurable: true,
    value: { writeText: async (text) => { calls.push(["copy", text]); if (clipboard !== "works") throw new Error("not allowed"); } } });
  const { bindEvents } = await import("../../src/ui/events.js");
  const me = { entries: {}, friends: ["sam"], ignored: ["ana"], hidden: {}, starter: { love: ["Drama"], skip: [], era: "90s" } };
  const record = (name, answer) => (...args) => { calls.push([name, ...args]); return answer(...args); };
  const store = {
    state: { mode: "shared", meId: ME, me, posters: new Map(), tmdbIds: new Map() },
    patchMe: record("patchMe", (p) => { Object.assign(me, p); return true; }),
    getDetails: async () => null,
    ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, record(k, v)])),
  };
  const ui = { drafts: {}, filters: { ...EMPTY_FILTERS }, q: "", ...moreUi };
  const ctx = { rel: { friends: ["sam"], incoming: [] }, friends: [], movies: [HEAT], nameOf: (id) => ({ sam: "Sam", ana: "Ana" })[id] || id, ...moreCtx };
  let draws = 0;
  bindEvents({ store, ui, render: () => draws++, toast: (m) => toasts.push(m), getCtx: () => ctx });
  // A button the way the screens draw them, tapped once.
  const press1 = async (attrs) => {
    document.body.insertAdjacentHTML("beforeend", `<button ${attrs}>x</button>`);
    const b = document.body.lastElementChild;
    tap(document, b);
    b.remove();
    await pause(0);
  };
  const submit = async (form) => {
    document.body.insertAdjacentHTML("beforeend", form);
    const el = document.body.lastElementChild;
    el.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await pause(0);
    return el;
  };
  return { window, document, store, ui, me, calls, toasts, press1, submit, draws: () => draws };
}

test("Triggers: the warning, then the votes; an error is shown; closing first wins", async (t) => {
  let answer = async () => ({ votes: 3 });
  const a = await app(t, { store: { getTriggers: (...args) => answer(...args) } });
  await a.press1('data-action="triggers-open" data-id="heat-1995"');
  assert.deepEqual(a.ui.triggers, { id: "heat-1995", step: "warn" });
  await a.press1('data-action="triggers-show" data-id="heat-1995"');
  assert.deepEqual(a.ui.triggers, { id: "heat-1995", step: "done", data: { votes: 3 } });

  answer = async () => { throw new Error("The votes didn't load."); };
  await a.press1('data-action="triggers-show" data-id="heat-1995"');
  assert.deepEqual(a.ui.triggers, { id: "heat-1995", step: "error", error: "The votes didn't load." });

  // Closed while the votes were on their way: they don't open it again.
  let arrive;
  answer = () => new Promise((resolve) => { arrive = resolve; });
  await a.press1('data-action="triggers-show" data-id="heat-1995"');
  assert.equal(a.ui.triggers.step, "loading");
  await a.press1('data-action="triggers-close"');
  arrive({ votes: 1 });
  await pause(0);
  assert.equal(a.ui.triggers, null);
});

test("Find it on TMDB: nothing typed, nothing found, not reachable, found, and adding one opens it", async (t) => {
  let answer = async () => [];
  const a = await app(t, { store: { findMovies: (q) => answer(q), addFromTmdb: async (id) => (id === 949 ? HEAT : null), getWatch: async () => null } });
  await a.press1('data-action="add-find"');
  assert.equal(a.calls.some((c) => c[0] === "findMovies"), false, "an empty box asks nothing");

  a.ui.q = "  Heatt ";
  await a.press1('data-action="add-find"');
  assert.deepEqual(a.ui.add, { loading: false, error: "TMDB has nothing called “Heatt”. Check the spelling?", found: [] });
  answer = async () => { throw new Error("offline"); };
  await a.press1('data-action="add-find"');
  assert.equal(a.ui.add.error, "TMDB isn't reachable right now. Try again in a minute.");
  answer = async () => [{ tmdb: 949, title: "Heat" }];
  await a.press1('data-action="add-find"');
  assert.deepEqual(a.ui.add, { loading: false, error: "", found: [{ tmdb: 949, title: "Heat" }] });

  await a.press1('data-action="add-tmdb" data-tmdb="1"');
  assert.equal(a.ui.sheet, undefined, "the server didn't add it: nothing opens");
  await a.press1('data-action="add-tmdb" data-tmdb="949"');
  assert.equal(a.ui.sheet, "heat-1995");
  assert.equal(a.ui.add.found, null, "the search box is cleared once it's added");
  a.ui.add = { loading: false, error: "x", found: [] };
  await a.press1('data-action="add-cancel"');
  assert.deepEqual(a.ui.add, { loading: false, error: "", found: null });
});

test("a review: block-list words stopped, a refused save says so, a good one is saved", async (t) => {
  let saves = false;
  const a = await app(t, { store: { setReview: async () => saves } });
  a.ui.drafts["heat-1995"] = SWEAR;
  await a.press1('data-action="save-review" data-id="heat-1995"');
  assert.deepEqual(a.toasts, [SAYS_WORD]);
  assert.equal(a.calls.some((c) => c[0] === "setReview"), false);
  a.ui.drafts["heat-1995"] = "Best diner scene ever.";
  await a.press1('data-action="save-review" data-id="heat-1995"');
  assert.equal(a.toasts[1], "This page is read-only for you");
  assert.equal(a.ui.drafts["heat-1995"], "Best diner scene ever.", "the words stay to try again");
  saves = true;
  await a.press1('data-action="save-review" data-id="heat-1995"');
  assert.equal(a.toasts[2], "Review saved");
  assert.equal(a.ui.drafts["heat-1995"], undefined);
});

test("friends: adding someone who asked makes you friends, else it's a request; removing also ignores", async (t) => {
  const a = await app(t);
  await a.press1('data-action="friend-add" data-id="ana"');
  assert.deepEqual(a.calls.at(-1), ["patchMe", { friends: ["sam", "ana"], ignored: [] }], "their ignored request comes back");
  assert.equal(a.toasts.at(-1), "Friend request sent");
  await a.press1('data-action="friend-add" data-id="sam"');
  assert.equal(a.toasts.at(-1), "You're friends now!");

  Object.assign(a.ui, { friend: "sam", unfriend: "sam" });
  await a.press1('data-action="friend-remove" data-id="sam"');
  assert.deepEqual(a.calls.at(-1), ["patchMe", { friends: ["ana"], ignored: ["sam"] }]);
  assert.deepEqual([a.ui.friend, a.ui.unfriend, a.toasts.at(-1)], [null, null, "Removed"]);

  a.store.patchMe = () => false;
  a.ui.friend = "ana";
  await a.press1('data-action="friend-remove" data-id="ana"');
  assert.equal(a.ui.friend, "ana", "not saved: their page stays open");
  assert.equal(a.toasts.at(-1), "This page is read-only for you");
});

test("blocking: their page closes and the toast names them; unblocking; both say when they fail", async (t) => {
  let ok = true;
  const a = await app(t, { store: { block: async () => ok, unblock: async () => ok } });
  Object.assign(a.ui, { friend: "sam", blockAsk: "sam" });
  await a.press1('data-action="block" data-id="sam"');
  assert.deepEqual([a.ui.friend, a.ui.blockAsk, a.toasts.at(-1)], [null, null, "Sam is blocked"]);
  await a.press1('data-action="unblock" data-id="sam"');
  assert.equal(a.toasts.at(-1), "Unblocked");
  ok = false;
  a.ui.friend = "ana";
  await a.press1('data-action="block" data-id="ana"');
  assert.deepEqual([a.ui.friend, a.toasts.at(-1)], ["ana", "Couldn't block right now. Try again."]);
  await a.press1('data-action="unblock" data-id="ana"');
  assert.equal(a.toasts.at(-1), "Couldn't unblock right now. Try again.");
});

test("your friend link: the share sheet, a copy, or shown on the page when copying is blocked", async (t) => {
  const link = `https://moviemarkey.com/?friend=${ME}#friends`;
  const phone = await app(t, { share: async () => {} });
  await phone.press1('data-action="copy-friend-link"');
  assert.deepEqual(phone.calls, [["share", { title: "MovieMarkey", text: "Add me on MovieMarkey", url: link }]]);
  const closed = await app(t, { share: async () => { throw Object.assign(new Error("closed"), { name: "AbortError" }); } });
  await closed.press1('data-action="copy-friend-link"');
  assert.deepEqual(closed.calls.map((c) => c[0]), ["share"], "closing the sheet isn't a failure");

  const computer = await app(t);
  await computer.press1('data-action="copy-friend-link"');
  assert.deepEqual([computer.calls, computer.toasts], [[["copy", link]], ["Friend link copied"]]);
  const blocked = await app(t, { clipboard: "blocked" });
  await blocked.press1('data-action="copy-friend-link"');
  assert.equal(blocked.ui.friendLink, link, "shown, to copy by hand");

  // The QR code shows under the button pressed; pressing it again hides it.
  await computer.press1('data-action="friend-qr" data-at="list"');
  assert.deepEqual(computer.ui.friendQr, { link, at: "list" });
  await computer.press1('data-action="friend-qr" data-at="list"');
  assert.equal(computer.ui.friendQr, null);
  await computer.press1('data-action="friend-qr"');
  assert.equal(computer.ui.friendQr.at, "top");
});

test("a friend link needs a real account: none on a pretend one", async (t) => {
  const a = await app(t);
  a.store.state.meId = "me";
  await a.press1('data-action="copy-friend-link"');
  await a.press1('data-action="friend-qr"');
  assert.deepEqual([a.calls, a.ui.friendQr], [[], null]);
});

test("your data: copied as a file's worth of text, or shown when copying is blocked", async (t) => {
  const mine = { me: { entries: { "heat-1995": { s: "watched", r: 5 } } } };
  const a = await app(t, { store: { exportMine: async () => mine } });
  await a.press1('data-action="export"');
  await until(() => a.toasts.length, { what: "the toast" });
  assert.deepEqual(a.calls.at(-1), ["copy", JSON.stringify(mine, null, 2)]);
  assert.deepEqual(a.toasts, ["Your data is copied"]);
  const blocked = await app(t, { clipboard: "blocked", store: { exportMine: async () => mine } });
  await blocked.press1('data-action="export"');
  await until(() => blocked.ui.exportText, { what: "the text on the page" });
  assert.equal(blocked.ui.exportText, JSON.stringify(mine, null, 2));
});

test("the quick start: opens with your saved picks, genre chips cycle love, skip, nothing, and it saves", async (t) => {
  const a = await app(t);
  Object.assign(a.ui, { sheet: "heat-1995", settings: true });
  await a.press1('data-action="starter-open"');
  assert.deepEqual(a.ui.starter, { love: ["Drama"], skip: [], era: "90s" });
  assert.deepEqual([a.ui.sheet, a.ui.settings], [null, false]);
  a.ui.starter.love.push("changed");
  assert.deepEqual(a.me.starter.love, ["Drama"], "a copy: nothing saved until Save");
  a.ui.starter.love.pop();

  await a.press1('data-sgenre="Horror"');
  assert.deepEqual(a.ui.starter.love, ["Drama", "Horror"]);
  await a.press1('data-sgenre="Horror"');
  assert.deepEqual([a.ui.starter.love, a.ui.starter.skip], [["Drama"], ["Horror"]]);
  await a.press1('data-sgenre="Horror"');
  assert.deepEqual([a.ui.starter.love, a.ui.starter.skip], [["Drama"], []]);
  await a.press1('data-era="80s"');
  assert.equal(a.ui.starter.era, "80s");

  await a.press1('data-action="starter-save"');
  assert.deepEqual(a.calls.at(-1), ["patchMe", { starter: { love: ["Drama"], skip: [], era: "80s" }, welcomed: true }]);
  assert.deepEqual([a.ui.starter, a.toasts.at(-1)], [null, "Markey's got a head start!"]);
  // With the quick start closed, a genre chip somewhere else isn't the quick start's.
  await a.press1('data-sgenre="Drama"');
  assert.equal(a.ui.starter, null);
});

test("a reply under a sent movie: blank and block-list words stopped, sent once, failed sends kept", async (t) => {
  let ok = true;
  const a = await app(t, { store: { sendReply: async () => ok } });
  const form = (words) => `<form data-form="reply" data-rec="r1"><input value="${words}"></form>`;
  await a.submit(form("   "));
  await a.submit(form(SWEAR));
  assert.deepEqual([a.calls, a.toasts], [[], [SAYS_WORD]]);
  a.ui.drafts["reply:r1"] = "Loved it";
  const sent = await a.submit(form(" Loved it "));
  assert.deepEqual(a.calls, [["sendReply", "r1", "Loved it"]]);
  assert.equal(sent.querySelector("input").value, "", "the box empties once it's sent");
  assert.equal(a.ui.drafts["reply:r1"], undefined);
  ok = false;
  const failed = await a.submit(form("Again"));
  assert.equal(failed.querySelector("input").value, "Again", "kept, to try again");
  assert.equal(a.toasts.at(-1), "That didn't send. Try again.");
  const busy = await a.submit('<form data-form="reply" data-rec="r1" data-busy="1"><input value="Twice"></form>');
  assert.equal(a.calls.length, 2, "a reply still sending isn't sent twice");
  assert.equal(busy.dataset.busy, "1");
});

test("recommending a movie: friends only, the note checked, sent, and a failed send can try again", async (t) => {
  let ok = true;
  const a = await app(t, { html: '<input id="send-note" value="">', store: { sendRec: async () => ok } });
  const form = (to) => `<form data-form="send" data-id="heat-1995" data-to="${to}"></form>`;
  await a.submit(form("ana"));
  assert.deepEqual(a.toasts, ["You can only send to friends"]);
  a.document.getElementById("send-note").value = SWEAR;
  await a.submit(form("sam"));
  assert.equal(a.toasts.at(-1), SAYS_WORD);
  assert.equal(a.calls.length, 0);

  a.document.getElementById("send-note").value = "You'll love the shootout";
  await a.submit(form("sam"));
  assert.deepEqual(a.calls, [["sendRec", "sam", "heat-1995", "You'll love the shootout"]]);
  assert.deepEqual([a.ui.recSent, a.ui.recTo, a.toasts.at(-1)], [{ "heat-1995": ["sam"] }, null, "Recommended to Sam"]);

  ok = false;
  await a.submit(form("sam"));
  assert.deepEqual([a.ui.recTo, a.toasts.at(-1)], [{ id: "heat-1995", to: "sam", sending: false }, "That didn't send. Try again."]);
  a.ui.recTo.sending = true;
  await a.submit(form("sam"));
  assert.equal(a.calls.length, 2, "one send at a time");
});

test("Find by name: asks once typing stops, keeps only the answer for what's still typed", async (t) => {
  const a = await app(t, { html: '<input id="people-q">', store: { canBlock: () => true, findPeople: async (q) => ({ people: [{ id: "sam", name: q }] }) } });
  const box = a.document.getElementById("people-q");
  type(box, "sa");
  assert.equal(a.ui.peopleFound, null, "under 3 letters asks nothing");
  type(box, "sam");
  type(box, "samu");
  await until(() => a.ui.peopleFound, { what: "the answer" });
  assert.deepEqual(a.calls.filter((c) => c[0] === "findPeople"), [["findPeople", "samu"]], "one question, for the last thing typed");
  assert.deepEqual(a.ui.peopleFound, { q: "samu", people: [{ id: "sam", name: "samu" }] });
});

test("Search: a person's name typed into the people box is added once, and only if they exist", async (t) => {
  const a = await app(t, { html: '<input id="person-input">' });
  const box = a.document.getElementById("person-input");
  const pick = (text) => { box.value = text; box.dispatchEvent(new a.window.Event("change", { bubbles: true })); };
  pick("nobody at all");
  assert.deepEqual([a.ui.filters.people, box.value], [[], "nobody at all"], "kept, to fix the spelling");
  pick("  al pacino ");
  assert.deepEqual([a.ui.filters.people, box.value], [["Al Pacino"], ""]);
  pick("Al Pacino");
  assert.deepEqual(a.ui.filters.people, ["Al Pacino"], "never twice");
});

test("a friend's page: the address follows it, and going back to the list puts it back", async (t) => {
  const a = await app(t);
  await a.press1('data-friend="sam"');
  assert.equal(a.window.location.hash, "#friends/sam");
  await a.press1('data-friend=""');
  assert.equal(a.window.location.hash, "#friends");
  assert.equal(a.ui.friend, null);
});
