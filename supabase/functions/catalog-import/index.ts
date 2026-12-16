// Server function: turns pages of TMDB's most-voted movies into MovieMarkey wave entries,
// with exact title, year, genres, director, runtime, top cast and US age rating.
// Used to grow the catalog in bulk (docs/adding-movies.md, "Big waves from TMDB").
//
//   POST { "page": 7 }                      -> { movies: [wave entries], pages: total }
//   POST { "page": 7, "keep": ["id", ...] } -> also saves poster + details for those movies
//   POST { "fix": true }                    -> re-saves poster + details for the movies in FIXES
//   POST { "trailers": true }               -> finds the trailer for up to 100 movies not checked yet;
//                                              run it until "left" is 0 ("" = checked, none found)
//
// It only ever reads one fixed list (most voted first, pages 1-500: the movies most people
// know; "top rated" puts brand-new films with a handful of votes first) and can only save TMDB's own
// data for movies on the page it was asked about. Nothing a caller sends becomes a URL.
// Switch it off after a run: deploy the stub in ./off.ts (see the doc).
// Secrets: TMDB_TOKEN.
import { createClient } from "@supabase/supabase-js";
import { tmdb } from "../_lib/tmdb.ts";
import { SUPABASE_URL, secretKey } from "../_lib/keys.ts";
import { makeMovieId } from "../_shared/src/logic/catalog.js";
import { validateDetails } from "../_shared/src/logic/validate.js";
import { GENRES } from "../_shared/src/data/genres.js";
import { posterUrl, shortOverview, pickTrailer } from "../_shared/src/shared/tmdb.js";

const AT_ONCE = 5;
const GENRE_MAP: Record<string, string> = { "Science Fiction": "Sci-Fi", Music: "Musical" };
const RATINGS = ["G", "PG", "PG-13", "R", "NC-17"];
const ID = /^[a-z0-9][a-z0-9:_-]{0,119}$/;
const TRAILER_BATCH = 100;

// Catalog movies the poster fill matched to the wrong TMDB film (their release year differs
// by country, so a same-year film with the same title came first). Fixed by TMDB number.
// Written here, not sent by the caller, so this can't be used to change any other movie.
const FIXES: Record<string, number> = {
  "split-2016": 381288,
  "300-2006": 1271,
  "the-witch-2015": 310131,
  "enemy-2013": 181886,
  "the-raid-2011": 94329,
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// What TMDB answers, as far as this function reads it. Any part of it may be missing or odd,
// so every field is checked where it's read.
type Release = { certification?: unknown; type?: number };
type Releases = { results?: { iso_3166_1?: string; release_dates?: Release[] }[] };
type Person = { name?: unknown; job?: string; character?: unknown; order?: number };
type TmdbMovie = {
  id?: number; adult?: boolean; title?: unknown; release_date?: unknown; runtime?: unknown; vote_count?: number;
  poster_path?: unknown; overview?: unknown; genres?: { name?: string }[];
  credits?: { crew?: Person[]; cast?: Person[] }; release_dates?: Releases;
};

// The US certificate, preferring the theatrical release. Anything else counts as not rated.
function usRating(rd: Releases | undefined): string {
  const us = (rd?.results ?? []).find((r) => r?.iso_3166_1 === "US");
  const certs = (us?.release_dates ?? []).filter((d): d is Release & { certification: string } => typeof d?.certification === "string" && Boolean(d.certification.trim()));
  certs.sort((a, b) => (a.type === 3 ? 0 : 1) - (b.type === 3 ? 0 : 1));
  const c = certs[0]?.certification.trim();
  return RATINGS.includes(c) ? c : "NR";
}

// One /movie/{id}?append_to_response=credits,release_dates answer -> a wave entry, or null
// when something the catalog requires is missing (no genre we use, no cast, a short, ...).
function toEntry(raw: TmdbMovie | null) {
  if (!raw) return null; // nothing came back
  const title = typeof raw?.title === "string" ? raw.title.trim() : "";
  const year = Number.parseInt(String(raw?.release_date ?? "").slice(0, 4), 10);
  const genres = [...new Set((raw?.genres ?? []).map((g) => GENRE_MAP[g?.name ?? ""] ?? g?.name).filter((g): g is string => GENRES.includes(g)))].slice(0, 3);
  const directors = [...new Set((raw?.credits?.crew ?? []).filter((c) => c?.job === "Director").map((c) => c?.name).filter(Boolean))];
  const castFull = [...(raw?.credits?.cast ?? [])].sort((a, b) => (a?.order ?? 99) - (b?.order ?? 99));
  const cast = castFull.map((c) => c?.name).filter((n): n is string => typeof n === "string" && Boolean(n.trim())).slice(0, 3);
  const runtime = Number.isInteger(raw?.runtime) ? raw?.runtime as number : 0;
  if (!title || title.length > 120 || !Number.isFinite(year) || !genres.length || !directors.length || !cast.length || runtime < 40 || runtime > 600) return null;
  const director = directors.length > 2 ? `${directors.slice(0, 2).join(", ")} & others` : directors.join(" & ");
  return {
    entry: { title, year, genres, director: director.slice(0, 80), runtime, cast, rating: usRating(raw?.release_dates), tmdbId: raw.id, votes: raw?.vote_count ?? 0 },
    id: makeMovieId(title, year),
    posterPath: posterUrl(raw?.poster_path) ? raw.poster_path : null,
    details: validateDetails({
      overview: shortOverview(raw?.overview),
      cast: castFull.slice(0, 5).map((c) => ({ name: c?.name, role: c?.character })),
      tags: [],
      at: Date.now(),
    }),
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  let body: { page?: unknown; keep?: unknown; fix?: unknown; trailers?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: "Bad request" }); }
  if (body.trailers === true) {
    try {
      const admin = createClient(SUPABASE_URL, secretKey());
      const { data: rows, error } = await admin.from("details").select("movie_id, doc").is("doc->trailer", null).order("movie_id").limit(TRAILER_BATCH);
      if (error) throw error;
      const ids = (rows ?? []).map((r) => r.movie_id);
      const tmdbOf = new Map<string, number>();
      if (ids.length) {
        const { data: ps, error: pe } = await admin.from("posters").select("movie_id, tmdb_id").in("movie_id", ids);
        if (pe) throw pe;
        for (const p of ps ?? []) if (Number.isInteger(p.tmdb_id)) tmdbOf.set(p.movie_id, p.tmdb_id);
      }
      let found = 0, skipped = 0;
      for (let i = 0; i < ids.length; i += 10) {
        await Promise.all((rows ?? []).slice(i, i + 10).map(async (r) => {
          const t = tmdbOf.get(r.movie_id);
          let key = "";
          if (t) {
            try { key = pickTrailer(await tmdb(`/movie/${t}/videos`, {})); }
            catch { skipped += 1; return; } // TMDB hiccup: left unchecked, tried again next run
          }
          const u = await admin.from("details").update({ doc: { ...r.doc, trailer: key } }).eq("movie_id", r.movie_id);
          if (u.error) throw u.error;
          if (key) found += 1;
        }));
      }
      const { count, error: ce } = await admin.from("details").select("movie_id", { count: "exact", head: true }).is("doc->trailer", null);
      if (ce) throw ce;
      return json(200, { checked: ids.length - skipped, found, left: count });
    } catch {
      return json(502, { error: "TMDB or the database isn't reachable right now." });
    }
  }
  if (body.fix === true) {
    try {
      const admin = createClient(SUPABASE_URL, secretKey());
      const done: string[] = [];
      for (const [id, tmdbId] of Object.entries(FIXES)) {
        const m = toEntry(await tmdb(`/movie/${tmdbId}`, { language: "en-US", append_to_response: "credits,release_dates" }));
        if (!m) continue;
        if (m.details) {
          const d = await admin.from("details").upsert({ movie_id: id, doc: m.details }, { onConflict: "movie_id" });
          if (d.error) throw d.error;
        }
        const p = await admin.from("posters").upsert({ movie_id: id, path: m.posterPath, tmdb_id: tmdbId }, { onConflict: "movie_id" });
        if (p.error) throw p.error;
        done.push(`${id} -> ${m.entry.title} (${m.entry.year})`);
      }
      return json(200, { fixed: done });
    } catch {
      return json(502, { error: "TMDB isn't reachable right now." });
    }
  }
  const page = body.page;
  if (!Number.isInteger(page) || (page as number) < 1 || (page as number) > 500) return json(400, { error: "page must be 1-500" });
  const keep = new Set(Array.isArray(body.keep) ? body.keep.filter((k): k is string => typeof k === "string" && ID.test(k)).slice(0, 20) : []);

  try {
    const list = await tmdb("/discover/movie", { language: "en-US", sort_by: "vote_count.desc", include_adult: "false", include_video: "false", page: String(page) });
    const results: TmdbMovie[] = (list?.results ?? []).filter((r: TmdbMovie) => Number.isInteger(r?.id) && !r?.adult);
    const out: NonNullable<ReturnType<typeof toEntry>>[] = [];
    for (let i = 0; i < results.length; i += AT_ONCE) {
      const got = await Promise.all(results.slice(i, i + AT_ONCE).map(async (r) => {
        try { return toEntry(await tmdb(`/movie/${r.id}`, { language: "en-US", append_to_response: "credits,release_dates" })); }
        catch { return null; }
      }));
      for (const m of got) if (m) out.push(m);
    }
    let saved = 0;
    if (keep.size) {
      const admin = createClient(SUPABASE_URL, secretKey());
      for (const m of out.filter((m) => keep.has(m.id))) {
        if (m.details) {
          const d = await admin.from("details").upsert({ movie_id: m.id, doc: m.details }, { onConflict: "movie_id", ignoreDuplicates: true });
          if (d.error) throw d.error;
        }
        const p = await admin.from("posters").upsert({ movie_id: m.id, path: m.posterPath, tmdb_id: m.entry.tmdbId }, { onConflict: "movie_id", ignoreDuplicates: true });
        if (p.error) throw p.error;
        saved += 1;
      }
    }
    return json(200, { movies: out.map((m) => ({ ...m.entry, id: m.id })), saved, pages: list?.total_pages ?? null });
  } catch {
    return json(502, { error: "TMDB isn't reachable right now." });
  }
});
