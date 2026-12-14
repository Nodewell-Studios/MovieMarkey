// The website's movie file (assets/movies.<fingerprint>.json), packed small.
// build.mjs packs the built-in catalog; data/movies-v2.js unpacks it in the browser.
// One row per movie: [title, year, "Genre|Genre", director, runtime, "Cast|Cast", rating, score x 10, votes]
// The id isn't sent: it is always makeMovieId(title, year). tests/speed.test.js checks
// that unpacking gives back exactly the same movies.
//
// If you do this: add a field to the movies (src/data/) without adding it here
// Then this happens: the website quietly loses it, while the tests' v1 build still has it.
// tests/speed.test.js fails first, so you'll know.
import { makeMovieId } from "../logic/catalog.js";

export function packCatalog(list) {
  return list.map((m) => [m.title, m.year, m.genres.join("|"), m.director, m.runtime, m.cast.join("|"), m.rating,
    m.tmdbScore ? Math.round(m.tmdbScore * 10) : 0, m.tmdbVotes || 0]);
}

export function unpackCatalog(rows) {
  const out = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const [title, year, genres, director, runtime, cast, rating, score, votes] = rows[i];
    const m = { id: makeMovieId(title, year), title, year, genres: genres ? genres.split("|") : [], director, runtime,
      cast: cast ? cast.split("|") : [], rating, source: "catalog" };
    if (score) { m.tmdbScore = score / 10; m.tmdbVotes = votes; }
    out[i] = m;
  }
  return out;
}
