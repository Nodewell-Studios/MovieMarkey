// v2: turns TMDB (The Movie Database) answers into MovieMarkey's movie shape.
// Runs on the server (supabase/functions/movies) so the TMDB key never reaches the page.
// Required credit, shown in the site's About/Credits: TMDB_CREDIT below, with an approved TMDB logo.
import { cleanMovie } from "../logic/catalog.js";
import { validateDetails, youtubeId, TITLE_CHARS } from "../logic/validate.js";

export const TMDB_CREDIT = "This product uses the TMDB API but is not endorsed or certified by TMDB.";

// TMDB genre names that differ from ours. "TV Movie" has no match and is dropped.
const GENRE_MAP = { "Science Fiction": "Sci-Fi", Music: "Musical" };

// "/abc123.jpg" -> https://image.tmdb.org/t/p/w342/abc123.jpg. Anything odd -> null.
export function posterUrl(path, size = "w342") {
  if (typeof path !== "string" || !/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(path)) return null;
  if (!/^(w92|w154|w185|w342|w500|w780|original)$/.test(size)) return null;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

// Overviews are kept to 400 characters. Cut at the last full sentence that fits, so it
// never stops mid-word; with no sentence end in reach, cut at a word and add "…".
export function shortOverview(text, max = 400) {
  const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (end > max * 0.4) return cut.slice(0, end + 1);
  return `${cut.slice(0, cut.lastIndexOf(" ", max - 1))}…`;
}

// A /movie/{id}/videos answer (or the "videos" part of a /movie/{id} answer) -> the YouTube id
// of its main trailer, or "" when it has none. Trailers beat teasers, official beats fan-made,
// English beats other languages; among equals the first one released is the main trailer
// (later ones are often re-release or anniversary trailers).
export function pickTrailer(videos) {
  const list = (Array.isArray(videos?.results) ? videos.results : [])
    .filter((v) => v?.site === "YouTube" && youtubeId(v?.key) && (v?.type === "Trailer" || v?.type === "Teaser"));
  const score = (v) => (v.type === "Trailer" ? 4 : 0) + (v.official ? 2 : 0) + (v.iso_639_1 === "en" ? 1 : 0);
  const when = (v) => Date.parse(v?.published_at) || Infinity;
  list.sort((a, b) => score(b) - score(a) || when(a) - when(b));
  return list[0]?.key ?? "";
}

// A /movie/{id}?append_to_response=credits,videos answer -> { movie, details, posterPath, tmdbId }
export function fromTmdbMovie(raw) {
  if (!raw || typeof raw !== "object") return null;
  const year = Number.parseInt(String(raw.release_date || "").slice(0, 4), 10);
  const director = (raw.credits?.crew || []).find((c) => c?.job === "Director")?.name;
  const movie = cleanMovie({
    title: raw.title,
    year: Number.isFinite(year) ? year : null,
    genres: (raw.genres || []).map((g) => GENRE_MAP[g?.name] || g?.name),
    director: director || "",
    runtime: raw.runtime,
  });
  if (!movie) return null;
  const cast = [...(raw.credits?.cast || [])]
    .sort((a, b) => (a?.order ?? 99) - (b?.order ?? 99))
    .slice(0, 5)
    .map((c) => ({ name: c?.name, role: c?.character }));
  return {
    movie: { ...movie, cast: cast.map((c) => c.name).filter((n) => typeof n === "string").slice(0, 3) },
    details: validateDetails({ overview: shortOverview(raw.overview), cast, tags: [], at: Date.now(), trailer: pickTrailer(raw.videos) }),
    posterPath: posterUrl(raw.poster_path) ? raw.poster_path : null,
    tmdbId: Number.isInteger(raw.id) ? raw.id : null,
  };
}

// A /search/movie answer -> short list for the search box.
export function fromTmdbSearch(raw, limit = 10) {
  return (Array.isArray(raw?.results) ? raw.results : [])
    .filter((r) => Number.isInteger(r?.id) && typeof r?.title === "string")
    .slice(0, limit)
    .map((r) => ({
      tmdbId: r.id,
      title: r.title.slice(0, TITLE_CHARS),
      year: Number.parseInt(String(r.release_date || "").slice(0, 4), 10) || null,
      posterPath: posterUrl(r.poster_path) ? r.poster_path : null,
    }));
}

// ---- posters for movies we already have (the built-in catalog, movies people added) ----

// What the page may ask for: up to 20 { id, title, year }. Anything odd is dropped,
// so a visitor can't use the server to run any search they like at volume.
export function cleanPosterAsks(list, max = 20) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const a of list) {
    if (out.length >= max) break;
    if (!a || typeof a.id !== "string" || !/^[a-z0-9][a-z0-9:_-]{0,119}$/.test(a.id) || seen.has(a.id)) continue;
    const title = typeof a.title === "string" ? a.title.trim().slice(0, TITLE_CHARS) : "";
    if (!title) continue;
    const year = Number.isInteger(a.year) && a.year >= 1880 && a.year <= 2100 ? a.year : null;
    seen.add(a.id);
    out.push({ id: a.id, title, year });
  }
  return out;
}

// Which TMDB movie a /search/movie answer means: the first result from the right year
// (a year off is allowed: release dates differ by country), else the first result.
// Returns { tmdbId, posterPath } or null.
export function pickMatch(raw, year = null) {
  const results = fromTmdbSearch(raw, 20);
  const best = (year && (results.find((r) => r.year === year) || results.find((r) => r.year && Math.abs(r.year - year) === 1))) || results[0];
  return best ? { tmdbId: best.tmdbId, posterPath: best.posterPath } : null;
}

// The best match that has a poster: { tmdbId, posterPath }, or null.
export function posterMatch(raw, year = null) {
  const withPosters = { results: (Array.isArray(raw?.results) ? raw.results : []).filter((r) => posterUrl(r?.poster_path)) };
  return pickMatch(withPosters, year);
}
// Which poster asks the server will really work on (NOD-470). Only movies in the shared
// movies table count, and the title searched is the one SAVED there, never the page's.
//   asks   cleanPosterAsks() output with no poster row yet
//   rows   the movies table rows for those ids: [{ id, doc }]
// Returns [{ id, posterPath, tmdbId }] when the saved movie already knows its TMDB poster,
// or [{ id, title, year }] when it needs a search. Ids with no row are left out.
export function posterJobs(asks, rows) {
  const saved = new Map((Array.isArray(rows) ? rows : []).filter((r) => r && typeof r.id === "string").map((r) => [r.id, r.doc]));
  const out = [];
  for (const a of Array.isArray(asks) ? asks : []) {
    const doc = saved.get(a.id);
    if (!doc || typeof doc !== "object") continue;
    const tmdbId = Number.isInteger(doc.tmdbId) && doc.tmdbId > 0 ? doc.tmdbId : null;
    if (tmdbId) {
      out.push({ id: a.id, posterPath: posterUrl(doc.posterPath) ? doc.posterPath : null, tmdbId });
      continue;
    }
    const title = typeof doc.title === "string" ? doc.title.trim().slice(0, TITLE_CHARS) : "";
    if (!title) continue;
    out.push({ id: a.id, title, year: Number.isInteger(doc.year) && doc.year >= 1880 && doc.year <= 2100 ? doc.year : null });
  }
  return out;
}

// Just the poster path. null when TMDB has nothing usable.
export const pickPoster = (raw, year = null) => posterMatch(raw, year)?.posterPath ?? null;

// ---- where to watch (the movie page) ----
// A /movie/{id}/watch/providers answer -> the services showing the movie in one country:
//   { link, stream: [{ name, logo }], free: [...], buy: [...] }   or null when there are none.
// TMDB gets this list from JustWatch, and asks for a JustWatch credit wherever it's shown.
// "link" is TMDB's own where-to-watch page for the movie. "buy" is rent and buy together
// (they're nearly always the same shops). Runs on the server and again on the page, so
// nothing odd from either side reaches the screen.
const WATCH_MAX = 8;
const SERVICE_CHARS = 40; // the longest streaming service name kept
function watchList(list) {
  const seen = new Set();
  const out = [];
  for (const p of [...(Array.isArray(list) ? list : [])].sort((a, b) => (a?.display_priority ?? a?.rank ?? 999) - (b?.display_priority ?? b?.rank ?? 999))) {
    const name = typeof (p?.provider_name ?? p?.name) === "string" ? String(p.provider_name ?? p.name).trim().slice(0, SERVICE_CHARS) : "";
    const logo = p?.logo_path ?? p?.logo;
    if (!name || seen.has(name) || out.length >= WATCH_MAX) continue;
    seen.add(name);
    out.push({ name, logo: posterUrl(logo, "w92") ? logo : null });
  }
  return out;
}
const watchLink = (link) => (typeof link === "string" && /^https:\/\/www\.themoviedb\.org\/movie\/[A-Za-z0-9%/_.?=&-]{1,200}$/.test(link) ? link : null);
export function fromTmdbWatch(raw, region = "US") {
  const r = raw?.results?.[region];
  if (!r || typeof r !== "object") return null;
  const out = {
    link: watchLink(r.link),
    stream: watchList(r.flatrate),
    free: watchList([...(Array.isArray(r.free) ? r.free : []), ...(Array.isArray(r.ads) ? r.ads : [])]),
    buy: watchList([...(Array.isArray(r.rent) ? r.rent : []), ...(Array.isArray(r.buy) ? r.buy : [])]),
  };
  return out.stream.length || out.free.length || out.buy.length ? out : null;
}
// The page's check of what the server sent back: same shape, or null.
export function cleanWatch(doc) {
  if (!doc || typeof doc !== "object") return null;
  const out = { link: watchLink(doc.link), stream: watchList(doc.stream), free: watchList(doc.free), buy: watchList(doc.buy) };
  return out.stream.length || out.free.length || out.buy.length ? out : null;
}

// A movie's page on TMDB, from its number. Anything odd -> null.
export function tmdbPage(id) {
  return Number.isInteger(id) && id > 0 && id < 1e9 ? `https://www.themoviedb.org/movie/${id}` : null;
}

// ---- the catalog fill (supabase/functions/catalog-fill) ----
// Our catalog already has title, year, genres, director, runtime and age rating. TMDB adds
// only what the movie screen still needs: the poster, a short overview, and top cast with roles.

// TMDB's likely matches for a catalog movie, best first: right year, then a year off
// (release dates differ by country), then the rest. Up to 3.
/** @param {unknown} raw TMDB's /search/movie answer @param {number | null} [year] the catalog's year */
export function candidates(raw, year = null) {
  const all = fromTmdbSearch(raw, 20);
  const rank = (r) => (!year || !r.year ? 2 : r.year === year ? 0 : Math.abs(r.year - year) === 1 ? 1 : 3);
  return all.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).slice(0, 3).map((x) => x.r);
}

// TMDB's director against ours, by last name, so "Joel Coen" matches "The Coen Brothers"
// and "Lana Wachowski" matches "The Wachowskis".
const letters = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "");
export function sameDirector(tmdbName, ours) {
  const last = letters(tmdbName).trim().split(/\s+/).pop();
  return Boolean(last) && last.length > 1 && letters(ours).replace(/ /g, "").includes(last);
}

// One TMDB /movie/{id}?append_to_response=credits answer -> just what we keep:
// { tmdbId, posterPath, details: { overview, cast: [{ name, role }] }, directorMatches }.
export function fillFromTmdb(raw, catalogDirector = "") {
  const full = fromTmdbMovie(raw);
  if (!full) return null;
  return {
    tmdbId: full.tmdbId,
    posterPath: full.posterPath,
    details: full.details,
    directorMatches: !catalogDirector || sameDirector(full.movie.director, catalogDirector),
  };
}
