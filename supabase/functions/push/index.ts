// Server function: phone pop-ups (web push, NOD-467).
// Deploy with: npm run functions:shared && supabase functions deploy push
// The server's key pair: the VAPID_KEYS secret if one is set, otherwise the one saved in
// the push_keys table (0020), which this function makes itself the first time it runs.
// Never in the repo.
//
// If you do this: make a new key pair after people have turned pop-ups on
// Then this happens: every device that turned them on stops getting them until it's
// turned off and on again (the push services only accept the key it signed up with).
//
//   POST { key: true }   -> { key }   the public half, so a device can sign up
//   POST { kind, ... }   -> { sent }  "I just did this": check it, then pop up for friends
// The checking and wording live in src/shared/push-server.js (tested in tests/server/push.test.js).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as webpush from "@negrel/webpush";
import { SUPABASE_URL, publishableKey, secretKey } from "../_lib/keys.ts";
import { SITE, withSite } from "../_lib/site.ts";
import { checkAsk, plan, deliver } from "../_shared/src/shared/push-server.js";
import { twoStepOk } from "../_shared/src/shared/two-step.js";
import { lastingLimiter, readJson } from "../_shared/src/shared/rate.js";

// Slow down: 60 asks per 5 minutes each, counted in the database so a restart doesn't reset it
// (rate.js lastingLimiter, 0031). One tap on the site is one ask, so nobody real gets near it.
//
// If you do this: take this limiter out
// Then this happens: one signed-in person with a loop can make this function read the
// database thousands of times a minute, on MovieMarkey's free allowance.
let limiterDb: SupabaseClient | null = null;
const allow = lastingLimiter((name: string, args: Record<string, unknown>) => (limiterDb ??= createClient(SUPABASE_URL, secretKey())).rpc(name, args), "push", 60, 5 * 60_000);

const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// The key pair, read once per start-up. No pair at all (no table yet): pop-ups are off,
// and the site hides the button.
let server: Promise<{ app: webpush.ApplicationServer; publicKey: string } | null> | null = null;
async function savedKeys(): Promise<webpush.ExportedVapidKeys | null> {
  const env = Deno.env.get("VAPID_KEYS");
  if (env) return JSON.parse(env);
  const admin = createClient(SUPABASE_URL, secretKey());
  const found = await admin.from("push_keys").select("keys").eq("id", 1).maybeSingle();
  if (found.error) return null; // no table yet
  if (found.data?.keys) return found.data.keys as webpush.ExportedVapidKeys;
  // First run: make a pair and save it. If two start-ups race, the first one saved wins.
  const made = await webpush.exportVapidKeys(await webpush.generateVapidKeys({ extractable: true }));
  await admin.from("push_keys").insert({ id: 1, keys: made });
  const again = await admin.from("push_keys").select("keys").eq("id", 1).maybeSingle();
  return (again.data?.keys as webpush.ExportedVapidKeys) ?? null;
}
function appServer() {
  server ??= (async () => {
    const raw = await savedKeys().catch(() => null);
    if (!raw) { server = null; return null; } // try again on the next ask
    const keys = await webpush.importVapidKeys(raw, { extractable: false });
    const app = await webpush.ApplicationServer.new({ contactInformation: `${SITE}/privacy.html`, vapidKeys: keys });
    return { app, publicKey: await webpush.exportApplicationServerKey(keys) };
  })();
  return server;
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
  if (!twoStepOk(auth.user, req.headers.get("Authorization"))) return reply(403, { error: "Type your 2FA code first." });

  let body: Record<string, unknown>;
  // Counted in real bytes, not the sender's Content-Length (rate.js readJson, NOD-487).
  try { body = await readJson(req, 4_000); }
  catch (e) { return (e as { status?: number })?.status === 413 ? reply(413, { error: "Too big" }) : reply(400, { error: "Bad request" }); }
  if (!(await allow(auth.user.id))) return reply(429, { error: "Slow down a little. Try again in a few minutes." });
  const srv = await appServer();
  if (body?.key === true) return srv ? reply(200, { key: srv.publicKey }) : reply(503, { error: "Pop-ups aren't set up yet." });
  if (!srv) return reply(200, { sent: 0 });
  const ask = checkAsk(body);
  if (!ask) return reply(400, { error: "Bad request" });

  const admin = createClient(SUPABASE_URL, secretKey());
  const one = async (q: PromiseLike<{ data: unknown }>) => (await q).data as Record<string, unknown> | null;
  const ms = (t: unknown) => (typeof t === "string" ? Date.parse(t) : Number(t));
  const db = {
    name: async (id: string) => (await one(admin.from("profiles").select("display_name").eq("id", id).maybeSingle()))?.display_name ?? "",
    friendship: async (a: string, b: string) => {
      const f = await one(admin.from("friendships").select("status, created_at").eq("requester", a).eq("addressee", b).maybeSingle());
      return f ? { status: f.status, at: ms(f.created_at) } : null;
    },
    // Accepted friends of one person, either way round.
    friends: async (id: string) =>
      ((await admin.from("friendships").select("requester, addressee").eq("status", "accepted").or(`requester.eq.${id},addressee.eq.${id}`).limit(1000)).data ?? [])
        .map((l) => (l.requester === id ? l.addressee : l.requester)),
    latestRec: async (from: string, to: string, movieId: string) => {
      const r = await one(admin.from("recs").select("id, note, at").eq("from_id", from).eq("to_id", to).eq("movie_id", movieId).order("at", { ascending: false }).limit(1).maybeSingle());
      return r ? { id: r.id, note: r.note, at: Number(r.at) } : null;
    },
    night: async (id: string) => {
      const n = await one(admin.from("movie_nights").select("host_id, created_at").eq("id", id).maybeSingle());
      return n ? { host: n.host_id, createdAt: ms(n.created_at) } : null;
    },
    nightInvited: async (id: string) =>
      ((await admin.from("movie_night_invites").select("person_id").eq("night_id", id).eq("reply", "invited")).data ?? []).map((r) => r.person_id),
    bellOff: async (id: string) => {
      const p = await one(admin.from("people").select("doc").eq("id", id).maybeSingle());
      return (p?.doc as { settings?: { bellOff?: string[] } } | undefined)?.settings?.bellOff ?? [];
    },
    subs: async (id: string) => (await admin.from("push_subs").select("endpoint, p256dh, auth").eq("person_id", id)).data ?? [],
    // Inserts the "already sent" note; false when it was there already.
    claim: async (key: string) => !(await admin.from("push_sent").insert({ key })).error,
    dropSub: async (endpoint: string) => { await admin.from("push_subs").delete().eq("endpoint", endpoint); },
  };

  const send = async (s: { endpoint: string; p256dh: string; auth: string }, msg: unknown) => {
    try {
      await srv.app.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
        .pushTextMessage(JSON.stringify(msg), { ttl: 86400 });
    } catch (e) {
      if (e instanceof webpush.PushMessageError && e.isGone()) throw { gone: true };
      throw e;
    }
  };

  try {
    const sent = await deliver(ask, await plan(ask, auth.user.id, db), db, send);
    // Old "already sent" notes are no use after a month: tidy a few each time.
    await admin.from("push_sent").delete().lt("at", new Date(Date.now() - 30 * 86400000).toISOString());
    return reply(200, { sent });
  } catch (e) {
    console.error(e);
    return reply(500, { error: "Couldn't send." });
  }
}
