// The website's built page (dist/site/index.html), ready for tests that run it in jsdom.
//
//   websitePage()  the page as published, with its code put back inside it. The real page
//                  loads its code from assets/app.<fingerprint>.js (build.mjs), which jsdom
//                  wouldn't fetch on its own. Nobody is signed in: it shows the sign-in screen.
//   testPage()     the same page with a pretend database and the movies handed in, so a test
//                  can use the whole app without Supabase (store/connect.js, window.mmTestDb).
//
// testPage() and its pretend database:
//   - set window.fakeDb (in jsdom's beforeParse) to { use: async (name) => ... } giving
//     "db" (collection/doc, like the old Claude database), "user" (id, can, profiles):
//     the page sees you, your friends, their reviews and the movies people added.
//   - or leave it out: you're the only person, and what you save is kept in this pretend
//     browser's localStorage under "moviemarkey:v1" (tests read it back from there).
//
//   homeReady(doc) waits until the app has started and the first tab is on the page (a poster
//                  you can tap). A test machine can be several times slower than yours, so a
//                  fixed "wait 0.2 s" after opening the page is sometimes over too early.
//
// If you do this: click something right after a fixed short wait instead of homeReady()
// Then this happens: on a slow machine the poster isn't there yet and the test fails now and then.
//
// If you do this: open dist/site/index.html in a test with runScripts and no testPage()
// Then this happens: the page shows the sign-in screen (and never loads its code).
import { readFile, readdir } from "node:fs/promises";
import { pause, until, gone } from "./wait.js";

const root = new URL("../", import.meta.url);

// from: the folder whose dist/site to use (another copy of the repo: the visible-change check
// compares two builds, scripts/visible-check.mjs). This repo when left out.
export async function websitePage(from = root) {
  const html = await readFile(new URL("dist/site/index.html", from), "utf8");
  const src = html.match(/<script src="(assets\/app\.[0-9a-f]+\.js)" defer><\/script>/)?.[1];
  if (!src) throw new Error("dist/site/index.html has no assets/app.*.js script: run npm run build");
  const js = (await readFile(new URL(`dist/site/${src}`, from), "utf8")).replace(/<\/script/gi, "<\\/script");
  // The last line names the file the code came from. jsdom runs it from inside the page, and
  // without the name the coverage count (scripts/src-coverage.mjs) can't tell it's our code.
  //
  // If you do this: put anything before ${js} inside the <script> tag (even a line break)
  // Then this happens: every position in the code shifts, and coverage lands on wrong lines.
  return html.replace(`<script src="${src}" defer></script>`, () => `<script>${js}\n//# sourceURL=${new URL(`dist/site/${src}`, from).href}</script>`);
}

// from: as websitePage. movies: the folder whose movie files to hand in (the same one for both
// builds the visible-change check compares, so only the code differs).
// split: hand in the website's two movie files as they are (Home may show from the first part,
// NOD-527). Left out, every movie comes in the first and the rest is empty, so a test's first
// screen already has every movie, as it did before the split.
const cached = new Map();
export async function testPage({ from = root, movies: moviesFrom = from, split = false } = {}) {
  const key = `${from}|${moviesFrom}|${split}`;
  if (cached.has(key)) return cached.get(key);
  const [first, rest] = await movieFiles(moviesFrom);
  const text = (t) => JSON.stringify(t).replace(/<\/script/gi, "<\\/script");
  const hand = (t) => `Promise.resolve({ ok: true, text: async () => ${text(t)} })`;
  const prelude = `<script>/* tests only (tests/built-page.js) */
window.mmMovies = ${hand(split ? first : allInOne(first, rest))};
window.mmMoviesRest = ${hand(split ? rest : "[\n\n]")};
window.mmTestDb = () => (window.fakeDb ? (${sharedFake})(window.fakeDb) : (${localFake})());
</script>`;
  const html = await websitePage(from);
  cached.set(key, html.replace(/<head>/, () => `<head>\n${prelude}`));
  return cached.get(key);
}
async function movieFiles(from) {
  const dir = new URL("dist/site/assets/", from);
  const names = await readdir(dir);
  return Promise.all(["first", "rest"].map((part) => {
    const file = names.find((f) => new RegExp(`^movies-${part}\\.[0-9a-f]+\\.json$`).test(f));
    if (!file) throw new Error(`dist/site/assets has no movies-${part} file: run npm run build`);
    return readFile(new URL(file, dir), "utf8");
  }));
}
// Both files' movies as one file, without the first part's numbers (data/pack.js catalogText).
function allInOne(first, rest) {
  const rows = (t) => t.trim().split(/\r?\n/).slice(1, -1).filter((l) => l && !l.startsWith("{")).map((l) => l.replace(/,$/, ""));
  return `[\n${[...rows(first), ...rows(rest)].join(",\n")}\n]`;
}

// The pretend database a test describes in window.fakeDb (collection/doc snapshots, the
// shape the old Claude database had). The functions are what the store calls on Supabase
// (store/adapters/supabase.js) that these tests need. Data handed back is RAW: the store
// checks it, as it does Supabase's. rows look like [{ id, data }].
async function sharedFake(fake) {
  const rowsOf = (snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  const quiet = () => {};
  const [db, user] = await Promise.all([fake.use("db"), fake.use("user")]);
  const meId = await user.id();
  return {
    kind: "shared",
    async connect() { return { meId, canWrite: (await user.can("data.write")) !== false }; },
    watchPeople(cb, onError) {
      db.collection("people").onSnapshot((snap) => cb(rowsOf(snap), { confirmed: !snap.metadata.fromCache }), onError);
    },
    watchReviews(personId, cb) { db.collection(`people/${personId}/reviews`).onSnapshot((snap) => cb(rowsOf(snap)), quiet); },
    watchSentTo(personId, toId, cb) { db.collection(`people/${personId}/sent`).where("to", "==", toId).onSnapshot((snap) => cb(rowsOf(snap)), quiet); },
    watchMovies(cb) { db.collection("movies").onSnapshot((snap) => cb(rowsOf(snap)), quiet); },
    saveMe: (id, doc) => db.doc(`people/${id}`).set(doc),
    saveReview(id, movieId, review) {
      const ref = db.doc(`people/${id}/reviews/${movieId}`);
      return review ? ref.set(review) : ref.delete();
    },
    sendRec: (id, rec) => db.collection(`people/${id}/sent`).add(rec),
    async getDetails(movieId) {
      const snap = await db.doc(`details/${movieId}`).get();
      return snap.exists ? snap.data() : null;
    },
    names: (ids) => (ids.length ? user.profiles(ids) : Promise.resolve({})),
  };
}

// No fakeDb: you alone, saved in this pretend browser's localStorage.
function localFake() {
  const KEY = "moviemarkey:v1";
  const ME = "me";
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full */ } };
  const saved = () => read(KEY, {});
  const update = (patch) => write(KEY, { ...saved(), ...patch });
  return {
    kind: "shared",
    async connect() { return { meId: ME, canWrite: true }; },
    watchPeople(cb) { const s = saved(); queueMicrotask(() => cb(s.me ? [{ id: ME, data: s.me }] : [], { confirmed: true })); },
    watchReviews(_id, cb) { const r = saved().reviews || {}; queueMicrotask(() => cb(Object.entries(r).map(([id, data]) => ({ id, data })))); },
    watchSentTo() {},
    watchMovies(cb) { const added = saved().added || []; queueMicrotask(() => cb(added.map((m) => ({ id: m?.id, data: m })))); },
    async saveMe(_id, doc) { update({ me: doc }); },
    async saveReview(_id, movieId, review) {
      const reviews = { ...(saved().reviews || {}) };
      if (review) reviews[movieId] = review; else delete reviews[movieId];
      update({ reviews });
    },
    async sendRec() { throw { code: "invalid_argument" }; },
    async getDetails(movieId) { return read(`${KEY}:details:${movieId}`, null); },
    async names() { return {}; },
  };
}

// The pages a test file opens, each shut after its test (a jsdom window left open keeps its
// timers going and holds the test run open). Push each page's window onto the list it gives.
export function shutAfterEach(afterEach) {
  const pages = [];
  afterEach(() => { for (const w of pages.splice(0)) w.close(); });
  return pages;
}

// Waits (up to 15 s) for `sel` to be on the page, then one short beat more so the start-up
// jobs that follow the first drawing (welcome notes, saved settings) have had their turn.
export async function homeReady(doc, sel = "#view [data-open]") {
  await until(() => doc.querySelector(sel), { timeout: 15000, what: `${sel} (the app to start)` });
  await pause(40);
}

// Waits until `tab` is the tab on the page and its drawing is finished: a tab drawn in parts
// (ui/app/parts.js) is marked aria-busy while some parts still wait for their frame.
export async function tabReady(doc, tab) {
  const view = doc.querySelector("#view");
  await until(() => view.dataset.tab === tab && !view.hasAttribute("aria-busy") && view.childElementCount > 0, { timeout: 15000, what: `#${tab} to be drawn` });
}

// Waits until the movie page (or a side panel) has closed: it slides out first (ui/events.js).
export const sheetClosed = (doc) => gone(doc, "#sheet .sheet, #sheet .side");

// Does `act` (a tap, a key, typing) and waits for the redraw it asks for to be all on the page:
// the app says "mm-drawn" after every redraw (ui/app/app.js), and a tab drawn in parts is
// aria-busy until its last part is in.
//
// If you do this: act, then wait a fixed 200 ms for the redraw
// Then this happens: on a slow machine the redraw (a find box waits for you to stop typing)
// hasn't happened yet, and the test reads the old screen.
export async function redrawn(doc, act) {
  let drew = false;
  const heard = () => { drew = true; };
  doc.addEventListener("mm-drawn", heard);
  try {
    await act();
    await until(() => drew && !doc.querySelector("#view[aria-busy]"), { timeout: 15000, what: "the redraw" });
  } finally {
    doc.removeEventListener("mm-drawn", heard);
  }
}

// What the page has saved on this device (no fakeDb: localStorage "moviemarkey:v1"), once
// `ready(saved)` is true. The page saves half a second after a change, and on a busy test
// machine later than that.
export async function savedWhen(window, ready, what) {
  const read = () => JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
  try {
    return await until(() => {
      const saved = read();
      try { return saved && ready(saved) ? saved : null; } catch { return null; } // that part isn't saved yet
    }, { what: `the page to save ${what}` });
  } catch (e) {
    throw new Error(`${e.message}; it last saved ${JSON.stringify(read()?.me ?? null).slice(0, 300)}`);
  }
}
