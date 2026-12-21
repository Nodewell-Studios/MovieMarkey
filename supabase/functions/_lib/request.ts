// The opening every server function shares: the browser's permission slip (CORS), the way it
// answers, who is calling (signed in, and the 2FA code typed if it's on), and reading the body.
// movies, push and tv all use it, so a fix here reaches all three doors at once.
// Secrets: none. The keys it uses come from ./keys.ts.
//
// If you do this: take the twoStepOk line out of whoIsCalling
// Then this happens: someone who turned 2FA on but hasn't typed the code can use every
// function that asks who is calling (movies, push, linking a TV).
import { createClient, type User } from "@supabase/supabase-js";
import { SUPABASE_URL, publishableKey } from "./keys.ts";
import { SITE } from "./site.ts";
import { twoStepOk } from "../_shared/src/shared/two-step.js";
import { readJson } from "../_shared/src/shared/rate.js";

export const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// The browser's "may I?" (OPTIONS) is answered; anything but POST is refused. null = go on.
export function openRequest(req: Request): Response | null {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  return null;
}

// Who is calling: signed in (auth.getUser), and the 2FA code typed if they turned 2FA on
// (the database refuses the same way, NOD-470). No one signed in: 401. 2FA not typed: 403.
export async function whoIsCalling(req: Request): Promise<{ user: User } | { refused: Response }> {
  const asUser = createClient(SUPABASE_URL, publishableKey(), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data } = await asUser.auth.getUser();
  if (!data?.user) return { refused: reply(401, { error: "Sign in first." }) };
  if (!twoStepOk(data.user, req.headers.get("Authorization"))) return { refused: reply(403, { error: "Type your 2FA code first." }) };
  return { user: data.user };
}

// The JSON body, counted in real bytes, not the sender's Content-Length (rate.js readJson,
// NOD-487). Too big: 413. Not JSON: 400.
export async function readBody<T>(req: Request, max: number): Promise<{ body: T } | { refused: Response }> {
  try { return { body: await readJson(req, max) as T }; }
  catch (e) { return { refused: (e as { status?: number })?.status === 413 ? reply(413, { error: "Too big" }) : reply(400, { error: "Bad request" }) }; }
}
