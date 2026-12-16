// STANDARDS Code 5: every cap a person can hit is a named number in src/logic/limits.js with its
// plain words, and this file hits each one and reads those words where the person sees them.
//
// If you do this: add a cap to LIMITS and nothing here
// Then this happens: "every cap is hit" fails and names it. Give it a line in HITS (what the
// person does to reach it), or put it on a text box with data-cap="<its name>".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { LIMITS, ROW_CAPS, KEPT } from "../../src/logic/limits.js";
import { commas } from "../../src/logic/commas.js";
import { refused } from "../../src/ui/refused.js";
import { listMethods } from "../../src/store/list-saves.js";
import { addRewatch } from "../../src/logic/diary.js";
import { checkNight } from "../../src/logic/friends/nights.js";
import { checkName } from "../../src/logic/lists.js";
import { passwordProblem, nameProblem } from "../../src/logic/sign-in.js";
import { handleProblem } from "../../src/logic/friends/public-profile.js";
import { profileActions, startActions } from "../../src/ui/taste-actions.js";
import { addFriends } from "../../src/logic/friends/friends.js";
import { excludeMore } from "../../src/logic/filter.js";
import { fail } from "../../src/store/adapters/db-rows.js";
import { replyThread } from "../../src/ui/views/home.js";
import { friendsView } from "../../src/ui/views/friends.js";
import { personView } from "../../src/ui/views/person.js";
import { listView } from "../../src/ui/views/list.js";
import { readFiles } from "../../src/ui/letterboxd/letterboxd-file.js";
import { buildCtx } from "../../src/ui/derive.js";
import { validatePerson } from "../../src/logic/validate.js";
import { createStore } from "../../src/store/store.js";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause } from "../wait.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const doc = (html) => new JSDOM(html).window.document;
const text = (html, sel) => doc(html).querySelector(sel)?.textContent.trim() ?? null;
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// ---- what the person does to reach each cap -------------------------------------------------
// Each line gives the words the person sees with `n` of the thing: the test runs it at the cap
// (the words must be the cap's own) and one short of it (they must not show).

const shelf = (n) => ({ mode: "shared", me: { entries: Object.fromEntries(many(n, (i) => [`film-${i}`, { s: "watched", r: null, at: 1 }])) } });

async function newList(n) {
  const lists = many(n, (i) => ({ id: `l${i}`, owner: "me", name: `List ${i}`, at: 1, movies: [] }));
  const core = { state: { listsOn: true, mode: "shared", meId: "me", lists }, emit() {}, problem() {}, retryOnce: (f) => f(), canChange: () => true,
    adapter: { makeList: async () => {} } };
  return (await listMethods(core).createList("One more")).error;
}

function fullList(n) {
  const list = { id: "l1", owner: "me", name: "Heists", at: 1, movies: many(n, (i) => ({ id: `film-${i}`, at: 1 })) };
  const ctx = { state: { mode: "shared", listsOn: true, listsReady: true, meId: "me", lists: [list], me: { entries: {} } },
    ui: { list: "l1", listQ: "" }, byId: new Map(), movies: [], nameOf: () => "" };
  return doc(listView(ctx)).querySelector("#lst-find").getAttribute("placeholder");
}

const ADDED = { today: "2026-12-12", newId: "abcd1234" };
function rewatch(n) {
  const me = { entries: { "heat-1995": { s: "watched", r: 4, at: Date.UTC(2025, 0, 1) } },
    diary: { "heat-1995": { r1: 4, again: many(n, (i) => ({ id: `id${i}xx`, d: "2026-01-01", r: null })) } } };
  return addRewatch(me, { movieId: "heat-1995", day: "2026-02-01" }, ADDED).error ?? "";
}
function diaryMovie(n) {
  const diary = Object.fromEntries(many(n, (i) => [`film-${i}`, { r1: null, again: [{ id: `id${i}xx`, d: "2026-01-01", r: null }] }]));
  const me = { entries: { "heat-1995": { s: "watched", r: 4, at: Date.UTC(2025, 0, 1) } }, diary };
  return addRewatch(me, { movieId: "heat-1995", day: "2026-02-01" }, ADDED).error ?? "";
}

function replies(n) {
  const ctx = { state: { canReply: true, meId: "me" }, ui: { drafts: {} }, nameOf: () => "Sam" };
  const html = replyThread(ctx, "sam:r1", many(n, (i) => ({ id: `x${i}`, from: "sam", text: `reply ${i}` })));
  assert.equal(doc(html).querySelector("form.reply") === null, html.includes(LIMITS.replies.says), "a full chat has no reply box");
  return html;
}

async function sentToday(t) {
  const { document } = useBrowser(t, { html: '<button class="gear">Settings</button><button id="ct-open" data-contact="open">Contact us</button>' });
  const { bindContact } = await import("../../src/ui/contact.js");
  const store = { state: { meId: "me" }, canContact: () => true, subscribe: () => () => {},
    sendContact: async () => ({ ok: false, code: "limit" }) };
  bindContact({ store, ui: { settings: true }, render: () => {} });
  tap(document, "#ct-open");
  tap(document, '[data-ct-kind="other"]');
  type(document.querySelector("#ct-text"), "One more thing");
  tap(document, '[data-contact="send"]');
  await pause(0);
  return document.querySelector('[role="alert"]').textContent;
}

// The store's side: the database answers push_limit once 10 devices have pop-ups on.
async function pushDevice(t) {
  let people = null;
  const adapter = {
    kind: "shared", async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(fn) { people = fn; }, watchReviews() {}, watchSentTo() {}, watchMovies(fn) { fn([]); },
    async saveMe() {}, async saveReview() {}, async names() { return {}; },
    async savePushDevice() { throw new Error("push_limit"); },
  };
  const store = createStore(async () => adapter);
  await store.start();
  people([{ id: "u_me", data: { joinedAt: 1, entries: {} } }], { confirmed: true });
  assert.equal(await store.savePushDevice({ endpoint: "https://push.example/11" }), "full");
  // The page's side: the switch says why, and this device's sign-up is undone.
  const signup = { endpoint: "https://push.example/11", toJSON: () => ({ endpoint: "https://push.example/11", keys: { p256dh: "k", auth: "a" } }),
    unsubscribe: async () => { signup.gone = true; } };
  const reg = { pushManager: { getSubscription: async () => signup } };
  const { window } = useBrowser(t, { extra: { Notification: { permission: "granted", requestPermission: async () => "granted" }, PushManager: class {} } });
  Object.defineProperty(window.navigator, "serviceWorker", { value: { register: async () => reg, ready: Promise.resolve(reg) } });
  const { turnOnPush } = await import("../../src/ui/settings/push.js?copy=limits");
  const words = await turnOnPush({ pushKey: async () => "BAEC-_w", savePushDevice: store.savePushDevice });
  assert.ok(signup.gone, "the device that couldn't be saved is signed off again");
  return words;
}

function equip(n) {
  const said = [];
  const earned = Object.fromEntries(many(n + 1, (i) => [`b${i}`, 1]));
  const store = { state: { me: { profile: { showcase: many(n, (i) => `b${i}`) }, badges: earned } }, patchMe: async () => true };
  profileActions({ store, ui: {}, render() {}, toast: (w) => said.push(w), did: (_, w) => said.push(w), cancelClose() {} })["badge-equip"]({ id: `b${n}` });
  return said.join(" ");
}

const guests = (n) => checkNight({ at: Date.now() + 86400000, invite: many(n, (i) => `u${i}`), friends: many(LIMITS.nightGuests.max + 5, (i) => `u${i}`) });

// A signed-in page's ctx (ui/derive.js), with these friends.
function pageCtx(ids, ui = {}) {
  const person = (d) => ({ doc: validatePerson({ joinedAt: 1, ...d }), reviews: {}, sentToMe: [] });
  const state = { rev: 1, mode: "shared", meId: "u_me", canReact: true, reactions: [], blocked: [], myReviews: {}, added: new Map(),
    me: validatePerson({ joinedAt: 1, friends: ids, entries: {} }), people: new Map(ids.map((id) => [id, person({ friends: ["u_me"] })])) };
  const profiles = new Map(ids.map((id, i) => [id, { name: `Friend ${i}`, avatarUrl: "" }]));
  return buildCtx({ store: { state, canEditProfile: () => true, canBlock: () => true }, profiles,
    ui: { friend: null, friendLink: "", inviteHidden: false, peopleQ: "", peopleAll: false, feedAll: false, peopleFound: null, blockAsk: null, ...ui } });
}

const friendsTab = (n) => text(friendsView(pageCtx(many(n, (i) => `u_${i}`))), ".fr-cap") ?? "";

function markAll(n) {
  const movies = many(n, (i) => ({ id: `m${i}-2000`, title: `Movie ${i}`, year: 2000, genres: ["Drama"], director: "Ana Lima", cast: [], runtime: 100 }));
  const ctx = Object.assign(Object.create(pageCtx([], { person: { slug: "ana-lima" } })), { movies });
  return text(personView(ctx), ".pp-cap") ?? "";
}

async function bigFile(size) {
  // A name the reader passes over, so a file under the cap isn't opened at all.
  return (await readFiles([{ size, name: "profile.csv", type: "text/csv" }])).error ?? "";
}

// Not interested in one more, with n already: past the cap the oldest goes, and the toast says so.
function hideOne(n) {
  const said = [];
  let saved = null;
  const store = { state: { me: { hidden: Object.fromEntries(many(n, (i) => [`film-${i}`, 1000 + i])) } }, patchMe: (p) => (saved = p) };
  startActions({ store, ui: {}, render() {}, close() {}, did: (ok, w) => said.push(w) && ok }).hide({ id: "one-more-2000" });
  assert.equal(Object.keys(saved.hidden).length, Math.min(n + 1, LIMITS.notInterested.max), "the record never grows past the cap");
  assert.equal("film-0" in saved.hidden, n < LIMITS.notInterested.max, "the oldest is the one that goes");
  return said.join(" ");
}

const HITS = {
  library: (n) => refused(shelf(n)),
  lists: newList,
  listMovies: fullList,
  rewatches: rewatch,
  diaryMovies: diaryMovie,
  replies,
  badges: equip,
  nightGuests: (n) => guests(n + 1), // the cap is how many may come: one more is refused
  friendsRead: friendsTab,
  markAll: (n) => markAll(n + 1), // Mark all works up to the cap: one more and it says why
  letterboxdFile: (n) => bigFile(n + 1),
  listName: (n) => checkName("x".repeat(n + 1), []),
  firstName: (n) => nameProblem("x".repeat(n + 1)),
  handle: (n) => handleProblem("a".repeat(n + 1)),
  password: (n) => passwordProblem(`${"a".repeat(n)}1`),
  // Adding one more friend, person to exclude or movie to exclude, with n already.
  friends: (n) => addFriends({ friends: many(n, (i) => `u${i}`), ignored: [] }, ["u_new"]).error ?? "",
  excludePeople: (n) => excludeMore(many(n, (i) => `Person ${i}`), "people", "One More").error ?? "",
  excludeMovies: (n) => excludeMore(many(n, (i) => `film-${i}`), "movies", "one-more-2000").error ?? "",
  notInterested: hideOne,
};
// Caps reached through a page, once (there's no "one short" to try).
const PAGE_HITS = { sentADay: sentToday, pushDevices: pushDevice };

// The database's own caps (migration 0023): its refusal, sent the way Supabase sends it, goes
// through the real store and comes back as the cap's words: in the note at the top, or (a movie
// night) from the plan sheet. Only the database counts these, so there's no "one short" either.
async function fullTable(table) {
  const no = async () => fail({ code: "P0001", message: "row_limit", details: null, hint: `At most ${LIMITS[ROW_CAPS[table]].max} in ${table}` });
  let people = null;
  const adapter = {
    kind: "shared", async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(fn) { people = fn; }, watchReviews() {}, watchSentTo() {}, watchMovies(fn) { fn([]); },
    async saveMe() {}, async names() { return {}; },
    saveReview: no, sendRec: no, react: no, planNight: no, sayInNight: no, block: no,
  };
  const store = createStore(async () => adapter);
  await store.start();
  people([{ id: "u_me", data: { joinedAt: 1, entries: {}, friends: ["u_sam"] } }, { id: "u_sam", data: { joinedAt: 1, entries: {}, friends: ["u_me"] } }], { confirmed: true });
  const at = Date.now() + 86400000;
  Object.assign(store.state, { canReact: true, nightsOn: true, nights: [{ id: "n1", host: "u_me", movieId: "heat-1995", at, invites: [], comments: [] }] });
  const tries = {
    reviews: () => store.setReview("heat-1995", "Great."),
    recs: () => store.sendRec("u_sam", "heat-1995", "Watch it"),
    reactions: () => store.react("u_sam", "heat-1995", "mark", "popcorn"),
    movie_nights: () => store.planNight({ movieId: "heat-1995", at, invite: ["u_sam"] }),
    movie_night_comments: () => store.sayInNight("n1", "See you there"),
    blocks: () => store.block("u_sam"),
  };
  const answer = await tries[table]();
  assert.equal(store.state.canWrite, true, `${table}: a full table never stops anything else saving`);
  return `${store.state.note} ${typeof answer === "string" ? answer : ""}`;
}
const ROW_HITS = Object.fromEntries(Object.entries(ROW_CAPS).map(([table, name]) => [name, () => fullTable(table)]));

// ---- the text boxes -----------------------------------------------------------------------

function srcFiles(dir, out = []) {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) srcFiles(p, out);
    else if (/\.(js|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
const FILES = [...srcFiles("src"), ...srcFiles("site")].filter((f) => f !== "src/logic/limits.js");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
// A code box is as long as the code (2FA: 6 digits and a space; a TV code: 9): there's nothing
// more to type, so it isn't a cap and needs no words.
const CODE_BOXES = ["CODE_BOX", "TV_CODE_BOX"];

// Every maxlength in the page, with the number it reads and the data-cap beside it.
async function boxes() {
  const out = [];
  for (const f of FILES) {
    const src = read(f);
    for (const m of src.matchAll(/maxlength=("[^"]*"|'[^']*'|\S+)(\s+data-cap="([^"]*)")?/g)) {
      const expr = m[1].match(/^"\$\{([^}]+)\}"$/)?.[1] ?? null;
      out.push({ f, raw: m[0], expr, cap: m[3] ?? null, value: expr ? await valueOf(f, src, expr) : null });
    }
  }
  return out;
}
// What `expr` is in file f: LIMITS.x.max, or a name the file imports.
async function valueOf(f, src, expr) {
  const own = expr.match(/^LIMITS\.(\w+)\.max$/);
  if (own) return LIMITS[own[1]]?.max;
  const from = [...src.matchAll(/import \{([^}]+)\} from "([^"]+)"/g)].find(([, names]) => names.split(",").map((s) => s.trim()).includes(expr));
  if (!from) return undefined;
  const mod = await import(pathToFileURL(join(ROOT, dirname(f), from[2])).href);
  return mod[expr];
}

test("Code 5: every cap has a number and plain words with that number in them", () => {
  for (const [name, { max, says }] of Object.entries(LIMITS)) {
    assert.ok(Number.isInteger(max) && max > 0, `${name}: max is a whole number`);
    assert.match(says, /^[A-Z].*[.!]$/, `${name}: one or more sentences`);
    if (!["letterboxdFile", "friendsRead"].includes(name)) assert.ok(says.includes(commas(max)), `${name}: "${says}" says the number`);
  }
});

test("Code 5: every cap is hit, and its words show at the cap and not one short of it", async () => {
  const typed = new Set((await boxes()).map((b) => b.cap).filter(Boolean));
  for (const name of Object.keys(LIMITS)) {
    assert.ok(name in HITS || name in PAGE_HITS || name in ROW_HITS || typed.has(name), `${name}: no line in HITS reaches it and no text box carries data-cap="${name}"`);
  }
  for (const [name, hit] of Object.entries(HITS)) {
    const { max, says } = LIMITS[name];
    assert.ok((await hit(max)).includes(says), `${name}: at ${max} the person reads "${says}"`);
    assert.ok(!(await hit(max - 1)).includes(says), `${name}: one short of ${max}, nothing is refused`);
  }
});

test("Code 5: sending a sixth note in a day, or turning pop-ups on for an eleventh device, says why", async (t) => {
  for (const [name, hit] of Object.entries(PAGE_HITS)) assert.ok((await hit(t)).includes(LIMITS[name].says), name);
});

test("Code 5: a table the database caps per person says which cap, and every capped table has words", async () => {
  for (const [name, hit] of Object.entries(ROW_HITS)) assert.ok((await hit()).includes(LIMITS[name].says), name);
  // Every row_limit trigger in the migrations (the last one for a table wins), with its number.
  const sql = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => read(`supabase/migrations/${f}`)).join("\n");
  const caps = new Map([...sql.matchAll(/create trigger row_limit after insert on public\.(\w+)\s+for each row execute function private\.row_limit\('\w+', '(\d+)'\)/g)]
    .map(([, table, n]) => [table, Number(n)]));
  assert.ok(caps.size >= 8, `found only ${caps.size} row_limit triggers: is the reader still finding them?`);
  // Two no one reaches from the site: movies (nobody adds one since PR 181) and friendships
  // (LIMITS.friends stops you well before the database would).
  assert.ok(caps.get("friendships") > LIMITS.friends.max, "LIMITS.friends is reached before the database's friendships cap");
  const reached = [...caps].filter(([table]) => !["movies", "friendships"].includes(table));
  assert.deepEqual(reached.map(([table]) => table).sort(), Object.keys(ROW_CAPS).sort(), "ROW_CAPS has a line for every capped table");
  for (const [table, n] of reached) assert.equal(LIMITS[ROW_CAPS[table]].max, n, `${table}: LIMITS.${ROW_CAPS[table]} says the database's own number`);
  assert.throws(() => fail({ code: "P0001", message: "row_limit", hint: "At most 9 in somewhere_new" }), { code: "full", table: "somewhere_new" });
});

test("Code 5: the lists read back keep the newest, and nothing past a cap is kept", async () => {
  const me = validatePerson({
    hidden: Object.fromEntries(many(LIMITS.notInterested.max + 5, (i) => [`film-${i}`, 5000 - i])), // newest first in the record
    ignored: many(KEPT.ignored + 5, (i) => `u_${i}`),
    friends: many(LIMITS.friends.max + 5, (i) => `u_${i}`),
    settings: { exclude: { people: many(LIMITS.excludePeople.max + 5, (i) => `P ${i}`), movies: many(LIMITS.excludeMovies.max + 5, (i) => `film-${i}`) } },
  });
  assert.equal(Object.keys(me.hidden).length, LIMITS.notInterested.max);
  assert.ok("film-0" in me.hidden && !(`film-${LIMITS.notInterested.max}` in me.hidden), "Not interested keeps the newest by time");
  assert.deepEqual([me.ignored[0], me.ignored.length], ["u_5", KEPT.ignored], "ignored keeps the newest (the end of the list)");
  assert.equal(me.friends.length, LIMITS.friends.max);
  assert.deepEqual([me.settings.exclude.people.length, me.settings.exclude.movies.length], [LIMITS.excludePeople.max, LIMITS.excludeMovies.max]);
});

test("Code 5: every text box's cap is a named number from LIMITS, and the box carries its name", async () => {
  const found = await boxes();
  assert.ok(found.length > 20, `found only ${found.length} boxes with a maxlength: is the reader still finding them?`);
  const wrong = [];
  for (const b of found) {
    if (!b.expr) wrong.push(`${b.f}: ${b.raw} is a bare number`);
    else if (CODE_BOXES.includes(b.expr)) continue;
    else if (!b.cap) wrong.push(`${b.f}: maxlength="\${${b.expr}}" has no data-cap="<its name in LIMITS>" right after it`);
    else if (!(b.cap in LIMITS)) wrong.push(`${b.f}: data-cap="${b.cap}" isn't in LIMITS`);
    else if (b.value !== LIMITS[b.cap].max) wrong.push(`${b.f}: ${b.expr} is ${b.value}, but LIMITS.${b.cap} is ${LIMITS[b.cap].max}`);
  }
  assert.deepEqual(wrong, []);
  const loose = FILES.flatMap((f) => [...read(f).matchAll(/data-cap="(\w+)"/g)].filter((m) => !found.some((b) => b.f === f && b.raw.endsWith(m[0]))).map(() => f));
  assert.deepEqual(loose, [], "every data-cap sits right after its box's maxlength");
});

test("Code 5: a full text box says so once, and again after there's room and it fills up", async (t) => {
  const typed = [...new Set((await boxes()).map((b) => b.cap).filter(Boolean))];
  const { document, window } = useBrowser(t, { html: typed.map((c) => `<textarea data-cap="${c}"></textarea>`).join("") });
  const { bindCapNotes } = await import("../../src/ui/cap-notes.js");
  const said = [];
  bindCapNotes({ toast: (w) => said.push(w) });
  const fill = (box, n) => {
    box.value = "x".repeat(n);
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  for (const box of document.querySelectorAll("[data-cap]")) {
    const { max, says } = LIMITS[box.dataset.cap];
    said.length = 0;
    fill(box, max - 1);
    assert.deepEqual(said, [], `${box.dataset.cap}: room left, nothing said`);
    fill(box, max);
    fill(box, max);
    assert.deepEqual(said, [says], `${box.dataset.cap}: full, said once`);
    fill(box, max - 1);
    fill(box, max);
    assert.deepEqual(said, [says, says], `${box.dataset.cap}: room again, then full again`);
  }
  const plain = document.createElement("input");
  document.body.append(plain);
  const before = said.length;
  fill(plain, 5000);
  assert.equal(said.length, before, "a box with no cap says nothing");
});

test("Code 5: the shared server files carry the limits file with them", () => {
  const shared = read("scripts/sync-shared.mjs");
  for (const f of ["src/logic/limits.js", "src/logic/commas.js"]) {
    assert.ok(shared.includes(`"${f}"`), `${f}: validate.js needs it, so the server functions need a copy`);
  }
});
