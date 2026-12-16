// Offline mode (NOD-441): the copy of your movies on this device (src/store/offline.js),
// the store sending offline marks once you're back, and the service worker (site/sw.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { createStore } from "../../src/store/store.js";
import { COPY_KEY, readCopy, keepCopy, forgetCopy, diffEntries, mergePending, diaryAfterPending, pendingFor, clearPending, createOfflineAdapter } from "../../src/store/offline.js";
import { fakeClock, timeoutForFakes } from "../wait.js";


function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

const want = (at) => ({ s: "want", r: null, at });
const seen = (r, at) => ({ s: "watched", r, at });

function fakeState(entries) {
  return {
    meId: "u_me",
    me: { joinedAt: 1, entries },
    myReviews: { "heat-1995": { text: "Great", at: 5 } },
    added: new Map([["my-film-2020", { id: "my-film-2020", title: "My Film" }], ["other-2021", { id: "other-2021", title: "Not mine" }]]),
    posters: new Map([["heat-1995", "/heat.jpg"], ["other-2021", "/other.jpg"]]),
  };
}

test("the copy keeps only your own movies, and forgetting it erases it", () => {
  const box = memoryStorage();
  assert.equal(keepCopy(fakeState({ "heat-1995": want(1), "my-film-2020": want(2) }), box), true);
  const c = readCopy(box);
  assert.equal(c.meId, "u_me");
  assert.deepEqual(c.added.map((m) => m.id), ["my-film-2020"]);
  assert.deepEqual(c.posters, { "heat-1995": "/heat.jpg" });
  assert.equal(c.reviews["heat-1995"].text, "Great");
  forgetCopy(box);
  assert.equal(readCopy(box), null);
});

test("a broken or old copy is ignored, not trusted", () => {
  const box = memoryStorage();
  box.setItem(COPY_KEY, "{not json");
  assert.equal(readCopy(box), null);
  box.setItem(COPY_KEY, JSON.stringify({ v: 999, meId: "u_me", me: {} }));
  assert.equal(readCopy(box), null);
});

test("diffEntries and mergePending: marks made offline win for their movie only", () => {
  const before = { a: want(1), b: seen(4, 2) };
  const after = { b: seen(5, 2), c: want(3) };
  const d = diffEntries(before, after);
  assert.deepEqual(d, { a: null, b: seen(5, 2), c: want(3) });
  const server = { a: want(1), b: seen(4, 2), z: want(9) };
  assert.deepEqual(mergePending(server, d), { b: seen(5, 2), c: want(3), z: want(9) });
});

test("offline adapter: opens from the copy and keeps marks as pending", async (t) => {
  const clock = fakeClock(t);
  const box = memoryStorage();
  keepCopy(fakeState({ "heat-1995": want(1), "my-film-2020": want(2) }), box);
  const a = createOfflineAdapter(readCopy(box), box);
  assert.equal(a.kind, "offline");
  const store = createStore(async () => a);
  await store.start();
  await clock.advance(10);
  assert.equal(store.state.mode, "offline");
  assert.equal(store.state.me.entries["heat-1995"].s, "want");
  assert.equal(store.state.added.get("my-film-2020").title, "My Film");
  store.setStatus("up-2009", "want");
  store.setRating("heat-1995", 4);
  await clock.advance(700);
  const pending = pendingFor("u_me", box);
  assert.equal(pending["up-2009"].s, "want");
  assert.equal(pending["heat-1995"].r, 4);
  // Marking it back the way it was means nothing is waiting for it.
  store.setStatus("up-2009", null);
  await clock.advance(700);
  assert.equal("up-2009" in pendingFor("u_me", box), false);
  // Reviews need the internet: refused (after one try again 0.4 to 1 s later), with a plain note.
  const review = store.setReview("heat-1995", "Changed");
  await clock.advance(1000);
  assert.equal(await review, false);
  assert.match(store.state.note, /offline/i);
});

test("back online: offline marks go on top of the saved record, save, then clear", async (t) => {
  const clock = fakeClock(t);
  const box = memoryStorage();
  keepCopy(fakeState({ "heat-1995": want(1) }), box);
  const off = createOfflineAdapter(readCopy(box), box);
  await off.saveMe("u_me", { entries: { "heat-1995": seen(5, 7), "up-2009": want(8) } });

  let peopleCb = null;
  const saved = [];
  const online = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(cb) { peopleCb = cb; },
    watchReviews() {}, watchSentTo() {}, watchMovies() {},
    async saveMe(id, doc) { saved.push(doc); },
    async names() { return {}; },
    keepCopy: (s) => keepCopy(s, box),
    pendingFor: (id) => pendingFor(id, box),
    clearPending: (id) => clearPending(id, box),
  };
  const store = createStore(async () => online);
  await store.start();
  // The server meanwhile has a movie added from another device.
  peopleCb([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": want(1), "jaws-1975": want(6) } } }], { confirmed: true });
  assert.equal(store.state.me.entries["heat-1995"].r, 5);
  assert.equal(store.state.me.entries["up-2009"].s, "want");
  assert.equal(store.state.me.entries["jaws-1975"].s, "want");
  await clock.advance(1200);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].entries["up-2009"].s, "want");
  assert.deepEqual(pendingFor("u_me", box), {});
  // And the copy now matches what was saved.
  assert.ok(readCopy(box).me.entries["jaws-1975"]);
});

// NOD-472: offline keeps marks only, so the diary catches up when they reach the server.
test("diaryAfterPending: offline stars land on the newest watch, an offline un-watch drops the rewatches", () => {
  const diary = {
    "heat-1995": { r1: 3, again: [{ id: "aaaa1111", d: "2026-11-02", r: 4 }] },
    "jaws-1975": { r1: 5, again: [{ id: "bbbb2222", d: "2026-11-03", r: 5 }] },
    "up-2009": { r1: 2, again: [{ id: "cccc3333", d: "2026-11-04", r: 2 }] },
  };
  const before = { "heat-1995": seen(4, 1), "jaws-1975": seen(5, 1), "up-2009": seen(2, 1) };
  const out = diaryAfterPending(diary, before, { "heat-1995": seen(5, 1), "jaws-1975": null, "alien-1979": want(9) });
  assert.equal(out["heat-1995"].again[0].r, 5, "the new stars belong to the newest watch");
  assert.equal(out["heat-1995"].r1, 3, "the first watch keeps its own");
  assert.equal(out["jaws-1975"], undefined);
  assert.deepEqual(out["up-2009"], diary["up-2009"], "movies with no offline mark are left alone");
  assert.equal(diary["heat-1995"].again[0].r, 4, "what was handed in is never changed");
  // Nothing to do: the very same diary comes back.
  assert.equal(diaryAfterPending(diary, before, { "alien-1979": want(9) }), diary);
  assert.equal(diaryAfterPending(diary, before, { "heat-1995": seen(4, 1) }), diary);
});

test("another person's offline marks are never sent from your account", async () => {
  const box = memoryStorage();
  keepCopy({ ...fakeState({}), meId: "u_other" }, box);
  const off = createOfflineAdapter(readCopy(box), box);
  await off.saveMe("u_other", { entries: { "up-2009": want(8) } });
  assert.deepEqual(pendingFor("u_me", box), {});
});

test("the published service worker is stamped with this build's page", async () => {
  const html = await readFile("dist/site/index.html", "utf8");
  const sw = await readFile("dist/site/sw.js", "utf8");
  assert.ok(!sw.includes("__VERSION__"), "sw.js still has the placeholder");
  const version = createHash("sha256").update(html).digest("hex").slice(0, 12);
  assert.ok(sw.includes(`"${version}"`), "the version should be a fingerprint of index.html");
  const workflow = await readFile(".github/workflows/pages.yml", "utf8");
  assert.match(workflow, /cp dist\/site\/sw\.js public\//, "publishing must copy sw.js, or it never goes live");
});

// Runs site/sw.js with a pretend browser: caches, fetch and the worker's events.
async function worker({ online = true, assets = [], delay = 0, patience = 3000 } = {}) {
  const store = new Map(); // cache name -> Map(key -> response)
  const keyOf = (r) => (typeof r === "string" ? new URL(r, "https://moviemarkey.com/").href : r.url);
  const caches = {
    async open(name) {
      if (!store.has(name)) store.set(name, new Map());
      const c = store.get(name);
      return {
        async put(r, res) { c.set(keyOf(r), res); },
        async match(r) { return c.get(keyOf(r)); },
        async add(r) { c.set(keyOf(r), { ok: true, body: `start ${r}`, clone() { return this; } }); },
        async addAll(list) { for (const r of list) c.set(keyOf(r), { ok: true, body: `start ${r}`, clone() { return this; } }); },
        async keys() { return [...c.keys()].map((url) => ({ url })); },
        async delete(r) { return c.delete(keyOf(r)); },
      };
    },
    async keys() { return [...store.keys()]; },
    async delete(n) { return store.delete(n); },
  };
  const fetched = [];
  const handlers = {};
  const self = {
    location: new URL("https://moviemarkey.com/sw.js"),
    addEventListener: (t, fn) => { handlers[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    registration: { scope: "https://moviemarkey.com/" },
  };
  const fetch = async (req) => {
    fetched.push(req.url);
    if (!online) throw new TypeError("Failed to fetch");
    if (delay) await new Promise((r) => timeoutForFakes(r, delay));
    return { ok: true, type: "basic", body: `net ${req.url}`, clone() { return this; } };
  };
  const src = (await readFile("site/sw.js", "utf8")).replace("__VERSION__", "v2").replace("__ASSETS__", JSON.stringify(assets)).replace("PATIENCE = 3000", `PATIENCE = ${patience}`);
  vm.runInNewContext(src, { self, caches, fetch, URL, Promise, setTimeout: timeoutForFakes });
  const send = async (url, mode = "no-cors") => {
    let answer = null;
    // Browsers refuse waitUntil() once the event has finished dispatching (after an await).
    let dispatching = true;
    handlers.fetch({ request: { url, method: "GET", mode }, respondWith: (p) => { answer = p; },
      waitUntil: () => { if (!dispatching) throw new Error("waitUntil called too late"); } });
    dispatching = false;
    return answer ? await answer : "untouched";
  };
  return { store, handlers, send, fetched, setOnline: (v) => { online = v; } };
}

test("service worker: the page comes from the internet first, the saved copy only offline", async () => {
  const w = await worker();
  const a = await w.send("https://moviemarkey.com/?friend=x#library", "navigate");
  assert.match(a.body, /^net /);
  w.setOnline(false);
  const b = await w.send("https://moviemarkey.com/#search", "navigate");
  assert.equal(b.body, a.body, "offline, any page address opens the saved page");
});

test("service worker: Supabase and the Roku files are left alone", async () => {
  const w = await worker();
  assert.equal(await w.send("https://abc.supabase.co/rest/v1/people"), "untouched");
  assert.equal(await w.send("https://moviemarkey.com/catalog.json"), "untouched");
});

test("service worker: posters are kept, at most 200", async (t) => {
  const clock = fakeClock(t);
  const w = await worker();
  for (let i = 0; i < 205; i++) await w.send(`https://image.tmdb.org/t/p/w342/p${i}.jpg`);
  await clock.advance(10);
  assert.ok(w.store.get("mm-posters").size <= 200);
  const before = w.fetched.length;
  await w.send("https://image.tmdb.org/t/p/w342/p204.jpg");
  assert.equal(w.fetched.length, before, "a poster already kept isn't downloaded again");
});

test("service worker: a new version throws the old page copy away, keeps posters", async () => {
  const w = await worker();
  w.store.set("mm-page-old", new Map());
  w.store.set("mm-posters", new Map());
  let done;
  w.handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  assert.equal(w.store.has("mm-page-old"), false);
  assert.equal(w.store.has("mm-posters"), true);
});

// Speed (iPhone 8 Plus work): the code and movie files are named by fingerprints, so they're
// used straight from the phone, and an old version's files are thrown away.
test("service worker: the code and movie files come from the phone once kept", async (t) => {
  const clock = fakeClock(t);
  const w = await worker({ assets: ["assets/app.aaa.js", "assets/movies.bbb.json"] });
  let done;
  w.handlers.install({ waitUntil: (p) => { done = p; } });
  await done;
  assert.ok(w.store.get("mm-assets").has("https://moviemarkey.com/assets/app.aaa.js"), "the code is kept when the worker installs");
  assert.equal(w.store.get("mm-assets").has("https://moviemarkey.com/assets/movies.bbb.json"), false, "the movies wait until someone signs in and uses them");
  await w.send("https://moviemarkey.com/assets/movies.bbb.json", "cors");
  await clock.advance(5);
  const before = w.fetched.length;
  const res = await w.send("https://moviemarkey.com/assets/movies.bbb.json", "cors");
  assert.match(res.body, /^net /);
  assert.equal(w.fetched.length, before, "a kept movie file isn't downloaded again");
  w.store.get("mm-assets").set("https://moviemarkey.com/assets/app.old.js", { ok: true });
  w.handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  assert.equal(w.store.get("mm-assets").has("https://moviemarkey.com/assets/app.old.js"), false, "an old version's code is thrown away");
  assert.ok(w.store.get("mm-assets").has("https://moviemarkey.com/assets/app.aaa.js"));
});

test("service worker: a slow network shows the saved page instead of a white screen", async (t) => {
  const clock = fakeClock(t);
  const w = await worker({ delay: 200, patience: 20 });
  w.store.set("mm-page-v2", new Map([["https://moviemarkey.com/", { ok: true, body: "saved page", clone() { return this; } }]]));
  const answer = w.send("https://moviemarkey.com/#home", "navigate");
  await clock.advance(20);
  const a = await answer;
  assert.equal(a.body, "saved page", "waited 20 ms, then used the saved page");
  await clock.advance(200);
  assert.match(w.store.get("mm-page-v2").get("https://moviemarkey.com/").body, /^net /, "the slow answer still updates the copy for next time");
});

test("service worker: with no saved page it waits for the network, however slow", async () => {
  const w = await worker({ delay: 60, patience: 20 });
  const a = await w.send("https://moviemarkey.com/#home", "navigate");
  assert.match(a.body, /^net /);
});
