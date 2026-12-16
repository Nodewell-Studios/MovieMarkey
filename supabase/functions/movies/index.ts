// Server function: movie search and details from TMDB, saved once for everyone.
// Deploy with: npm run functions:shared && supabase functions deploy movies
// Secrets: TMDB_TOKEN (TMDB "API Read Access Token"), DTDD_API_KEY (DoesTheDogDie.com, free plan). The website's
// addresses allowed to call this are listed in ../_lib/site.ts.
// Deployed with verify_jwt off: Supabase's own check doesn't understand the new keys, so this
// function checks the signed-in person itself (auth.getUser below) and refuses everyone else.
//
//   POST { "search": "dune" }   -> { results: [{ tmdbId, title, year, posterPath }] }
//   POST { "tmdbId": 438631 }   -> { movie, details, posterPath } and saves them to movies/details
//   POST { "posters": [{ id, title, year }] }  (up to 20) -> { posters: { id: path or null }, tmdbIds: { id: number } },
//        saved to the posters table so each movie is only ever looked up once, for everyone
//   POST { "triggers": "heat-1995" } -> { found, dtddId, topics: [{ name, yes, no }] }: trigger
//        warnings from DoesTheDogDie.com, saved in the triggers table for TRIGGER_DAYS
//   POST { "watch": "heat-1995" } -> { watch: { link, stream, free, buy } } or { watch: null }: the
//        services showing the movie in the US, from TMDB (their list comes from JustWatch).
//        Read fresh each time and saved nowhere: it's about the movie, never about who asked.
//   POST { "deleteAccount": true } -> deletes the signed-in person's account. Every table
//        points at the account with "on delete cascade", so all their data goes with it.
//        Only within 10 minutes of really signing in; otherwise { again: true } (NOD-487).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { tmdb } from "../_lib/tmdb.ts";
import { SUPABASE_URL, publishableKey, secretKey } from "../_lib/keys.ts";
import { SITE, withSite } from "../_lib/site.ts";
import { fromTmdbMovie, fromTmdbSearch, cleanPosterAsks, posterMatch, posterJobs, fromTmdbWatch } from "../_shared/src/shared/tmdb.js";
import { pickDtddItem, fromDtdd, needsTopicNames } from "../_shared/src/shared/triggers.js";
import { twoStepOk, signedInRecently } from "../_shared/src/shared/two-step.js";
import { lastingLimiter, readJson, DAILY_BUDGET } from "../_shared/src/shared/rate.js";

// Slow down: 300 asks per 5 minutes each (a big Library asks for posters 20 at a time),
// counted in the database so a restart doesn't reset it (rate.js lastingLimiter, 0031).
let server: SupabaseClient | null = null;
const allow = lastingLimiter((name: string, args: Record<string, unknown>) => (server ??= createClient(SUPABASE_URL, secretKey())).rpc(name, args), "movies", 300, 5 * 60_000);
// The biggest ask is 20 posters with their titles: a few KB. Counted in real bytes (rate.js readJson).
const MAX_BODY = 16_000;
// Counts one outside lookup against today's site-wide budget (0023). false = budget spent.
// Before 0023 is applied there is no counter (PostgREST answers PGRST202, "no such function"),
// and the lookup goes ahead as it used to. Any other error counts as "budget spent": a
// counter that can't be read must not mean lookups without end.
async function inBudget(admin: SupabaseClient, kind: "triggers" | "add") {
  const { data, error } = await admin.rpc("spend_budget", { k: kind, cap: DAILY_BUDGET[kind] });
  if (error) return error.code === "PGRST202";
  return data !== false;
}

// DoesTheDogDie's free plan: 5,000 lookups a month, data kept only to make things faster.
// Votes on older movies barely change, so a month is plenty.
const TRIGGER_DAYS = 30;
const MOVIE_ID = /^[a-z0-9][a-z0-9:_-]{0,119}$/;

const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Fixed host and paths only, like tmdb() below. A busy answer (429) is passed on as BUSY.
const BUSY = "busy";
async function dtdd(path: string) {
  const res = await fetch(`https://www.doesthedogdie.com/api/v3${path}`, {
    headers: { Accept: "application/json", "X-API-KEY": Deno.env.get("DTDD_API_KEY") ?? "" },
    redirect: "error",
  });
  if (res.status === 429) throw new Error(BUSY);
  if (!res.ok) throw new Error(`DTDD ${res.status}`);
  return res.json();
}

Deno.serve(async (req) => withSite(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const asUser = createClient(SUPABASE_URL, publishableKey(), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: auth } = await asUser.auth.getUser();
  if (!auth?.user) return reply(401, { error: "Sign in first." });
  // 2FA on and the code not typed: refused here too, like the database does (NOD-470).
  if (!twoStepOk(auth.user, req.headers.get("Authorization"))) return reply(403, { error: "Type your 2FA code first." });

  let body: { search?: unknown; tmdbId?: unknown; posters?: unknown; deleteAccount?: unknown; triggers?: unknown; watch?: unknown };
  try { body = await readJson(req, MAX_BODY); }
  catch (e) { return (e as { status?: number })?.status === 413 ? reply(413, { error: "Too big" }) : reply(400, { error: "Bad request" }); }
  // Slow down lookups only. Deleting your account (that ask alone, nothing tacked on) is never held up by it.
  const justDeleting = body?.deleteAccount === true && Object.keys(body).length === 1;
  if (!justDeleting && !(await allow(auth.user.id))) return reply(429, { error: "Slow down a little. Try again in a few minutes." });

  if (typeof body.triggers === "string") {
    const id = body.triggers;
    if (!MOVIE_ID.test(id)) return reply(400, { error: "Bad request" });
    const admin = createClient(SUPABASE_URL, secretKey());
    const { data: saved } = await admin.from("triggers").select("doc, fetched_at").eq("movie_id", id).maybeSingle();
    if (saved && Date.now() - Date.parse(saved.fetched_at) < TRIGGER_DAYS * 864e5) return reply(200, saved.doc);
    if (!Deno.env.get("DTDD_API_KEY")) return reply(503, { error: "Triggers aren't switched on yet." });
    // The movie's TMDB number: built-in movies have it in posters, added ones in their own record.
    const { data: p } = await admin.from("posters").select("tmdb_id").eq("movie_id", id).maybeSingle();
    let tmdbId = p?.tmdb_id;
    if (!Number.isInteger(tmdbId)) {
      const { data: m } = await admin.from("movies").select("doc").eq("id", id).maybeSingle();
      tmdbId = m?.doc?.tmdbId;
    }
    try {
      let doc: unknown = { found: false, dtddId: null, topics: [] };
      // DoesTheDogDie's free plan is 5,000 a month for the whole site (see rate.js). One
      // movie can take up to 3 asks, so every ask is counted, not every movie.
      const ask = async (path: string) => {
        if (!(await inBudget(admin, "triggers"))) throw new Error(BUSY);
        return dtdd(path);
      };
      if (Number.isInteger(tmdbId)) {
        const dtddId = pickDtddItem(await ask(`/items?tmdb=${tmdbId}`), tmdbId);
        if (dtddId) {
          const detail = await ask(`/items/${dtddId}`);
          doc = fromDtdd(detail, dtddId, needsTopicNames(detail) ? await ask("/topics") : []);
        }
      }
      const up = await admin.from("triggers").upsert({ movie_id: id, doc, fetched_at: new Date().toISOString() }, { onConflict: "movie_id" });
      if (up.error) throw up.error;
      return reply(200, doc);
    } catch (e) {
      if (saved) return reply(200, saved.doc); // older answer beats none
      return (e as Error)?.message === BUSY
        ? reply(429, { error: "Triggers are taking a break. Try again in a minute." })
        : reply(502, { error: "Triggers aren't reachable right now." });
    }
  }

  if (typeof body.watch === "string") {
    const id = body.watch;
    if (!MOVIE_ID.test(id)) return reply(400, { error: "Bad request" });
    const admin = createClient(SUPABASE_URL, secretKey());
    // The movie's TMDB number: built-in movies have it in posters, added ones in their own record.
    const { data: p } = await admin.from("posters").select("tmdb_id").eq("movie_id", id).maybeSingle();
    let tmdbId = p?.tmdb_id;
    if (!Number.isInteger(tmdbId)) {
      const { data: m } = await admin.from("movies").select("doc").eq("id", id).maybeSingle();
      tmdbId = m?.doc?.tmdbId;
    }
    if (!Number.isInteger(tmdbId)) return reply(200, { watch: null });
    try {
      return reply(200, { watch: fromTmdbWatch(await tmdb(`/movie/${tmdbId}/watch/providers`, {}), "US") });
    } catch {
      return reply(502, { error: "Where to watch isn't reachable right now." });
    }
  }

  if (body.deleteAccount === true) {
    // Sign in again first: a phone left signed in, or a stolen token, can't wipe the account.
    if (!signedInRecently(req.headers.get("Authorization"))) return reply(401, { error: "Sign in again first.", again: true });
    const admin = createClient(SUPABASE_URL, secretKey());
    const { error } = await admin.auth.admin.deleteUser(auth.user.id);
    return error ? reply(500, { error: "Couldn't delete your account. Try again." }) : reply(200, { deleted: true });
  }

  try {
    if (Array.isArray(body.posters)) {
      const asks = cleanPosterAsks(body.posters);
      const admin = createClient(SUPABASE_URL, secretKey());
      // Skip ones already looked up (by anyone), so repeat asks cost TMDB nothing.
      const { data: known } = await admin.from("posters").select("movie_id, path, tmdb_id").in("movie_id", asks.map((a) => a.id));
      const out: Record<string, string | null> = Object.fromEntries((known ?? []).map((r) => [r.movie_id, r.path]));
      const ids: Record<string, number> = Object.fromEntries((known ?? []).filter((r) => r.tmdb_id).map((r) => [r.movie_id, r.tmdb_id]));
      // Only movies someone really added get looked up, and by the title SAVED for them,
      // never the title the page sends (NOD-470). Built-in movies get theirs from catalog-fill.
      //
      // If you do this: search TMDB with the page's own title again
      // Then this happens: anyone signed in can ask for "heat-1995" with another film's
      // title, and that wrong poster is saved for everyone, for good.
      const missing = asks.filter((a) => !(a.id in out));
      const { data: added } = missing.length
        ? await admin.from("movies").select("id, doc").in("id", missing.map((a) => a.id))
        : { data: [] };
      const todo = posterJobs(missing, added ?? []);
      for (const a of missing) if (!todo.some((t) => t.id === a.id)) out[a.id] = null; // not a movie here: answered, not saved
      await Promise.all(todo.map(async (a) => {
        if (a.posterPath !== undefined) { out[a.id] = a.posterPath; if (a.tmdbId) ids[a.id] = a.tmdbId; return; }
        const raw = await tmdb("/search/movie", { query: a.title, include_adult: "false", ...(a.year ? { year: String(a.year) } : {}) });
        const match = posterMatch(raw, a.year);
        out[a.id] = match?.posterPath ?? null;
        if (match?.tmdbId) ids[a.id] = match.tmdbId;
      }));
      if (todo.length) {
        const rows = todo.map((a) => ({ movie_id: a.id, path: out[a.id], tmdb_id: ids[a.id] ?? null }));
        const saved = await admin.from("posters").upsert(rows, { onConflict: "movie_id", ignoreDuplicates: true });
        if (saved.error) throw saved.error;
      }
      return reply(200, { posters: out, tmdbIds: ids });
    }
    if (typeof body.search === "string" && body.search.trim()) {
      const raw = await tmdb("/search/movie", { query: body.search.slice(0, 100), include_adult: "false" });
      return reply(200, { results: fromTmdbSearch(raw) });
    }
    if (Number.isInteger(body.tmdbId) && (body.tmdbId as number) > 0) {
      const raw = await tmdb(`/movie/${body.tmdbId}`, { append_to_response: "credits,videos" });
      const out = fromTmdbMovie(raw);
      if (!out) return reply(404, { error: "Not found" });
      const admin = createClient(SUPABASE_URL, secretKey());
      // A movie we already hold costs nothing. A new one counts against today's budget.
      const { data: held } = await admin.from("movies").select("id").eq("id", out.movie.id).maybeSingle();
      if (!held && !(await inBudget(admin, "add"))) return reply(429, { error: "Too many new movies were added today. Try again tomorrow." });
      const doc = { ...out.movie, posterPath: out.posterPath, tmdbId: out.tmdbId };
      const saved = await admin.from("movies").upsert({ id: out.movie.id, doc }, { onConflict: "id", ignoreDuplicates: true });
      if (saved.error) throw saved.error;
      if (out.details) {
        const more = await admin.from("details").upsert({ movie_id: out.movie.id, doc: out.details }, { onConflict: "movie_id", ignoreDuplicates: true });
        if (more.error) throw more.error;
      }
      return reply(200, out);
    }
    return reply(400, { error: "Send search or tmdbId." });
  } catch {
    return reply(502, { error: "Movie info isn't reachable right now." });
  }
}
