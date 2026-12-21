// The website's movie files (assets/movies-first.<fingerprint>.json and movies-rest), packed small.
// build.mjs packs the built-in catalog; data/movies-file.js unpacks it in the browser.
// One row per movie: [title, year, "Genre|Genre", director, runtime, "Cast|Cast", rating, score x 10, votes,
//                    poster path or 0, TMDB number]   (the last two only when src/data/posters.js has the movie)
// The posters ride along here (NOD-501) so opening the app doesn't download the posters
// table from Supabase (~1 MB every open). This file is cached until the movies change.
// The id isn't sent: it is always makeMovieId(title, year). tests/checks/speed.test.js checks
// that unpacking gives back exactly the same movies.
//
// If you do this: add a field to the movies (src/data/) without adding it here
// Then this happens: the website quietly loses it, while the tests' v1 build still has it.
// tests/checks/speed.test.js fails first, so you'll know.
import { makeMovieId } from "./movie-id.js";

// posters: { movieId: [path or null, TMDB number or 0] } (src/data/posters.js).
export function packCatalog(list, posters = {}) {
  return list.map((m) => {
    const row = [m.title, m.year, m.genres.join("|"), m.director, m.runtime, m.cast.join("|"), m.rating,
      m.tmdbScore ? Math.round(m.tmdbScore * 10) : 0, m.tmdbVotes || 0];
    const p = Object.hasOwn(posters, m.id) ? posters[m.id] : null;
    // "/abc.jpg" travels as "abc" (most are .jpg): ~50 KB less over 10,000 movies.
    if (Array.isArray(p)) row.push(p[0] ? p[0].replace(/^\/(.+)\.jpg$/, "$1") : 0, p[1] || 0);
    return row;
  });
}

// into (optional): { posters: {}, tmdbIds: {} }, filled with the posters that came along.
export function unpackCatalog(rows, into = null) {
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const [title, year, genres, director, runtime, cast, rating, score, votes, path, tmdbId] = rows[i];
    const m = { id: makeMovieId(title, year), title, year, genres: genres ? genres.split("|") : [], director, runtime,
      cast: cast ? cast.split("|") : [], rating, source: "catalog" };
    if (score) { m.tmdbScore = score / 10; m.tmdbVotes = votes; }
    if (into && path !== undefined) {
      into.posters[m.id] = typeof path === "string" ? (path.startsWith("/") ? path : `/${path}.jpg`) : null; // 0: TMDB has none
      if (Number.isInteger(tmdbId) && tmdbId > 0) into.tmdbIds[m.id] = tmdbId;
    }
    out[i] = m;
  }
  return out;
}

// The movie file as text: still plain JSON, but ONE ROW PER LINE, so the browser can read it
// a stretch of lines at a time (data/movies-file.js) instead of all ~10,000 rows in one go.
//
// If you do this: write it as one long line (JSON.stringify(rows))
// Then this happens: it still loads (the reader falls back to reading it whole), but an old
// iPhone freezes for about half a second while it reads and unpacks every movie at once.
//
// head (optional): one plain object put on the first line, before the rows. The first part of
// the movies carries the whole list's numbers there (NOD-527, data/movies-file.js).
export const catalogText = (rows, head = null) => `[\n${[...(head ? [head] : []), ...rows].map((row) => JSON.stringify(row)).join(",\n")}\n]`;
// The head on the first of catalogLines(), if there is one: { head, lines } with the rows' lines.
export function catalogHead(lines) {
  if (!lines?.length || !lines[0].startsWith("{")) return { head: null, lines };
  return { head: JSON.parse(lines[0].replace(/,$/, "")), lines: lines.slice(1) };
}
// The text split into lines, or null when it isn't in the one-row-per-line shape.
export function catalogLines(text) {
  const lines = text.trim().split(/\r?\n/); // an extra line break at the end, or Windows ones, still count
  return lines.length > 2 && lines[0] === "[" && lines[lines.length - 1] === "]" ? lines.slice(1, -1) : null;
}
// The rows on lines from..to (to not included) of catalogLines().
export const rowsOnLines = (lines, from, to) => JSON.parse(`[${lines.slice(from, to).join("").replace(/,$/, "")}]`);
