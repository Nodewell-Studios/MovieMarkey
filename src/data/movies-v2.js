// The website's (v2) stand-in for data/movies.js. build.mjs swaps it in.
// The ~10,000 built-in movies are NOT baked into the page any more: they come from
// assets/movies.<fingerprint>.json, which starts downloading while the page itself loads
// (started by a small script in the page's head when someone is signed in) and is kept by the service worker afterwards.
// The sign-in screen doesn't wait for it; everything after sign-in does (ui/app.js).
//
// If you do this: put CATALOG back into the page (import the waves here)
// Then this happens: every visit downloads ~2 MB of movies before anything shows,
// sign-in screen included. On an old iPhone that was ~1 second frozen. tests/speed.test.js checks.
import { unpackCatalog } from "./pack.js";
export { QUICK_START_IDS, QUICK_RATINGS, QUICK_START_GOAL } from "./quick-start.js";

// Filled in place by loadCatalog(), so every file that imported it sees the movies.
export const CATALOG = [];
// The built-in movies' posters, which come in the same file (NOD-501): store.loadPosters takes them.
export const BUILT_IN_POSTERS = { posters: {}, tmdbIds: {} };

let loading = null;
export function loadCatalog() {
  if (loading) return loading;
  // __CATALOG_URL__ is stamped by build.mjs: the movie file's name, with its fingerprint.
  loading = Promise.resolve() // no fetch at all (old browser, tests): a refusal, not a crash
    // The page's head may have started it already (build.mjs, when someone is signed in).
    .then(() => { const early = window.mmMovies; window.mmMovies = null; return early || fetch(__CATALOG_URL__, { credentials: "same-origin" }); })
    .then((res) => { if (!res.ok) throw new Error(`movies ${res.status}`); return res.json(); })
    .then((rows) => { CATALOG.push(...unpackCatalog(rows, BUILT_IN_POSTERS)); return CATALOG; })
    .catch((e) => { loading = null; throw e; }); // a later try can ask again
  return loading;
}
