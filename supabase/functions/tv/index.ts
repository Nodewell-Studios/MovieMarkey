// v2 server function: the MovieMarkey TV app (Roku). Deployed WITHOUT Supabase's sign-in check
// (verify_jwt off), because a TV can't sign in with Google. Instead:
//
//   1. The TV asks for a code            { action: "start" }               -> { code, secret }
//   2. You type the code on the website  { action: "claim", code }         (signed in; website only)
//   3. The TV keeps asking               { action: "poll", code, secret }  -> { status: "linked", token }
//   4. The TV uses its token             { action: "home" | "library" | "search" | "taste" | "friends"
//                                          | "movie" | "mark", token, ... }
//
// The token is the TV's key to YOUR movies only. The database keeps just a hash of it, so a
// leak of the table can't be used to pretend to be a TV. Unlink every TV from the website
// ({ action: "unlink" }) and the old tokens stop working.
//
// The movie list isn't packed in here (it's 2 MB): the function reads catalog.json from the
// website once and keeps it. The picking logic is src/tv/tv-home.js, bundled into logic.js
// by `npm run v2:shared`. Don't edit logic.js by hand.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, publishableKey, secretKey } from "../_lib/keys.ts";
import { SITE, withSite } from "../_lib/site.ts";
import { twoStepOk } from "../_shared/src/v2/two-step.js";
import { lastingLimiter, clientAddress, readJson } from "../_shared/src/v2/rate.js";
import { tvHome, tvLibrary, tvSearch, tvTaste, tvFriends, markFromTv, makeCode, cleanCode } from "./logic.js";

const CATALOG_URL = Deno.env.get("TV_CATALOG_URL") ?? "https://moviemarkey.com/catalog.json";
const CODE_MINUTES = 15;
// A TV that hasn't been opened for this long is unlinked by itself (NOD-470). Link it
// again with a new code. If you do this: take the check out of tvOwner
// Then this happens: a TV you sold or gave away years ago can still read your movies.
const TV_IDLE_DAYS = 90;
// "Give me a code" is open to anyone (a TV can't sign in), so it gets two brakes:
// 10 codes per 10 minutes from one internet address, and 2,000 codes waiting at once.
// The address is the one Supabase's front door saw (rate.js clientAddress), not one the
// sender wrote, and the 10 are counted in the database (0031), so a restart doesn't reset
// them. Codes last 15 minutes, so one address holds at most 20 at once, nowhere near
// 2,000: one person can't fill the waiting list and lock every other TV out (NOD-487). It
// would take about 100 addresses working together; codes run out after 15 minutes anyway.
const startOk = lastingLimiter((name: string, args: Record<string, unknown>) => admin().rpc(name, args), "tv-start", 10, 10 * 60_000);
const CODES_WAITING_MAX = 2000;
// Every other ask gets a brake too, counted the same way (Security 7):
//   typing a code on the website: 10 tries per 10 minutes each, so codes can't be guessed
//   a TV waiting to be linked: 400 asks per 10 minutes from one internet address
//   a linked TV, or the website's TV settings: 300 asks per 5 minutes per person
//
// If you do this: take claimOk out
// Then this happens: someone signed in can try link codes as fast as they like until one
// fits, and a stranger's TV then shows the guesser's movies.
const claimOk = lastingLimiter((name, args) => admin().rpc(name, args), "tv-claim", 10, 10 * 60_000);
const pollOk = lastingLimiter((name, args) => admin().rpc(name, args), "tv-poll", 400, 10 * 60_000);
const useOk = lastingLimiter((name, args) => admin().rpc(name, args), "tv-use", 300, 5 * 60_000);
const SLOW = { error: "Slow down a little. Try again in a few minutes." };
const ID = /^[a-z0-9][a-z0-9:_-]{0,119}$/;

const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
async function sha256(text: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

// The built-in movies, read once per server instance.
let catalog: Promise<Record<string, unknown>[]> | null = null;
function builtIn() {
  catalog ??= fetch(CATALOG_URL).then((r) => {
    if (!r.ok) throw new Error(`catalog ${r.status}`);
    return r.json();
  }).catch((e) => { catalog = null; throw e; });
  return catalog;
}

const admin = () => createClient(SUPABASE_URL, secretKey(), { auth: { persistSession: false } });

// Who owns this TV token. Also notes when the TV was last used.
async function tvOwner(db: ReturnType<typeof admin>, token: unknown) {
  if (typeof token !== "string" || token.length !== 64) return null;
  const hash = await sha256(token);
  const { data } = await db.from("tv_devices").select("user_id, created_at, last_seen").eq("token_hash", hash).maybeSingle();
  if (!data) return null;
  const used = Date.parse(data.last_seen ?? data.created_at);
  if (Number.isFinite(used) && Date.now() - used > TV_IDLE_DAYS * 86400000) {
    await db.from("tv_devices").delete().eq("token_hash", hash);
    return null;
  }
  await db.from("tv_devices").update({ last_seen: new Date().toISOString() }).eq("token_hash", hash);
  return data.user_id as string;
}

// The signed-in person on the website (for claim, devices, unlink).
async function siteUser(req: Request) {
  const asUser = createClient(SUPABASE_URL, publishableKey(), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data } = await asUser.auth.getUser();
  // 2FA on and the code not typed: no linking a TV, which would hand out the account's movies (NOD-470).
  if (!twoStepOk(data?.user, req.headers.get("Authorization"))) return null;
  return data?.user?.id ?? null;
}

// A query that can be read a page at a time (the web API sends at most 1,000 rows at once).
type Pages<T> = { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: unknown }> };
async function allRows<T>(q: () => Pages<T>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

// Everything a TV screen needs about you: every movie, your record, your friends (accepted
// only, like the website) and recommendations friends sent you.
async function load(db: ReturnType<typeof admin>, userId: string) {
  const [cat, added, meRow, links, inbox] = await Promise.all([
    builtIn(),
    allRows(() => db.from("movies").select("doc").order("id")),
    db.from("people").select("doc").eq("id", userId).maybeSingle(),
    db.from("friendships").select("requester, addressee").eq("status", "accepted").or(`requester.eq.${userId},addressee.eq.${userId}`),
    db.from("recs").select("id, from_id, movie_id, at").eq("to_id", userId).order("at", { ascending: false }).limit(50),
  ]);
  const ids = new Set(cat.map((m) => m.id));
  const catalog = [...cat, ...added.map((r) => r.doc).filter((m) => m?.id && !ids.has(m.id))];
  const friendIds = (links.data ?? []).map((l) => (l.requester === userId ? l.addressee : l.requester));
  const [docs, names] = friendIds.length
    ? await Promise.all([
      db.from("people").select("id, doc").in("id", friendIds),
      db.from("profiles").select("id, display_name").in("id", friendIds),
    ])
    : [{ data: [] }, { data: [] }];
  const nameOf = new Map((names.data ?? []).map((p) => [p.id, (p.display_name || "A friend").split(" ")[0]]));
  const friends = (docs.data ?? []).map((p) => ({ id: p.id, name: nameOf.get(p.id), doc: p.doc }));
  const box = (inbox.data ?? []).filter((r) => friendIds.includes(r.from_id)).map((r) => ({ id: r.id, from: r.from_id, movieId: r.movie_id, at: r.at }));
  return { catalog, me: meRow.data?.doc ?? {}, friends, inbox: box };
}

// Adds real posters (where the site already has them) to every movie in an answer. A TV shows
// the title on a coloured card otherwise.
type Card = { id: string; title: string; poster?: string };
async function withPosters<T>(db: ReturnType<typeof admin>, out: T) {
  const movies: Card[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.id === "string" && typeof o.title === "string") movies.push(o as Card);
      Object.values(o).forEach(walk);
    }
  };
  walk(out);
  const ids = [...new Set(movies.map((m) => m.id))];
  const art = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await db.from("posters").select("movie_id, path").in("movie_id", ids.slice(i, i + 150));
    for (const p of data ?? []) if (p.path) art.set(p.movie_id, p.path);
  }
  for (const m of movies) m.poster = art.has(m.id) ? `https://image.tmdb.org/t/p/w342${art.get(m.id)}` : "";
  return out;
}

Deno.serve(async (req) => withSite(req, await handle(req)));

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  let body: Record<string, unknown>; // what the TV sent: every field is checked before it is used
  // Counted in real bytes, not the sender's Content-Length (rate.js readJson, NOD-487).
  try { body = await readJson(req, 5_000); }
  catch (e) { return (e as { status?: number })?.status === 413 ? reply(413, { error: "Too big" }) : reply(400, { error: "Bad request" }); }
  const db = admin();
  try {
    switch (body?.action) {
      // ---- the TV, before it's linked ----
      case "start": {
        if (!(await startOk(clientAddress(req.headers)))) return reply(429, { error: "Try again in a few minutes" });
        await db.from("tv_links").delete().lt("created_at", new Date(Date.now() - CODE_MINUTES * 60_000).toISOString());
        const { count, error: countError } = await db.from("tv_links").select("code", { count: "exact", head: true });
        // Can't count: say no, so a database hiccup never switches the cap off.
        if (countError || (count ?? 0) >= CODES_WAITING_MAX) return reply(503, { error: "Try again" });
        const secret = hex(random(32));
        for (let tries = 0; tries < 5; tries++) {
          const code = makeCode(random(6));
          const { error } = await db.from("tv_links").insert({ code, secret_hash: await sha256(secret) });
          if (!error) return reply(200, { code, secret, minutes: CODE_MINUTES });
        }
        return reply(503, { error: "Try again" });
      }
      case "poll": {
        if (!(await pollOk(clientAddress(req.headers)))) return reply(429, SLOW);
        const code = cleanCode(body.code);
        if (typeof body.secret !== "string") return reply(400, { error: "Bad request" });
        const { data: link } = await db.from("tv_links").select("*").eq("code", code).maybeSingle();
        if (!link || link.secret_hash !== await sha256(body.secret)) return reply(404, { status: "expired" });
        if (Date.parse(link.created_at) < Date.now() - CODE_MINUTES * 60_000) {
          await db.from("tv_links").delete().eq("code", code);
          return reply(410, { status: "expired" });
        }
        if (!link.user_id) return reply(200, { status: "waiting" });
        const token = hex(random(32));
        await db.from("tv_devices").insert({ token_hash: await sha256(token), user_id: link.user_id });
        await db.from("tv_links").delete().eq("code", code);
        return reply(200, { status: "linked", token });
      }

      // ---- the website, signed in ----
      case "claim": {
        const userId = await siteUser(req);
        if (!userId) return reply(401, { error: "Sign in first." });
        if (!(await claimOk(userId))) return reply(429, SLOW);
        const code = cleanCode(body.code);
        if (code.length !== 6) return reply(400, { error: "Codes are 6 letters and numbers." });
        const { data } = await db.from("tv_links").update({ user_id: userId })
          .eq("code", code).is("user_id", null)
          .gte("created_at", new Date(Date.now() - CODE_MINUTES * 60_000).toISOString())
          .select("code");
        if (!data?.length) return reply(404, { error: "That code didn't work. Check the TV, or restart the app for a new one." });
        return reply(200, { ok: true });
      }
      case "devices": {
        const userId = await siteUser(req);
        if (!userId) return reply(401, { error: "Sign in first." });
        if (!(await useOk(userId))) return reply(429, SLOW);
        // The dates are for "Copy my data". The scrambled key never leaves the server.
        const { data, error } = await db.from("tv_devices").select("created_at, last_seen").eq("user_id", userId).order("created_at");
        // Saying "0 TVs" when the read failed would make the copy quietly wrong.
        if (error) return reply(500, { error: "Couldn't read your TVs. Try again in a minute." });
        const tvs = (data ?? []).map((d) => ({ linkedAt: d.created_at, lastOpened: d.last_seen }));
        return reply(200, { count: tvs.length, tvs });
      }
      case "unlink": {
        const userId = await siteUser(req);
        if (!userId) return reply(401, { error: "Sign in first." });
        if (!(await useOk(userId))) return reply(429, SLOW);
        await db.from("tv_devices").delete().eq("user_id", userId);
        return reply(200, { ok: true });
      }

      // ---- the TV, linked ----
      case "home":
      case "library":
      case "search":
      case "taste":
      case "friends":
      case "movie":
      case "mark": {
        const userId = await tvOwner(db, body.token);
        if (!userId) return reply(401, { error: "unlinked" });
        if (!(await useOk(userId))) return reply(429, SLOW);
        // logic.js is minified JavaScript, so TypeScript guesses what home and friends take from
        // their defaults (no friends reads as "a list of nothing"): they're told it here.
        const screens: Record<string, (d: Awaited<ReturnType<typeof load>>) => unknown> = {
          home: (d) => tvHome(d as Parameters<typeof tvHome>[0]),
          library: (d) => tvLibrary(d),
          search: (d) => tvSearch({ ...d, q: String(body.q ?? "").slice(0, 60) }),
          taste: (d) => tvTaste(d),
          friends: (d) => tvFriends(d as Parameters<typeof tvFriends>[0]),
        };
        const screen = screens[body.action as string];
        if (screen) return reply(200, await withPosters(db, screen(await load(db, userId))));
        const id = String(body.id ?? "");
        if (!ID.test(id)) return reply(400, { error: "Bad movie" });
        if (body.action === "movie") {
          const [{ data: d }, { data: me }] = await Promise.all([
            db.from("details").select("doc").eq("movie_id", id).maybeSingle(),
            db.from("people").select("doc").eq("id", userId).maybeSingle(),
          ]);
          const overview = typeof d?.doc?.overview === "string" ? d.doc.overview.slice(0, 600) : "";
          return reply(200, { overview, status: me?.doc?.entries?.[id]?.s ?? "" });
        }
        const { data: row } = await db.from("people").select("doc").eq("id", userId).maybeSingle();
        const doc = row?.doc ?? {};
        const next = markFromTv(doc.entries, id, body.on !== false);
        if (next) {
          const { error } = await db.from("people").update({ doc: { ...doc, entries: next }, updated_at: new Date().toISOString() }).eq("id", userId);
          if (error) throw error;
        }
        return reply(200, { ok: true, status: next ? (body.on !== false ? "want" : "") : (doc.entries?.[id]?.s ?? "") });
      }
      default:
        return reply(400, { error: "Unknown action" });
    }
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Something went wrong. Try again in a minute." });
  }
}
