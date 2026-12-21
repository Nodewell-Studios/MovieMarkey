// Privacy 6 (STANDARDS.md): every stored key has a sentence, in BOTH the Privacy Policy
// (site/privacy.html) and "What we store" (src/ui/settings/privacy.js).
//
// The lists of what is stored are read from the code itself: your record's fields
// (validatePerson), every table column the migrations make (run in a real Postgres, PGlite),
// and every note the page keeps on your device. Each one must be in a map below, next to
// words that both texts really say.
//
// If you do this: add a field to your record, a column to a table, or a new note on the device
// Then this happens: this test fails and names it, until it's in a map here with words that
// are in both texts. So the sentence ships in the same pull request as the thing it's about.
//
// If you do this: take a field, column or note away
// Then this happens: this test fails too, until its line (and its sentence) is taken out.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { validatePerson } from "../../src/logic/validate.js";
import { SIGN_IN_SWITCHES } from "../../src/logic/sign-in.js";
import { privacyView } from "../../src/ui/settings/privacy.js";

const ROOT = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, ROOT), "utf8");
// Just the words: no tags, one space between words, small letters.
const plain = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").toLowerCase();
const TEXTS = { "site/privacy.html": plain(await read("site/privacy.html")), "What we store (src/ui/settings/privacy.js)": plain(privacyView({})) };

// What `key` is, and the words both texts must say about it.
function mustSay(key, words) {
  assert.equal(typeof words, "string", `${key} is stored but has no sentence: add it to the map in this test, with words from both texts`);
  for (const [name, text] of Object.entries(TEXTS)) {
    assert.ok(text.includes(words.toLowerCase()), `${key} is stored, so ${name} must say "${words}"`);
  }
}
// The map and the real list must be the same list: nothing stored is missing, nothing gone is left.
function sameKeys(what, real, map) {
  assert.deepEqual([...real].sort(), Object.keys(map).sort(), `${what}: the map in this test must list exactly what is stored`);
}

// ---- your record (people.doc and private_prefs.doc) ------------------------------------
const NESTED = null; // has its own map below
const RECORD = {
  entries: "Movies you mark Watched or Marked",
  diary: "the day you watched each movie",
  tasteSummary: "the taste summary Markey wrote for you there",
  tasteSummaryAt: "and when it was written",
  profile: NESTED,
  settings: NESTED,
  badges: "badges you've earned",
  badgesSince: "when your badges were first worked out",
  joinedAt: "when you joined",
  // Only you (private_prefs):
  welcomed: "closed the welcome card",
  friendTipDone: "the friends tip",
  toured: "finished or skipped Markey's tutorial",
  blankCanvas: "skipped the quick start",
  starter: "taste starter",
  hidden: "Not interested",
  ignored: "friend requests you ignored",
  seen: "which recommendations you dismissed",
};
// In the record's shape but never saved: the database's patch_me drops it (0029), and
// friendships live in their own table.
const NEVER_SAVED = ["friends"];
const SETTINGS = {
  exclude: "exclude lists",
  maxRating: "age-rating limit",
  hideUnrated: "whether unrated movies are hidden too",
  excludeInSearch: "whether excluded movies are hidden from Search too",
  profileVisibility: "who can see your profile",
  findable: "find you by name",
  bellOff: "which kinds of notification you get in the bell",
};
const PROFILE = {
  tagline: "your tagline",
  bio: "your about text",
  favs: "favourite four",
  showcase: "the up to 3 you've equipped",
  hide: "which sections you show",
  accent: "accent colour",
};

test("privacy: every field of your record has a sentence in the policy and in What we store", () => {
  const me = validatePerson({});
  sameKeys("your record", Object.keys(me).filter((k) => !NEVER_SAVED.includes(k)), RECORD);
  sameKeys("your record's settings", Object.keys(me.settings), SETTINGS);
  sameKeys("your record's profile", Object.keys(me.profile), PROFILE);
  for (const [map, where] of [[RECORD, "your record"], [SETTINGS, "settings"], [PROFILE, "profile"]]) {
    for (const [key, words] of Object.entries(map)) if (words !== NESTED) mustSay(`${where}.${key}`, words);
  }
});

// The policy says the getting-started notes are yes-or-no and "when you joined" is a time.
// The record's cleaner (validatePerson) is what makes that true: nothing else fits in them.
test("privacy: the getting-started notes hold only yes or no, and when you joined only a time", () => {
  const blank = validatePerson({});
  for (const key of ["welcomed", "friendTipDone", "blankCanvas", "toured"]) {
    assert.equal(blank[key], false, `${key} starts as no`);
    assert.equal(validatePerson({ [key]: true })[key], true, `${key} can be yes`);
    assert.equal(validatePerson({ [key]: "yes, and I live at 12 Oak Street" })[key], false, `${key} can't hold words`);
  }
  assert.equal(validatePerson({ joinedAt: 1_700_000_000_000 }).joinedAt, 1_700_000_000_000);
  assert.equal(validatePerson({ joinedAt: "last Tuesday, from my phone" }).joinedAt, 0, "when you joined can't hold words");
});

// ---- table columns ----------------------------------------------------------------------
// WHOSE: the column only says whose row it is, or which movie, list or night it belongs to.
// WHEN: when the row was made or last changed.
const WHOSE = "";
const WHEN = "when it was made or last changed";
const TABLES = {
  profiles: { id: WHOSE, display_name: "display name", avatar_url: "profile picture", profile_visibility: "who can see your profile", findable: "find you by name",
    created_at: "when your account was made" },
  people: { id: WHOSE, doc: "Movies you mark Watched or Marked", updated_at: WHEN },
  private_prefs: { owner_id: WHOSE, doc: "exclude lists", updated_at: WHEN },
  reviews: { person_id: WHOSE, movie_id: WHOSE, text: "reviews", at: WHEN },
  friendships: { requester: WHOSE, addressee: WHOSE, status: "added as a friend", created_at: WHEN },
  blocks: { blocker: WHOSE, blocked: "People you block", at: WHEN },
  recs: { id: WHOSE, from_id: WHOSE, to_id: WHOSE, movie_id: WHOSE, note: "recommendations you send", at: WHEN },
  rec_replies: { id: WHOSE, rec_id: WHOSE, from_id: WHOSE, text: "Movie notes", at: WHEN },
  reactions: { from_id: WHOSE, to_id: WHOSE, movie_id: WHOSE, target: "rating, mark or review", kind: "which emoji", at: WHEN },
  lists: { id: WHOSE, owner_id: WHOSE, name: "each list's name", created_at: "when you made it" },
  list_movies: { list_id: WHOSE, movie_id: "which movies are on it", added_at: "when each was added" },
  movie_nights: { id: WHOSE, host_id: WHOSE, movie_id: "the movie, the day and time, your note", starts_at: "the day and time", note: "your note", created_at: WHEN },
  movie_night_invites: { night_id: WHOSE, person_id: "which friends you invited", reply: "Can't make it" },
  movie_night_comments: { id: WHOSE, night_id: WHOSE, person_id: WHOSE, text: "night's chat", created_at: WHEN },
  public_profiles: { owner_id: WHOSE, handle: "the name at the end of", favs: "favourite four", genres: "top 3 genres", badges: "equipped", accent: "accent colour",
    watched: "how many movies you've watched", updated_at: WHEN },
  push_subs: { endpoint: "push", person_id: WHOSE, p256dh: "public lock keys", auth: "public lock keys", created_at: "when you turned it on" },
  push_sent: { key: "which pop-ups were already sent", at: "for 30 days" },
  feedback: { id: WHOSE, person_id: WHOSE, stars: "stars", text: "what you wrote", kind: "Bug, Suggestion, Question or Other", app_version: "a note that it came from the website", created_at: WHEN },
  tv_devices: { token_hash: "a scrambled copy of", user_id: WHOSE, created_at: "linked", last_seen: "last" },
  tv_links: { code: "the code on its screen", secret_hash: "the code on its screen", user_id: "which account typed it in", created_at: "runs out after 15 minutes" },
  fn_rate: { key: "saved under a scrambled key", started: "after it is an hour old", n: "count" },
  movies: { id: WHOSE, doc: "movies you add", added_by: "movies you add" },
};
// Tables that hold nothing about a person: movie facts, the site's own counters and keys.
const NOT_ABOUT_PEOPLE = {
  details: "movie details from TMDB, shared by everyone",
  posters: "poster addresses, shared by everyone",
  triggers: "trigger warnings per movie, shared by everyone",
  heartbeat: "one row that keeps the free database awake",
  fn_budget: "site-wide daily counts of outside lookups, not per person",
  push_keys: "the site's own push keys",
  blocked_words: "the word block list",
  allowed_phrases: "real movie titles and catalog names the word check lets through",
  rate_salt: "the daily salt that scrambles the flood-count keys",
};

// Just enough of Supabase's own setup for the migrations to run (as in the other -sql tests).
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
  create role authenticated nologin;
  create role anon nologin;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to anon, authenticated;
`;
async function tableColumns() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = new URL("supabase/migrations/", ROOT);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  const { rows } = await db.query(`select table_name, column_name from information_schema.columns
    where table_schema in ('public', 'private') order by table_name, ordinal_position`);
  const tables = {};
  for (const r of rows) (tables[r.table_name] ??= []).push(r.column_name);
  await db.close();
  return tables;
}

test("privacy: every table column the migrations make has a sentence, or holds nothing about a person", async () => {
  const tables = await tableColumns();
  sameKeys("the tables", Object.keys(tables), { ...TABLES, ...NOT_ABOUT_PEOPLE });
  for (const [table, map] of Object.entries(TABLES)) {
    sameKeys(`the columns of ${table}`, tables[table], map);
    assert.ok(Object.values(map).some((words) => words !== WHOSE), `${table} needs at least one sentence of its own`);
    for (const [column, words] of Object.entries(map)) if (words !== WHOSE) mustSay(`${table}.${column}`, words);
  }
});

// ---- notes kept on your device ----------------------------------------------------------
const DEVICE = {
  "moviemarkey:device": NESTED,
  "moviemarkey:bell": "sent a friend request to",
  "moviemarkey:recent-searches": "last 5 searches",
  "moviemarkey:feedback-ask": "asked you for feedback",
  "moviemarkey:offline": "a copy of your own movies",
  "moviemarkey:awards": "cast awards of the last 150 movies you opened",
  "moviemarkey:celebrated": "which celebrations you've already seen",
  "moviemarkey:open-movie": "until the movie opens",
  "moviemarkey:delete-again": "sign in again to delete your account",
  "mm.friendLink": "friend link before signing in",
};
// Named in the code only to be cleaned away, or only used by a sign-in that is switched off.
const DEVICE_NOT_KEPT = {
  "moviemarkey:tiers": "removed feature: routes.js only deletes an old copy",
  "moviemarkey:daily-game": "removed feature: routes.js only deletes an old copy",
  "moviemarkey:reset": "email sign-in's password reset, switched off (SIGN_IN_SWITCHES.email)",
};
// The settings inside "moviemarkey:device" (DEFAULTS in src/ui/settings/prefs.js).
const DEVICE_SETTINGS = {
  volume: "sound volume",
  muted: "mute",
  reduceMotion: "animations",
  theme: "theme you picked",
  startTab: "opens on",
  hoverPreview: "poster previews",
  billboardAuto: "billboard",
  shortcuts: "keyboard shortcuts",
  rememberSort: "how you sort your Library",
  sorts: "how you sort your Library",
  textSize: "text size",
  tips: "starter tips",
  tipsSeen: "already seen",
  navOpen: "whether the top tabs are folded away",
};

async function srcFiles(dir = "src/") {
  const out = [];
  for (const entry of await readdir(new URL(dir, ROOT), { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...(await srcFiles(`${dir}${entry.name}/`)));
    else if (entry.name.endsWith(".js")) out.push(`${dir}${entry.name}`);
  }
  return out;
}

test("privacy: every note the page keeps on your device has a sentence in both texts", async () => {
  const found = new Set();
  for (const file of await srcFiles()) {
    for (const [, key] of (await read(file)).matchAll(/["'`](moviemarkey:[a-z-]+|mm\.[a-zA-Z]+)/g)) found.add(key);
  }
  sameKeys("device notes", found, { ...DEVICE, ...DEVICE_NOT_KEPT });
  for (const [key, words] of Object.entries(DEVICE)) if (words !== NESTED) mustSay(key, words);

  const defaults = (await read("src/ui/settings/prefs.js")).match(/const DEFAULTS = \{([\s\S]*?)\n\};/)[1].replace(/\/\/.*$/gm, "");
  sameKeys("device settings", [...defaults.matchAll(/(\w+):/g)].map((m) => m[1]), DEVICE_SETTINGS);
  for (const [key, words] of Object.entries(DEVICE_SETTINGS)) mustSay(`device setting ${key}`, words);
});

// ---- sign-in, and promises a cold review found untrue ------------------------------------
test("privacy: the texts describe the sign-ins that are switched on, and no others", () => {
  for (const [name, text] of Object.entries(TEXTS)) {
    assert.equal(text.includes("your password"), SIGN_IN_SWITCHES.email, `${name}: a password is described only while email sign-in is on`);
  }
  // Supabase's own sign-in records aren't in our migrations, so they are listed by hand.
  for (const words of ["email", "when your account was made and when you last signed in", "the IP address and browser it signed in from", "2FA"]) {
    mustSay("sign-in records", words);
  }
});

test("privacy: the block promise names its one exception, and the flood count says when it really goes", () => {
  mustSay("blocking with a public profile link on", "blocking them gives it a new name, so any copy of it they had stops working");
  for (const [name, text] of Object.entries(TEXTS)) {
    assert.ok(!text.includes("it still opens for them"), `${name}: the old public-link exception is gone (NOD-539)`);
    assert.ok(!text.includes("within about an hour"), `${name}: the flood count is only cleared when someone next uses the site (0031 take_turn)`);
  }
});
