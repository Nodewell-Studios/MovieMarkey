// Live check, part 2 of 2 (NOD-553, STANDARDS Tests 14): two test accounts that are friends try
// the core actions on the LIVE database, and each one is checked from the friend's side.
// Part 1 (scripts/live-sessions.mjs) signed them in; this step never sees the secret key.
//
// Why: every other test runs against a pretend database on one account. Reactions went live on
// Dec 16 and every tap was refused (NOD-552), because nothing had ever tried two real friends.
//
// It saves through the website's own database code (src/store/adapters/supabase.js), so a
// change there is tried here too. Friend requests and accepts are the one exception: the site
// only sends those after reading your friend list, so they're sent here with the same queries.
//
// Every run starts by clearing what an earlier run may have left, and clears up again at the end,
// so the accounts hold at most one movie, one review and two reactions between runs.
//
// If you do this: point MOVIE at a movie a real person might mark
// Then this happens: nothing, nobody sees these accounts. But keep it one movie, so a run that
// crashes halfway leaves at most one movie behind, which the next run clears.
//
// If you do this: make a step pass when its read-back finds nothing
// Then this happens: a rule that refuses the save quietly (friend requests only log a warning)
// goes live broken again, which is the whole thing this check is for.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../src/shared/config.js";
import { createSupabaseAdapter } from "../src/store/adapters/supabase.js";

export const MOVIE = "pulp-fiction-1994";
const REVIEW = "Live check: a test account's review. It is deleted again in a minute.";

const why = (e) => e?.message || e?.code || String(e);
export function must(ok, words) {
  if (!ok) throw new Error(words);
}

// Runs the steps in order. A failed step doesn't stop the others, unless it's a `gate` (the rest
// can't work without it). `cleanup` always runs. Returns one line per step: ok true, false, or
// null for skipped.
export async function runSteps(steps, cleanup) {
  const results = [];
  let stopped = false;
  for (const step of steps) {
    if (stopped) {
      results.push({ name: step.name, ok: null, why: "skipped: an earlier step it needs failed" });
      continue;
    }
    try {
      await step.run();
      results.push({ name: step.name, ok: true });
    } catch (e) {
      results.push({ name: step.name, ok: false, why: why(e) });
      if (step.gate) stopped = true;
    }
  }
  try {
    await cleanup();
    results.push({ name: "Clear up", ok: true });
  } catch (e) {
    results.push({ name: "Clear up", ok: false, why: why(e) });
  }
  return results;
}

// The results as a table for the workflow's summary page.
export function report(results) {
  const mark = (r) => (r.ok ? "✅" : r.ok === false ? "❌" : "⏭️");
  const rows = results.map((r) => `| ${mark(r)} | ${r.name} | ${r.ok ? "" : r.why} |`);
  const bad = results.filter((r) => r.ok === false).length;
  const head = bad ? `**${bad} core action${bad > 1 ? "s" : ""} broken on the live site.**` : "**Every core action works on the live site.**";
  return [head, "", "| | Step | What went wrong |", "|---|---|---|", ...rows, ""].join("\n");
}

async function account(session) {
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  if (error) throw new Error(`a test account couldn't sign in: ${error.message}`);
  const db = createSupabaseAdapter(client);
  const { meId } = await db.connect();
  return { client, db, id: meId };
}

// One movie entry, saved the way the site saves a tap: only the change, through patch_me.
// friends: [] is safe: this adapter never read the friend list, so it has nothing to remove.
const saveEntry = (who, entry) => who.db.saveMe(who.id, { friends: [], settings: {} }, { entries: { [MOVIE]: entry } });

async function friendRow(who, requester, addressee) {
  const { data, error } = await who.client.from("friendships").select("status").eq("requester", requester).eq("addressee", addressee).maybeSingle();
  must(!error, `couldn't read the friend list: ${error?.message}`);
  return data;
}
async function entryOf(reader, owner) {
  const { data, error } = await reader.client.from("people").select("doc").eq("id", owner.id).maybeSingle();
  must(!error, `couldn't read the friend's record: ${error?.message}`);
  return data?.doc?.entries?.[MOVIE] ?? null;
}
async function reviewOf(reader, owner) {
  const { data, error } = await reader.client.from("reviews").select("text").eq("person_id", owner.id).eq("movie_id", MOVIE);
  must(!error, `couldn't read reviews: ${error?.message}`);
  return data || [];
}

// The steps. a is the one who marks and reviews; b is the friend who reads and reacts.
export function coreSteps(a, b) {
  const at = Date.now();
  const reaction = (target) => ({ to: a.id, movieId: MOVIE, target, kind: "popcorn", at });
  return [
    { name: "Send a friend request", gate: true, run: async () => {
      await a.db.saveMe(a.id, { friends: [b.id], settings: {} }, {});
      must((await friendRow(b, a.id, b.id))?.status === "pending", "the friend never got the request");
    } },
    { name: "Accept it (now friends)", gate: true, run: async () => {
      const { error } = await b.client.from("friendships").update({ status: "accepted" }).eq("requester", a.id).eq("addressee", b.id);
      must(!error, `the accept was refused: ${error?.message}`);
      must((await friendRow(a, a.id, b.id))?.status === "accepted", "the request still isn't accepted");
    } },
    { name: "Mark a movie Watched (the friend sees it)", gate: true, run: async () => {
      await saveEntry(a, { s: "watched", r: null, at });
      must((await entryOf(b, a))?.s === "watched", "the friend doesn't see the movie marked Watched");
    } },
    { name: "Rate it 4.5 stars (the friend sees it)", run: async () => {
      await saveEntry(a, { s: "watched", r: 4.5, at });
      must((await entryOf(b, a))?.r === 4.5, "the friend doesn't see the 4.5 stars");
    } },
    { name: "Write a review (the friend reads it, without having watched it)", run: async () => {
      await a.db.saveReview(a.id, MOVIE, { text: REVIEW, at });
      must((await reviewOf(b, a))[0]?.text === REVIEW, "the friend can't read the review");
    } },
    { name: "React to the review (the owner sees it)", run: async () => {
      await b.db.react(b.id, reaction("review"));
      const { data, error } = await a.client.from("reactions").select("kind").eq("from_id", b.id).eq("movie_id", MOVIE).eq("target", "review");
      must(!error && data?.[0]?.kind === "popcorn", "the owner doesn't see the reaction");
    } },
    { name: "React to the mark (the owner sees it)", run: async () => {
      await b.db.react(b.id, reaction("mark"));
      const { data, error } = await a.client.from("reactions").select("kind").eq("from_id", b.id).eq("movie_id", MOVIE).eq("target", "mark");
      must(!error && data?.[0]?.kind === "popcorn", "the owner doesn't see the reaction");
    } },
    { name: "Unfriend (the review and the marks are hidden again)", run: async () => {
      await b.db.unreact(b.id, reaction("review"));
      await b.db.unreact(b.id, reaction("mark"));
      const { error } = await a.client.from("friendships").delete().eq("requester", a.id).eq("addressee", b.id);
      must(!error, `the unfriend was refused: ${error?.message}`);
      must((await reviewOf(b, a)).length === 0, "after unfriending, the review can still be read");
      must((await entryOf(b, a)) === null, "after unfriending, the marks can still be read");
    } },
  ];
}

// Takes everything off both accounts. Run before the steps (a crashed run may have left some)
// and after them. Each part is tried even if one before it failed.
export async function clearBoth(a, b) {
  const jobs = [
    () => b.db.unreact(b.id, { to: a.id, movieId: MOVIE, target: "review" }),
    () => b.db.unreact(b.id, { to: a.id, movieId: MOVIE, target: "mark" }),
    () => a.db.saveReview(a.id, MOVIE, null),
    () => saveEntry(a, null),
    () => a.client.from("friendships").delete().eq("requester", a.id).eq("addressee", b.id).then((r) => must(!r.error, r.error?.message)),
    () => b.client.from("friendships").delete().eq("requester", b.id).eq("addressee", a.id).then((r) => must(!r.error, r.error?.message)),
  ];
  const problems = [];
  for (const job of jobs) {
    try {
      await job();
    } catch (e) {
      problems.push(why(e));
    }
  }
  must(!problems.length, `some of it stayed: ${problems.join("; ")}`);
}

async function main() {
  const file = process.env.LIVE_SESSIONS_FILE;
  const sessions = JSON.parse(readFileSync(file, "utf8"));
  rmSync(file);
  const [a, b] = await Promise.all([account(sessions.a), account(sessions.b)]);
  const results = await runSteps([{ name: "Start clean", gate: true, run: () => clearBoth(a, b) }, ...coreSteps(a, b)], () => clearBoth(a, b));
  const text = report(results);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
  if (results.some((r) => r.ok === false)) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().then(() => process.exit(0), (e) => {
    console.error(why(e));
    process.exit(1);
  });
}
