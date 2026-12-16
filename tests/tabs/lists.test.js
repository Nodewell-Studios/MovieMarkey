// Custom lists (NOD-393): the thinking (logic/lists.js), saving through the Supabase
// adapter with a pretend database, what the page draws, and the privacy texts.
// The database rules themselves (friends see, strangers don't) are in tests/database/migrations-sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateList, checkName, cleanName, listsOf, listsWith, listSummary, listFromHash, NAME_MAX } from "../../src/logic/lists.js";
import { createSupabaseAdapter } from "../../src/store/adapters/supabase.js";
import { createStore } from "../../src/store/store.js";
import { listBlock, listButton, listsShelf } from "../../src/ui/lists.js";
import { listView } from "../../src/ui/views/list.js";
import { privacyView } from "../../src/ui/settings/privacy.js";
import { pause, until } from "../wait.js";
import { useBrowser, type, press } from "../helpers/browser.js";

const ME = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const ATTACK = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;

const list = (over = {}) => ({ id: "l1", owner: ME, name: "Best heists", at: 10, movies: [], ...over });

// ---- the thinking ---------------------------------------------------------------
test("lists: names are tidied, checked and can't be used twice by the same person", () => {
  assert.equal(cleanName("  Best    heists \n"), "Best heists");
  assert.equal(cleanName("x".repeat(80)).length, NAME_MAX);
  const mine = [list(), list({ id: "l2", name: "Comfort movies" })];
  assert.equal(checkName("Halloween night", mine), "");
  assert.match(checkName("   ", mine), /Give your list a name/);
  assert.match(checkName("x".repeat(NAME_MAX + 1), mine), /60 characters/);
  assert.match(checkName("best HEISTS", mine), /already have a list called “best HEISTS”/);
  assert.equal(checkName("Best Heists", mine, "l1"), "", "renaming a list to itself (new capitals) is fine");
});

test("lists: the checker drops junk and refuses a list with no owner or name", () => {
  const l = validateList({
    owner: SAM, name: `  ${"y".repeat(90)}  `, at: 5,
    movies: [{ id: "up-2009", at: 30 }, { id: "heat-1995", at: 20 }, { id: "heat-1995", at: 40 }, { id: "../evil", at: 1 }, { id: "__proto__", at: 1 }, null, { id: "nope-2022", at: "soon" }],
  }, "l9");
  assert.equal(l.name.length, NAME_MAX);
  assert.deepEqual(l.movies.map((m) => m.id), ["nope-2022", "heat-1995", "up-2009"], "oldest first, each once, bad ids dropped");
  assert.equal(validateList({ owner: SAM, name: "   " }, "l9"), null);
  assert.equal(validateList({ owner: "../x", name: "A" }, "l9"), null);
  assert.equal(validateList({ owner: SAM, name: "A" }, "__proto__"), null);
});

test("lists: whose lists, which hold a movie, what a card shows, and the address", () => {
  const all = [
    list({ id: "old", at: 1, movies: [{ id: "heat-1995", at: 2 }] }),
    list({ id: "new", name: "Zzz", at: 50, movies: [] }),
    list({ id: "busy", name: "Busy", at: 3, movies: [{ id: "up-2009", at: 90 }] }),
    list({ id: "sams", owner: SAM, at: 99, movies: [{ id: "heat-1995", at: 99 }] }),
  ];
  assert.deepEqual(listsOf(all, ME).map((l) => l.id), ["busy", "new", "old"], "the one changed most recently first");
  assert.deepEqual([...listsWith(all, ME, "heat-1995")], ["old"], "Sam's list doesn't count as mine");
  const byId = new Map([["heat-1995", { id: "heat-1995", title: "Heat", runtime: 170 }], ["up-2009", { id: "up-2009", title: "Up", runtime: 96 }]]);
  const s = listSummary(list({ movies: [{ id: "heat-1995", at: 1 }, { id: "gone-1900", at: 2 }, { id: "up-2009", at: 3 }] }), byId, { "up-2009": { s: "watched" } });
  assert.deepEqual({ count: s.count, seen: s.seen, minutes: s.minutes, covers: s.covers.map((m) => m.id) }, { count: 2, seen: 1, minutes: 266, covers: ["up-2009", "heat-1995"] });
  assert.equal(listFromHash("#list/abc-123"), "abc-123");
  assert.equal(listFromHash("#list/../evil"), null);
  assert.equal(listFromHash("#taste"), null);
});

// ---- saving, with a pretend Supabase ----------------------------------------------
// Tables in memory, with real inserts and deletes so a saved list can be read back.
// Like the real tables, a new row gets its time from the database. (It has no rules of
// its own; those are tested in migrations-sql.test.js.)
function fakeSupabase(tables, userId = ME) {
  const writes = [];
  const from = (table) => {
    const q = { filters: [], op: "select", payload: null };
    const match = (r) => q.filters.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v));
    const run = () => {
      const rows = (tables[table] ||= []);
      if (q.op === "select") return { data: rows.filter(match), error: null };
      writes.push({ table, op: q.op, payload: q.payload, filters: q.filters });
      const now = new Date().toISOString();
      if (q.op === "insert") rows.push(...[].concat(q.payload).map((r) => ({ ...(table === "lists" ? { created_at: now } : table === "list_movies" ? { added_at: now } : {}), ...r })));
      if (q.op === "update") for (const r of rows.filter(match)) Object.assign(r, q.payload);
      if (q.op === "delete") {
        tables[table] = rows.filter((r) => !match(r));
        if (table === "lists") { const left = new Set(tables.lists.map((l) => l.id)); tables.list_movies = (tables.list_movies || []).filter((m) => left.has(m.list_id)); }
      }
      return { data: null, error: null };
    };
    const api = {
      select: () => api, order: () => api, range: () => api,
      eq: (k, v) => { q.filters.push([k, v]); return api; },
      in: (k, v) => { q.filters.push([k, v]); return api; },
      insert: (p) => { q.op = "insert"; q.payload = p; return api; },
      update: (p) => { q.op = "update"; q.payload = p; return api; },
      upsert: (p) => { q.op = "insert"; q.payload = p; return api; },
      delete: () => { q.op = "delete"; return api; },
      maybeSingle: async () => ({ data: (tables[table] || []).filter(match)[0] ?? null, error: null }),
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    return api;
  };
  return {
    tables, writes, from,
    auth: { getUser: async () => ({ data: { user: { id: userId, email: "me@example.com", identities: [] } }, error: null }) },
    functions: { invoke: async () => ({ data: { count: 0 }, error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
}

const at = (ms) => new Date(ms).toISOString();
async function started(extra = {}) {
  const sb = fakeSupabase({
    people: [{ id: ME, doc: { joinedAt: 1 } }, { id: SAM, doc: { joinedAt: 1 } }],
    profiles: [{ id: ME, display_name: "Titus" }],
    friendships: [{ requester: ME, addressee: SAM, status: "accepted" }],
    ...extra,
  });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await until(() => store.state.listsReady);
  return { sb, store };
}

test("lists: making one saves the list, then its first movie, and it reads back", async () => {
  const { sb, store } = await started();
  assert.equal(store.state.listsOn, true);
  const { id, error } = await store.createList("  Best   heists ", "heat-1995");
  assert.equal(error, "");
  const saved = sb.writes.filter((w) => w.table.startsWith("list"));
  assert.deepEqual(saved.map((w) => [w.table, w.op]), [["lists", "insert"], ["list_movies", "insert"]]);
  assert.deepEqual(saved[0].payload, { id, owner_id: ME, name: "Best heists" });
  await until(() => store.state.lists.find((x) => x.id === id)?.movies.length, { what: "the new list read back" });
  const l = store.state.lists.find((x) => x.id === id);
  assert.deepEqual(l.movies.map((m) => m.id), ["heat-1995"]);
  assert.match((await store.createList("BEST HEISTS")).error, /already have a list/);
  assert.match((await store.createList("   ")).error, /Give your list a name/);
  assert.equal(sb.writes.filter((w) => w.table === "lists").length, 1, "nothing sent for the bad names");
});

test("lists: adding, taking off, renaming and deleting my own; a friend's is look-only", async () => {
  const { sb, store } = await started({
    lists: [{ id: "mine", owner_id: ME, name: "Comfort", created_at: at(1000) }, { id: "sams", owner_id: SAM, name: "Sam's picks", created_at: at(2000) }],
    list_movies: [{ list_id: "sams", movie_id: "up-2009", added_at: at(3000) }],
  });
  assert.equal(store.state.lists.length, 2);
  assert.equal(await store.setInList("mine", "heat-1995", true), true);
  assert.equal(await store.setInList("mine", "heat-1995", true), true, "already on it: nothing more to do");
  assert.equal(sb.tables.list_movies.filter((m) => m.list_id === "mine").length, 1);
  assert.equal(await store.setInList("mine", "../evil", true), false);
  assert.equal(await store.setInList("mine", "heat-1995", false), true);
  assert.equal(sb.tables.list_movies.some((m) => m.list_id === "mine"), false);

  assert.equal(await store.renameList("mine", "Comfort movies"), "");
  assert.equal(sb.tables.lists.find((l) => l.id === "mine").name, "Comfort movies");

  // Sam's list: the page doesn't even ask.
  const before = sb.writes.length;
  assert.equal(await store.setInList("sams", "heat-1995", true), false);
  assert.notEqual(await store.renameList("sams", "Hacked"), "");
  assert.equal(await store.deleteList("sams"), false);
  assert.equal(sb.writes.length, before, "nothing was sent for Sam's list");

  assert.equal(await store.deleteList("mine"), true);
  assert.deepEqual(sb.tables.lists.map((l) => l.id), ["sams"]);
});

test("lists: a save that fails is put back on screen", async () => {
  const { sb, store } = await started({ lists: [{ id: "mine", owner_id: ME, name: "Comfort", created_at: at(1000) }] });
  const real = sb.from;
  sb.from = (table) => (table === "list_movies" ? { insert: () => Promise.resolve({ error: { code: "XX000", message: "down" } }) } : real(table));
  assert.equal(await store.setInList("mine", "heat-1995", true), false);
  assert.equal(store.state.lists[0].movies.length, 0, "the movie isn't shown as added");
  assert.match(store.state.note, /didn't save/);
});

test("lists: Copy my data has my lists only", async () => {
  const { store } = await started({
    lists: [{ id: "mine", owner_id: ME, name: "Comfort", created_at: at(1000) }, { id: "sams", owner_id: SAM, name: "Sam's secret list", created_at: at(2000) }],
    list_movies: [{ list_id: "mine", movie_id: "up-2009", added_at: at(4000) }, { list_id: "mine", movie_id: "heat-1995", added_at: at(3000) }, { list_id: "sams", movie_id: "nope-2022",
      added_at: at(5000) }],
  });
  const out = (await store.exportMine()).lists;
  assert.deepEqual(out, [{ id: "mine", name: "Comfort", madeAt: at(1000), movies: [{ movieId: "heat-1995", addedAt: at(3000) }, { movieId: "up-2009", addedAt: at(4000) }] }]);
  assert.equal(JSON.stringify(out).includes("Sam's secret list"), false);
});

// ---- what the page draws --------------------------------------------------------
const HEAT = { id: "heat-1995", title: "Heat", year: 1995, runtime: 170, genres: ["Crime"], director: "Michael Mann" };
const UP = { id: "up-2009", title: "Up", year: 2009, runtime: 96, genres: ["Animation"], director: "Pete Docter" };
function ctxWith({ lists = [], ui = {}, names = {}, listsOn = true, mode = "shared", listsReady = true, entries = {} } = {}) {
  const nameOf = (id) => names[id] || "Someone";
  return {
    state: { listsOn, listsReady, mode, meId: ME, lists, me: { entries } },
    ui: { listNew: null, listEdit: null, listDelete: null, listQ: "", listSort: "added", list: null, ...ui },
    friends: [{ id: SAM }],
    byId: new Map([[HEAT.id, HEAT], [UP.id, UP]]),
    movies: [HEAT, UP],
    nameOf,
    profileOf: (id) => ({ name: nameOf(id), avatarUrl: "" }),
  };
}

test("lists on a movie: one button (Add to list or Create a list), its picker, and nothing where lists don't exist", () => {
  const two = [list({ movies: [{ id: HEAT.id, at: 1 }] }), list({ id: "l2", name: "Comfort", at: 5 })];
  const btn = listButton(ctxWith({ lists: two }), HEAT.id);
  assert.match(btn, /data-list-act="pick" data-movie="heat-1995"/);
  assert.match(btn, /On 1 list/, "says it's already on one");
  assert.match(listButton(ctxWith({ lists: [list({ id: "l2", name: "Comfort" })] }), HEAT.id), /Add to list/);
  assert.equal(listBlock(ctxWith({ lists: two }), HEAT.id), "", "the picker stays shut until the button is tapped");
  const block = listBlock(ctxWith({ lists: two, ui: { listPick: HEAT.id } }), HEAT.id);
  assert.match(block, /data-list-act="toggle" data-list="l1"[^>]*aria-pressed="true"/);
  assert.match(block, /data-list-act="toggle" data-list="l2"[^>]*aria-pressed="false"/);
  assert.match(block, /data-list-act="new-open"\s+data-from="heat-1995"/);
  const first = listButton(ctxWith(), HEAT.id);
  assert.match(first, /Create a list/);
  assert.match(first, /data-list-act="new-open"\s+data-from="heat-1995"/);
  const typing = listBlock(ctxWith({ ui: { listNew: { from: HEAT.id, name: "Heists", error: "You already have a list called “Heists”.", saving: false } } }), HEAT.id);
  assert.match(typing, /aria-invalid="true"/);
  assert.match(typing, /role="alert"/);
  assert.match(typing, /Make it and add this/, "a new list starts with this movie");
  assert.equal(listButton(ctxWith({ listsOn: false }), HEAT.id), "", "where lists can't be read");
  assert.equal(listButton(ctxWith({ mode: "offline" }), HEAT.id), "", "offline: lists need the internet");
});

test("list cards: mine on Taste (with an empty state), a friend's only when they have some, attack text stays text", () => {
  const empty = listsShelf(ctxWith(), ME, { isMe: true });
  assert.match(empty, /Your lists/);
  assert.match(empty, /Add movies from any movie's page/);
  assert.match(empty, /data-list-act="new-open"\s+data-from="shelf"/);
  assert.equal(listsShelf(ctxWith(), SAM, { name: "Sam" }), "", "a friend with no lists: no empty heading");

  const sams = listsShelf(ctxWith({ lists: [list({ id: "s1", owner: SAM, name: ATTACK, movies: [{ id: HEAT.id, at: 1 }, { id: UP.id, at: 2 }] })], entries: { [UP.id]: { s: "watched" } } }), SAM,
    { name: ATTACK });
  assert.match(sams, /href="#list\/s1"/);
  assert.match(sams, /2 movies · you've seen 1/);
  assert.equal(sams.includes("<img src=x"), false);
  assert.equal(sams.includes("<script>"), false);
});

test("the list page: mine can be renamed, deleted and filled; a friend's is look-only", () => {
  const mine = list({ id: "l1", movies: [{ id: HEAT.id, at: 1 }] });
  const page = listView(ctxWith({ lists: [mine], ui: { list: "l1", listQ: "up" } }));
  assert.match(page, /Your list/);
  assert.match(page, /data-list-act="rename"/);
  assert.match(page, /data-list-act="delete"/);
  assert.match(page, /data-list-act="remove" data-list="l1" data-movie="heat-1995" aria-label="Take Heat off this list"/);
  assert.match(page, /data-list-act="add" data-list="l1" data-movie="up-2009"/, "the find box offers Up");
  assert.match(page, /2h 50m back to back|170/);

  const asking = listView(ctxWith({ lists: [mine], ui: { list: "l1", listDelete: "l1" } }));
  assert.match(asking, /Yes, delete it/);

  const sams = list({ id: "s1", owner: SAM, name: "Sam's picks", movies: [{ id: HEAT.id, at: 1 }, { id: UP.id, at: 2 }] });
  const theirs = listView(ctxWith({ lists: [sams], ui: { list: "s1" }, names: { [SAM]: "Sam" }, entries: { [HEAT.id]: { s: "watched" } } }));
  assert.match(theirs, /Sam's list/);
  assert.match(theirs, /you've seen 1 of 2/);
  assert.match(theirs, /Seen/);
  for (const act of ["rename", "delete", "remove", "add"]) assert.equal(theirs.includes(`data-list-act="${act}"`), false, `no ${act} on a friend's list`);
  assert.equal(theirs.includes("lst-find"), false, "no find box");
});

test("the list page: loading, gone and empty each say so", () => {
  assert.match(listView(ctxWith({ listsReady: false, ui: { list: "l1" } })), /Loading the list/);
  assert.match(listView(ctxWith({ ui: { list: "nope" } })), /isn't here/);
  assert.match(listView(ctxWith({ mode: "offline", ui: { list: "l1" } })), /need the internet/);
  assert.match(listView(ctxWith({ lists: [list()], ui: { list: "l1" } })), /Nothing on this list yet/);
  assert.match(listView(ctxWith({ lists: [list({ owner: SAM })], ui: { list: "l1" }, names: { [SAM]: "Sam" } })), /Sam hasn't added any movies yet/);
});

test("lists: What we store and the Privacy Policy both list them", async () => {
  const panel = privacyView({});
  for (const words of ["Your lists: each list's name", "Your lists show to your friends"]) assert.ok(panel.includes(words), words);
  const policy = await readFile(new URL("../../site/privacy.html", import.meta.url), "utf8");
  for (const words of ["<td>Your lists</td>", "which movies are on it", "your lists, and recent activity", "reviews, lists, friends"]) assert.ok(policy.includes(words), words);
});

// ---- the taps and typing on the page (bindLists) ----------------------------------------
async function listPage(t, { url = "https://moviemarkey.com/#home", saves = true, server = {} } = {}) {
  const { window, document } = useBrowser(t, { url });
  const { bindLists } = await import("../../src/ui/lists.js");
  const calls = [], toasts = [];
  let draws = 0;
  const store = {
    state: { meId: ME, lists: [list({ movies: [{ id: "heat-1995" }] }), list({ id: "l2", name: "Full one", movies: Array.from({ length: 500 }, (_, i) => ({ id: `m${i}` })) })] },
    setInList: async (...a) => { calls.push(["set", ...a]); return saves; },
    deleteList: async (id) => { calls.push(["delete", id]); return saves; },
    createList: async (name, movie) => { calls.push(["create", name, movie]); return server.create || { id: "l9" }; },
    renameList: async (id, name) => { calls.push(["rename", id, name]); return server.rename || ""; },
  };
  const ui = {};
  bindLists({ store, ui, render: () => draws++, toast: (m) => toasts.push(m) });
  // A button the way the page draws them: data-list-act plus its details.
  const act = async (what, extra = {}) => {
    const b = document.createElement("button");
    b.dataset.listAct = what;
    Object.assign(b.dataset, extra);
    document.body.append(b);
    b.click();
    b.remove();
    await pause(0);
  };
  const box = (field, value = "") => { document.body.insertAdjacentHTML("beforeend",
    `<input data-list-field="${field}" id="lst-${field === "new" ? "new-name" : field}">`); const el = document.body.lastElementChild; if (value) type(el, value); return el; };
  const submit = async (attr) => {
    document.body.insertAdjacentHTML("beforeend", `<form ${attr}></form>`);
    const form = document.body.lastElementChild;
    const ev = new window.Event("submit", { bubbles: true, cancelable: true });
    form.dispatchEvent(ev);
    await pause(0);
    form.remove();
    return ev.defaultPrevented;
  };
  return { window, document, store, ui, calls, toasts, act, box, submit, draws: () => draws };
}

test("list taps: the Add to list picker opens and closes, and New list opens its box with the cursor in it", async (t) => {
  const { ui, act, box, document, draws } = await listPage(t);
  await act("pick", { movie: "heat-1995" });
  assert.equal(ui.listPick, "heat-1995");
  await act("pick", { movie: "heat-1995" });
  assert.equal(ui.listPick, null, "a second tap closes it");
  await act("new-open", { from: "heat-1995" });
  assert.deepEqual(ui.listNew, { from: "heat-1995", name: "", error: "", saving: false });
  const name = box("new");
  await until(() => document.activeElement === name, { what: "the cursor in the name box" });
  await act("new-close");
  assert.equal(ui.listNew, null);
  assert.equal(draws(), 4);
});

test("list taps: ticking a list adds or takes off the movie, and a full list or failed save says so", async (t) => {
  const { act, calls, toasts } = await listPage(t);
  await act("toggle", { list: "l1", movie: "up-2009" });
  assert.deepEqual(calls[0], ["set", "l1", "up-2009", true]);
  await act("toggle", { list: "l1", movie: "heat-1995" });
  assert.deepEqual(calls[1], ["set", "l1", "heat-1995", false]);
  assert.deepEqual(toasts, ["Added to Best heists", "Taken off Best heists"]);
  await act("toggle", { list: "gone", movie: "up-2009" });
  assert.equal(calls.length, 2, "a list that's gone: nothing");

  const failing = await listPage(t, { saves: false });
  await failing.act("toggle", { list: "l2", movie: "up-2009" });
  await failing.act("toggle", { list: "l1", movie: "up-2009" });
  assert.deepEqual(failing.toasts, ["This list is full: it holds 500 movies.", "That didn't save. Try again."]);
});

test("list page taps: rename, delete (asking first), add, take off, sort, clear the find box, and Back", async (t) => {
  const { ui, act, calls, toasts, window, box, document } = await listPage(t, { url: "https://moviemarkey.com/#list/l1" });
  assert.equal(ui.list, "l1", "the list comes from the address");
  await act("rename", { list: "l1" });
  assert.deepEqual(ui.listEdit, { id: "l1", name: "Best heists", error: "", saving: false });
  await act("rename", { list: "nope" });
  await act("rename-close");
  assert.equal(ui.listEdit, null);
  await act("delete", { list: "l1" });
  assert.equal(ui.listDelete, "l1");
  await act("delete-no");
  assert.equal(ui.listDelete, null);
  await act("delete-yes", { list: "l1" });
  assert.deepEqual(calls.at(-1), ["delete", "l1"]);
  assert.equal(toasts.at(-1), "Deleted Best heists");
  assert.equal(window.location.hash, "#taste");
  await act("add", { list: "l1", movie: "up-2009" });
  await act("remove", { list: "l1", movie: "up-2009" });
  assert.deepEqual(toasts.slice(-2), ["Added", "Taken off the list"]);
  await act("sort", { v: "title" });
  assert.equal(ui.listSort, "title");
  ui.listQ = "he";
  const find = box("find");
  await act("find-clear");
  assert.equal(ui.listQ, "");
  await until(() => document.activeElement === find, { what: "the cursor back in the find box" });
  ui.routed = 1;
  window.location.hash = "#home";
  await act("back");
  assert.equal(window.location.hash, "#taste", "opened from a link: Back goes to your lists");
});

test("list page: Back steps back when you came from inside the site, and failed saves say so", async (t) => {
  const { ui, act, toasts, window } = await listPage(t, { saves: false });
  let back = 0;
  window.history.back = () => { back++; };
  ui.routed = 3;
  await act("back");
  assert.equal(back, 1);
  await act("delete-yes", { list: "l1" });
  await act("add", { list: "l1", movie: "up-2009" });
  await act("remove", { list: "l1", movie: "up-2009" });
  assert.deepEqual(toasts, ["That didn't delete. Try again.", "That didn't save. Try again.", "That didn't save. Try again."]);
});

test("list typing: the boxes keep what you type through redraws, and a fixed name clears its error", async (t) => {
  const { ui, box, draws } = await listPage(t);
  ui.listNew = { from: "shelf", name: "", error: "Give your list a name.", saving: false };
  box("new", "Heists");
  assert.equal(ui.listNew.name, "Heists");
  assert.equal(ui.listNew.error, "");
  assert.equal(draws(), 1, "one redraw to take the error away");
  box("new", "Heists!");
  assert.equal(draws(), 1, "no error: no redraw, the cursor stays put");
  ui.listEdit = { id: "l1", name: "", error: "Too long", saving: false };
  box("rename", "Best heists ever");
  assert.equal(ui.listEdit.name, "Best heists ever");
  assert.equal(ui.listEdit.error, "");
  box("find", "alien");
  assert.equal(ui.listQ, "alien");
});

test("list keys: Escape clears the find box first, and closes the New list or rename box", async (t) => {
  const { ui, box } = await listPage(t);
  const find = box("find", "alien");
  press(find, "Escape");
  assert.equal(ui.listQ, "");
  press(find, "Escape"); // already empty: left for the page
  ui.listNew = { from: "shelf", name: "x" };
  ui.listEdit = { id: "l1" };
  press(box("new"), "Escape");
  assert.equal(ui.listNew, null);
  assert.equal(ui.listEdit, null);
  press(box("new"), "Enter");
});

test("list forms: a new list is checked, made, and you land on it; from a movie, the movie goes in", async (t) => {
  const { ui, submit, calls, toasts, window, store } = await listPage(t);
  ui.listNew = { from: "shelf", name: "best heists", error: "", saving: false };
  assert.equal(await submit("data-list-new-form"), true);
  assert.match(ui.listNew.error, /You already have a list called “best heists”/);
  ui.listNew.name = "Space";
  await submit("data-list-new-form");
  assert.deepEqual(calls.at(-1), ["create", "Space", ""]);
  assert.equal(window.location.hash, "#list/l9", "a new empty list opens, to fill it up");
  ui.listNew = { from: "heat-1995", name: "Crime", error: "", saving: false };
  await submit("data-list-new-form");
  assert.deepEqual(calls.at(-1), ["create", "Crime", "heat-1995"]);
  assert.equal(toasts.at(-1), "Made your list and added this movie", "its name hasn't arrived yet: 'your list'");
  store.state.lists.push(list({ id: "l9", name: "Crime" }));
  ui.listNew = { from: "heat-1995", name: "Crime two", error: "", saving: false };
  await submit("data-list-new-form");
  assert.equal(toasts.at(-1), "Made Crime and added this movie");
  assert.equal(ui.listNew, null);
  assert.equal(await submit("data-list-find"), true, "the find box never reloads the page");
});

test("list forms: the server's no is shown in the box, and a rename saves", async (t) => {
  const { ui, submit, toasts } = await listPage(t, { server: { create: { error: "That's 30 lists, the most." }, rename: "That name is taken." } });
  ui.listNew = { from: "shelf", name: "Thirty-first", error: "", saving: false };
  await submit("data-list-new-form");
  assert.equal(ui.listNew.error, "That's 30 lists, the most.");
  assert.equal(ui.listNew.saving, false);
  ui.listEdit = { id: "l1", name: "Heists", error: "", saving: false };
  await submit('data-list-rename-form="1"');
  assert.equal(ui.listEdit.error, "That name is taken.");
  const ok = await listPage(t);
  ok.ui.listEdit = { id: "l1", name: "Heists", error: "", saving: false };
  await ok.submit('data-list-rename-form="1"');
  assert.equal(ok.ui.listEdit, null);
  assert.deepEqual(ok.toasts, ["List renamed"]);
  assert.deepEqual(toasts, []);
});

test("list links: a list link inside an open movie closes the movie, and a new address resets the list page", async (t) => {
  const { ui, document, window } = await listPage(t);
  ui.sheet = "heat-1995";
  document.body.insertAdjacentHTML("beforeend", '<div class="sheet"><a href="#list/l1">Best heists</a></div>');
  document.querySelector(".sheet a").click();
  assert.equal(ui.sheet, null);
  Object.assign(ui, { listEdit: { id: "l1" }, listQ: "x", listSort: "title" });
  window.location.hash = "#list/l2";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  assert.equal(ui.list, "l2");
  assert.deepEqual([ui.listEdit, ui.listQ, ui.listSort], [null, "", "added"]);
});
