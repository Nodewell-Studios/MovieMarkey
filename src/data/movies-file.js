// The website's stand-in for data/movies.js. build.mjs swaps it in.
// The ~10,000 built-in movies are NOT baked into the page any more: they come from
// assets/movies.<fingerprint>.json, which starts downloading while the page itself loads
// (started by a small script in the page's head when someone is signed in) and is kept by the service worker afterwards.
// The sign-in screen doesn't wait for it; everything after sign-in does (ui/app/app.js).
//
// If you do this: put CATALOG back into the page (import the waves here)
// Then this happens: every visit downloads ~2 MB of movies before anything shows,
// sign-in screen included. On an old iPhone that was ~1 second frozen. tests/checks/speed.test.js checks.
import { unpackCatalog, catalogLines, rowsOnLines } from "./pack.js";
export { QUICK_START_IDS, QUICK_RATINGS, QUICK_START_GOAL } from "./quick-start.js";

// Filled in place by loadCatalog(), so every file that imported it sees the movies.
export const CATALOG = [];
// The built-in movies' posters, which come in the same file (NOD-501): store.loadPosters takes them.
export const BUILT_IN_POSTERS = { posters: {}, tmdbIds: {} };

// Reads the movie file 1,500 movies at a time, with a breather between stretches so the
// phone can show the loading picture moving and take a tap (NOD-516). The movies are only
// put in CATALOG once every one of them is read, so nothing ever sees half a catalog.
//
// If you do this: read it all in one go (JSON.parse the whole text, unpack every row)
// Then this happens: same movies, but an old iPhone is frozen for half a second on every open.
const STRETCH = 1500;
const breather = () => new Promise((done) => setTimeout(done, 0));
async function readMovies(text) {
  const lines = catalogLines(text);
  const all = [];
  if (!lines) all.push(unpackCatalog(JSON.parse(text), BUILT_IN_POSTERS)); // not one row per line: read it whole
  else {
    for (let at = 0; at < lines.length; at += STRETCH) {
      if (at) await breather();
      all.push(unpackCatalog(rowsOnLines(lines, at, at + STRETCH), BUILT_IN_POSTERS));
    }
  }
  CATALOG.push(...all.flat());
  return CATALOG;
}

let loading = null;
export function loadCatalog() {
  if (loading) return loading;
  // __CATALOG_URL__ is stamped by build.mjs: the movie file's name, with its fingerprint.
  loading = Promise.resolve() // no fetch at all (old browser, tests): a refusal, not a crash
    // The page's head may have started it already (build.mjs, when someone is signed in).
    .then(() => { const early = window.mmMovies; window.mmMovies = null; return early || fetch(__CATALOG_URL__, { credentials: "same-origin" }); })
    .then((res) => { if (!res.ok) throw new Error(`movies ${res.status}`); return res.text(); })
    .then(readMovies)
    .catch((e) => { loading = null; throw e; }); // a later try can ask again
  return loading;
}
