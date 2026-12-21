// The website's stand-in for data/movies.js. build.mjs swaps it in.
// The ~10,000 built-in movies are NOT baked into the page any more. They come in two files
// (NOD-527), both kept by the service worker afterwards:
//   assets/movies-first.<fingerprint>.json  the ~2,000 best-known movies, plus the whole
//                                           list's numbers. Started by a small script in the
//                                           page's head when someone is signed in.
//   assets/movies-rest.<fingerprint>.json   everything else, asked for once Home is on screen.
// The sign-in screen waits for neither. Home can be drawn from the first part; every other
// screen waits for both (ui/app/app-start.js).
//
// If you do this: put CATALOG back into the page (import the waves here)
// Then this happens: every visit downloads ~2 MB of movies before anything shows,
// sign-in screen included. On an old iPhone that was ~1 second frozen. tests/checks/speed.test.js checks.
//
// If you do this: start the rest's download with the page, next to the first part
// Then this happens: both share the phone's connection, so the first part (and Home) arrive
// no sooner, and a signed-in first open is back over 600 KB before Home shows.
import { unpackCatalog, catalogLines, catalogHead, rowsOnLines } from "./pack.js";
export { QUICK_START_IDS, QUICK_RATINGS, QUICK_START_GOAL } from "./quick-start.js";

// Filled in place, so every file that imported it sees the movies: the first part, then the rest after it.
export const CATALOG = [];
// The built-in movies' posters, which come in the same files (NOD-501): store.loadPosters takes them.
export const BUILT_IN_POSTERS = { posters: {}, tmdbIds: {} };
// Only the rest's posters, for the store to take when they land (ui/app/app.js).
export const LATER_POSTERS = { posters: {}, tmdbIds: {} };

// While only the first part is here: { whole, first }, the whole list's numbers and how many
// movies the first part has (ui/derive.js hands them to the For You maths). null once all are here.
let firstPart = null;
export const firstPartMeasures = () => firstPart;

// Reads a movie file 1,500 movies at a time, with a breather between stretches so the
// phone can show the loading picture moving and take a tap (NOD-516). The movies are only
// put in CATALOG once every one in the file is read, so nothing ever sees half a file.
//
// If you do this: read it all in one go (JSON.parse the whole text, unpack every row)
// Then this happens: same movies, but an old iPhone is frozen for half a second on every open.
const STRETCH = 1500;
const breather = () => new Promise((done) => setTimeout(done, 0));
async function readMovies(text, posters) {
  const { head, lines } = catalogHead(catalogLines(text));
  const all = [];
  if (!lines) all.push(unpackCatalog(JSON.parse(text), posters)); // not one row per line: read it whole
  else {
    for (let at = 0; at < lines.length; at += STRETCH) {
      if (at) await breather();
      all.push(unpackCatalog(rowsOnLines(lines, at, at + STRETCH), posters));
    }
  }
  return { head, movies: all.flat() };
}

// __MOVIES_FIRST__ and __MOVIES_REST__ are stamped by build.mjs: the files' names, with their fingerprints.
// early: the download the page's head may have started already (build.mjs), or a test's stand-in.
function download(early, url) {
  return Promise.resolve() // no fetch at all (old browser, tests): a refusal, not a crash
    .then(() => early || fetch(url, { credentials: "same-origin" }))
    .then((res) => { if (!res.ok) throw new Error(`movies ${res.status}`); return res.text(); });
}

let first = null;
// The first part of the movies is in CATALOG.
export function loadFirst() {
  if (first) return first;
  first = download(takeEarly("mmMovies"), __MOVIES_FIRST__)
    .then((text) => readMovies(text, BUILT_IN_POSTERS))
    .then(({ head, movies }) => {
      CATALOG.push(...movies);
      firstPart = head;
      return CATALOG;
    })
    .catch((e) => { first = null; throw e; }); // a later try can ask again
  return first;
}

let all = null;
// Every movie is in CATALOG (asks for the first part too, if nobody has yet).
export function loadCatalog() {
  if (all) return all;
  all = Promise.all([loadFirst(), download(takeEarly("mmMoviesRest"), __MOVIES_REST__).then((text) => readMovies(text, LATER_POSTERS))])
    .then(([, { movies }]) => {
      CATALOG.push(...movies);
      Object.assign(BUILT_IN_POSTERS.posters, LATER_POSTERS.posters);
      Object.assign(BUILT_IN_POSTERS.tmdbIds, LATER_POSTERS.tmdbIds);
      firstPart = null;
      return CATALOG;
    })
    .catch((e) => { all = null; throw e; });
  return all;
}

// A download started before the code ran (the page's head, or a test), used once.
function takeEarly(name) {
  const early = window[name];
  window[name] = null;
  return early;
}
