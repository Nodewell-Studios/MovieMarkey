// Phone pop-ups (NOD-467): the server's checking and wording (src/v2/push-server.js), the
// database table (0019), and the pieces on the page (sw.js, privacy pages).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkAsk, plan, deliver, PUSH_KINDS, PUSH_HOST, FRESH_MS } from "../src/v2/push-server.js";

const ME = "00000000-0000-4000-8000-00000000000a";
const SAM = "00000000-0000-4000-8000-00000000000b";
const KIT = "00000000-0000-4000-8000-00000000000c";
const NIGHT = "00000000-0000-4000-8000-0000000000aa";
const CHAL = "00000000-0000-4000-8000-0000000000bb";
const NOW = Date.UTC(2026, 11, 12, 20);

// A pretend database. Everything happened a minute ago unless a test says otherwise.
function fakeDb(over = {}) {
  const sent = new Set();
  const dropped = [];
  const db = {
    name: async (id) => ({ [ME]: "Titus", [SAM]: "Sam" }[id] || ""),
    friendship: async (a, b) => (a === ME && b === SAM ? { status: "pending", at: NOW - 60000 } : a === SAM && b === ME ? { status: "accepted", at: NOW - 5 * 86400000 } : null),
    friends: async (id) => (id === ME || id === SAM ? [KIT] : []), // Titus and Sam both know Kit
    latestRec: async (from, to, movieId) => (from === ME && to === SAM && movieId === "heat-1995" ? { id: "r1", note: "The diner scene!", at: NOW - 60000 } : null),
    night: async (id) => (id === NIGHT ? { host: ME, createdAt: NOW - 60000 } : null),
    nightInvited: async () => [SAM, KIT],
    challenge: async (id) => (id === CHAL ? { host: ME, name: "Spooky month", createdAt: NOW - 60000 } : null),
    challengeInvited: async () => [SAM],
    bellOff: async () => [],
    subs: async (id) => (id === SAM ? [{ endpoint: "https://fcm.googleapis.com/fcm/send/sam-phone", p256dh: "k", auth: "a" }, { endpoint: "https://fcm.googleapis.com/fcm/send/sam-old", p256dh: "k", auth: "a" }] : []),
    claim: async (key) => { if (sent.has(key)) return false; sent.add(key); return true; },
    dropSub: async (e) => { dropped.push(e); },
    ...over,
  };
  return { db, sent, dropped };
}

test("the page's ask is checked: only known kinds, real ids, short titles", () => {
  assert.equal(checkAsk({ kind: "spam", to: SAM }), null);
  assert.equal(checkAsk({ kind: "request", to: "not-an-id" }), null);
  assert.equal(checkAsk({ kind: "sent", to: SAM, movieId: "<script>" }), null);
  assert.equal(checkAsk({ kind: "invite" }), null);
  assert.equal(checkAsk(null), null);
  const a = checkAsk({ kind: "sent", to: SAM, movieId: "heat-1995", title: "Heat\n".repeat(80) });
  assert.equal(a.kind, "sent");
  assert.ok(a.title.length <= 100);
  assert.equal(/\n/.test(a.title), false);
});

test("each kind pops up with the right words and opens the right page", async () => {
  const { db } = fakeDb();
  const one = async (ask) => (await plan(checkAsk(ask), ME, db, NOW)).map((p) => [p.to, p.msg.body, p.msg.url]);
  assert.deepEqual(await one({ kind: "request", to: SAM }), [[SAM, "Titus wants to be friends", "/#friends"]]);
  assert.deepEqual(await one({ kind: "accepted", to: SAM }), [[SAM, "Titus accepted your friend request", "/#friends"]]);
  assert.deepEqual(await one({ kind: "sent", to: SAM, movieId: "heat-1995", title: "Heat" }), [[SAM, "Titus sent you Heat: “The diner scene!”", "/#home"]]);
  assert.deepEqual(await one({ kind: "invite", nightId: NIGHT, title: "Alien" }), [
    [SAM, "Titus invited you to watch Alien", "/#friends"], [KIT, "Titus invited you to watch Alien", "/#friends"]]);
  assert.deepEqual(await one({ kind: "challenge", challengeId: CHAL }), [[SAM, "Titus challenged you: Spooky month", "/#challenges"]]);
});

test("SAFETY: nothing pops up unless the database shows it really happened, just now, from you", async () => {
  const { db } = fakeDb();
  const none = async (ask, who = ME, now = NOW) => assert.deepEqual(await plan(checkAsk(ask), who, db, now), []);
  await none({ kind: "request", to: KIT });                                   // no such request
  await none({ kind: "request", to: SAM }, ME, NOW + FRESH_MS + 1);           // too old
  await none({ kind: "sent", to: SAM, movieId: "nope-2022", title: "Nope" }); // never sent
  await none({ kind: "invite", nightId: NIGHT, title: "Alien" }, SAM);        // Sam isn't the host
  await none({ kind: "challenge", challengeId: CHAL }, SAM);                  // nor of this
  await none({ kind: "accepted", to: KIT });                                  // no request from Kit
});

test("sending: once per thing, only to devices that turned pop-ups on, and switches are obeyed", async () => {
  const { db, dropped } = fakeDb();
  const sends = [];
  const send = async (sub, msg) => { if (sub.endpoint.endsWith("old")) throw { gone: true }; sends.push([sub.endpoint, msg.body]); };
  const ask = checkAsk({ kind: "request", to: SAM });
  assert.equal(await deliver(ask, await plan(ask, ME, db, NOW), db, send), 1);
  assert.deepEqual(sends, [["https://fcm.googleapis.com/fcm/send/sam-phone", "Titus wants to be friends"]]);
  assert.deepEqual(dropped, ["https://fcm.googleapis.com/fcm/send/sam-old"], "a device the push service says is gone is forgotten");
  // Pressing the same button again doesn't buzz Sam's phone a second time.
  assert.equal(await deliver(ask, await plan(ask, ME, db, NOW), db, send), 0);
  // Kit has no devices: nothing is sent and nothing is noted.
  const night = checkAsk({ kind: "invite", nightId: NIGHT, title: "Alien" });
  assert.equal(await deliver(night, await plan(night, ME, db, NOW), db, send), 1);

  // Sam turned off "Friend requests and challenges" in Settings > Notifications.
  const quiet = fakeDb({ bellOff: async () => ["friends"] });
  const c = checkAsk({ kind: "challenge", challengeId: CHAL });
  assert.equal(await deliver(c, await plan(c, ME, quiet.db, NOW), quiet.db, send), 0);
  assert.deepEqual(Object.values(PUSH_KINDS).sort(), ["friends", "friends", "friends", "nights", "recs"]);
});

test("the pieces are wired: table, service worker, privacy pages, and nothing secret in the repo", async () => {
  const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
  const sql = await read("supabase/migrations/0019_push.sql");
  assert.match(sql, /create table public\.push_subs/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /person_id = \(select auth\.uid\(\)\)/);
  const sw = await read("site/sw.js");
  assert.match(sw, /addEventListener\("push"/);
  assert.match(sw, /addEventListener\("notificationclick"/);
  assert.match(await read("site/privacy.html"), /Phone pop-ups \(only if you turn them on\)/);
  assert.match(await read("src/ui/privacy.js"), /Phone pop-ups, only on devices you turn them on for/);
  const fn = await read("supabase/functions/push/index.ts");
  assert.match(fn, /from\("push_keys"\)/, "the key pair is kept in the database, where only the server can read it");
  const keysSql = await read("supabase/migrations/0020_push_keys.sql");
  assert.match(keysSql, /revoke all on public\.push_keys from anon, authenticated/);
  assert.equal(/grant [^;]*push_keys/i.test(keysSql), false, "the website gets no access to the key pair");
  assert.equal(/"d"\s*:\s*"/.test(fn + sql + sw), false, "no private key written in the code");
  assert.match(await read("scripts/sync-shared.mjs"), /src\/v2\/push-server\.js/);
  // Sign out: this device stops getting the pop-ups of whoever was signed in.
  assert.match(await read("src/ui/settings-events.js"), /forgetPush\(store\)\.then\(\(\) => auth\.signOut\(\)\)/);
});

test("a request from a total stranger pops up without their name (NOD-470)", async () => {
  // A name is whatever words the sender typed. With no friend in common it stays off the phone.
  const { db } = fakeDb({ name: async () => "BUY CHEAP WATCHES at evil.example", friends: async (id) => (id === ME ? [KIT] : []) });
  const ask = checkAsk({ kind: "request", to: SAM });
  assert.equal((await plan(ask, ME, db, NOW))[0].msg.body, "Someone wants to be friends");
});

test("a pop-up is only ever sent to a real push service (NOD-470)", async () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-by3p.notify.windows.com/w/?token=abc"]) {
    assert.ok(PUSH_HOST.test(ok), ok);
  }
  for (const bad of ["https://attacker.example/hook", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com/", "http://fcm.googleapis.com/x", "https://user@evil.example/.push.apple.com/", "https://10.0.0.1/"]) {
    assert.equal(PUSH_HOST.test(bad), false, bad);
  }
  const { db, dropped } = fakeDb({ subs: async () => [{ endpoint: "https://attacker.example/hook", p256dh: "k", auth: "a" }] });
  const sends = [];
  const ask = checkAsk({ kind: "request", to: SAM });
  assert.equal(await deliver(ask, await plan(ask, ME, db, NOW), db, async (s) => { sends.push(s.endpoint); }), 0);
  assert.deepEqual(sends, [], "nothing was sent to it");
  assert.deepEqual(dropped, ["https://attacker.example/hook"], "and the row is forgotten");
});
