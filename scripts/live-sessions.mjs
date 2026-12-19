// Live check, part 1 of 2 (NOD-553, STANDARDS Tests 14): signs in the two test accounts.
// Runs in the "Live check" workflow (.github/workflows/live-check.yml). Part 2 is
// scripts/live-check.mjs, which uses these sign-ins to try the core actions on the live database.
//
// Why a key: the website only signs in with Google, and email sign-in is off in Supabase, so a
// robot can't type a password. This uses the Supabase secret key (GitHub secret LIVE_TEST_KEY)
// for exactly two things per account: make the account if it isn't there yet, and make a
// one-time sign-in link that is never emailed. The link is traded for a normal sign-in, and
// everything after that runs AS the test account, through the same database rules as anyone.
//
// The test accounts: live-test-a and live-test-b @moviemarkey.com. Nobody can receive mail
// there, they have no Google account, nobody can find them by name (findable is off unless
// turned on) and only friends see them (profile_visibility starts at "friends").
//
// If you do this: import any npm package here
// Then this happens: that package's code runs in the one step that holds the secret key. This
// file only uses what comes with Node, and the workflow runs it before `npm ci`.
//
// If you do this: print a sign-in, or write it anywhere but LIVE_SESSIONS_FILE
// Then this happens: anyone reading the workflow's log could act as a test account for an hour.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../src/shared/config.js";

export const ACCOUNTS = [
  { key: "a", email: "live-test-a@moviemarkey.com", name: "Live test A" },
  { key: "b", email: "live-test-b@moviemarkey.com", name: "Live test B" },
];

async function ask(fetchFn, path, key, body) {
  const res = await fetchFn(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    redirect: "error",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  let json = {};
  try {
    json = await res.json();
  } catch { /* no body */ }
  return { ok: res.ok, status: res.status, json };
}

// One account, signed in. Returns { id, access_token, refresh_token }.
export async function signIn(account, secretKey, fetchFn = globalThis.fetch) {
  // 1. Make the account. "Already there" is fine: that's every run after the first.
  const made = await ask(fetchFn, "admin/users", secretKey, { email: account.email, email_confirm: true, user_metadata: { full_name: account.name } });
  if (!made.ok && made.json.error_code !== "email_exists") throw new Error(`Supabase said ${made.status} when making ${account.name}`);
  // 2. A one-time sign-in link, made but never sent.
  const link = await ask(fetchFn, "admin/generate_link", secretKey, { type: "magiclink", email: account.email });
  const tokenHash = link.json.hashed_token ?? link.json.properties?.hashed_token;
  if (!link.ok || !tokenHash) throw new Error(`Supabase said ${link.status} when making ${account.name}'s sign-in link`);
  // 3. Trade the link for a sign-in, with the website's own public key (no secret from here on).
  const session = await ask(fetchFn, "verify", SUPABASE_PUBLISHABLE_KEY, { type: "magiclink", token_hash: tokenHash });
  const { access_token: access, refresh_token: refresh, user } = session.json;
  if (!session.ok || !access || !refresh || !user?.id) throw new Error(`Supabase said ${session.status} when signing in ${account.name}`);
  return { id: user.id, access_token: access, refresh_token: refresh };
}

// Both accounts. `say` gets GitHub's ::add-mask:: lines, so the sign-ins never show in a log.
export async function signInBoth(secretKey, fetchFn = globalThis.fetch, say = console.log) {
  const out = {};
  for (const account of ACCOUNTS) {
    const s = await signIn(account, secretKey, fetchFn);
    say(`::add-mask::${s.access_token}`);
    say(`::add-mask::${s.refresh_token}`);
    out[account.key] = s;
  }
  return out;
}

async function main() {
  const secretKey = process.env.LIVE_TEST_KEY;
  if (!secretKey) {
    console.log("::warning::The live check is off: the LIVE_TEST_KEY secret isn't saved in GitHub yet.");
    writeFileSync(process.env.GITHUB_OUTPUT || "/dev/null", "ready=false\n", { flag: "a" });
    return;
  }
  const sessions = await signInBoth(secretKey);
  writeFileSync(process.env.LIVE_SESSIONS_FILE, JSON.stringify(sessions), { mode: 0o600 });
  writeFileSync(process.env.GITHUB_OUTPUT || "/dev/null", "ready=true\n", { flag: "a" });
  console.log("Both test accounts are signed in.");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
