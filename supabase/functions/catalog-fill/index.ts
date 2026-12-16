// Server function: fills in what the movie screen needs from TMDB (poster, overview,
// top cast with roles) for every movie in the built-in catalog (listed in ./catalog.js),
// ahead of time, so nobody visiting the site waits on TMDB. Also saves each movie's TMDB
// number, for the TMDB link on its card. Run it after adding a wave (docs/adding-movies.md):
//   npm run functions:shared, redeploy this function, then POST to it until "left" is 0.
//
// It takes no input: it only ever works through the fixed catalog bundled with it, and
// skips movies already done. It answers anyone (verify_jwt off), and every call reads the
// whole posters table, so when a run is finished deploy ./off.ts over it (NOD-470).
// Secrets: TMDB_TOKEN.
import { createClient } from "@supabase/supabase-js";
import { tmdb } from "../_lib/tmdb.ts";
import { SUPABASE_URL, secretKey } from "../_lib/keys.ts";
import { CATALOG } from "./catalog.js";
import { candidates, fillFromTmdb } from "../_shared/src/shared/tmdb.js";

// catalog.js is plain JavaScript made from lists, so its fields read as "string or number".
type Listed = { id: string; title: string; year: number; director: string };
const LISTED = CATALOG as Listed[];

const PER_CALL = 30; // movies per call: keeps each call well inside the time limit
const AT_ONCE = 5;   // TMDB requests in flight at a time

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const admin = createClient(SUPABASE_URL, secretKey());
  // What's already done, read a page at a time: the web API sends at most 1,000 rows per
  // request, and a single read past that size silently drops the rest.
  const have = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("posters").select("movie_id").order("movie_id").range(from, from + 999);
    if (error) return json(500, { error: "Database not reachable" });
    for (const r of data ?? []) have.add(r.movie_id);
    if (!data || data.length < 1000) break;
  }
  const todo = LISTED.filter((m) => !have.has(m.id));
  const batch = todo.slice(0, PER_CALL);

  let filled = 0, noPoster = 0, failed = 0;
  for (let i = 0; i < batch.length; i += AT_ONCE) {
    await Promise.all(batch.slice(i, i + AT_ONCE).map(async (m) => {
      try {
        const search = (withYear: boolean) => tmdb("/search/movie", { query: m.title, include_adult: "false", ...(withYear && m.year ? { year: String(m.year) } : {}) });
        let options = candidates(await search(true), m.year);
        if (!options.length) options = candidates(await search(false), m.year); // year filter too strict
        // Try the likely matches; keep the first whose director matches ours, else the first.
        let pick = null;
        for (const o of options) {
          const got = fillFromTmdb(await tmdb(`/movie/${o.tmdbId}`, { append_to_response: "credits" }), m.director);
          if (!got) continue;
          if (!pick) pick = got;
          if (got.directorMatches) { pick = got; break; }
        }
        if (pick?.details) {
          const d = await admin.from("details").upsert({ movie_id: m.id, doc: pick.details }, { onConflict: "movie_id", ignoreDuplicates: true });
          if (d.error) throw d.error;
        }
        // Saved last: a movie only counts as done once its details are in.
        const path = pick?.posterPath ?? null;
        const saved = await admin.from("posters").upsert({ movie_id: m.id, path, tmdb_id: pick?.tmdbId ?? null }, { onConflict: "movie_id", ignoreDuplicates: true });
        if (saved.error) throw saved.error;
        if (path) filled += 1; else noPoster += 1;
      } catch {
        failed += 1; // not saved, so the next call tries it again
      }
    }));
  }
  return json(200, { filled, noPoster, failed, left: todo.length - filled - noPoster });
});
