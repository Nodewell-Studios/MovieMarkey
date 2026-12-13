// v2 server logic for phone pop-ups (web push, NOD-467). Runs inside the `push` server
// function (supabase/functions/push), and is tested in tests/push.test.js.
//
// How a pop-up happens:
//   1. Sam sends Titus a movie. The site saves it as usual.
//   2. Sam's page then asks the push function: "I just sent Titus a movie".
//   3. This file checks the database that it really happened, just now, from Sam, and that
//      Titus hasn't turned that kind off in Settings > Notifications. Then it sends one
//      pop-up to each device Titus turned pop-ups on for.
//
// If you do this: trust what the page says instead of checking the database
// Then this happens: anyone signed in could pop up anything on anyone's phone.
//
// If you do this: take out `claim` (the "already sent" note)
// Then this happens: someone pressing the same button over and over buzzes a friend's
// phone every time.

// Which Settings > Notifications switch (BELL_GROUPS in logic/inbox.js) covers each pop-up.
export const PUSH_KINDS = { request: "friends", accepted: "friends", challenge: "friends", sent: "recs", invite: "nights" };
export const FRESH_MS = 10 * 60 * 1000; // only news from the last 10 minutes pops up
const TITLE_MAX = 100;
const NOTE_MAX = 120;
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOVIE_RE = /^[a-z0-9][a-z0-9:_-]{0,119}$/;
// The only places a pop-up is ever sent: the real push services (Google, Mozilla, Apple,
// Microsoft). The database checks the same list (push_subs_real_service, migration 0024).
//
// If you do this: send to whatever address a device row holds
// Then this happens: someone saves their own website as a "device" and our server sends
// requests to it whenever a friend does something.
export const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

// Words from the page are only ever shown as plain text, but keep them short and tidy.
const clip = (s, max) => {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

// Checks an ask from the page. Returns { kind, ... } or null.
//   { kind: "request",   to }                    I asked `to` to be friends
//   { kind: "accepted",  to }                    I said yes to `to`'s request
//   { kind: "sent",      to, movieId, title }    I sent `to` a movie
//   { kind: "invite",    nightId, title }        I invited friends to a movie night
//   { kind: "challenge", challengeId }           I invited friends to a challenge
export function checkAsk(body) {
  const b = body && typeof body === "object" ? body : {};
  if (!PUSH_KINDS[b.kind]) return null;
  if (["request", "accepted", "sent"].includes(b.kind) && !ID_RE.test(String(b.to))) return null;
  if (b.kind === "sent" && !MOVIE_RE.test(String(b.movieId))) return null;
  if (b.kind === "invite" && !ID_RE.test(String(b.nightId))) return null;
  if (b.kind === "challenge" && !ID_RE.test(String(b.challengeId))) return null;
  return { kind: b.kind, to: b.to, movieId: b.movieId, nightId: b.nightId, challengeId: b.challengeId, title: clip(b.title, TITLE_MAX) };
}

// Works out who gets a pop-up and what it says, after checking the database.
//   me    the signed-in person asking
//   db    small reads (see supabase/functions/push/index.ts for the real ones)
// Returns [{ to, key, msg: { title, body, url, tag } }] (empty when nothing should pop up).
export async function plan(ask, me, db, now = Date.now()) {
  const fresh = (t) => Number.isFinite(t) && now - t < FRESH_MS && t - now < FRESH_MS;
  const name = clip(await db.name(me), 60) || "A friend";
  const out = (to, key, body, url) => ({ to, key, msg: { title: "MovieMarkey", body, url, tag: key } });

  if (ask.kind === "request") {
    const f = await db.friendship(me, ask.to);
    if (!f || f.status !== "pending" || !fresh(f.at)) return [];
    // A name is words the sender chose. From a total stranger it could be anything, so it
    // only pops up on your phone when the two of you already share a friend (NOD-470).
    const [mine, theirs] = await Promise.all([db.friends(me), db.friends(ask.to)]);
    const known = mine.some((id) => theirs.includes(id));
    return [out(ask.to, `request:${me}:${ask.to}`, `${known ? name : "Someone"} wants to be friends`, "/#friends")];
  }
  if (ask.kind === "accepted") {
    const f = await db.friendship(ask.to, me);
    if (!f || f.status !== "accepted") return [];
    return [out(ask.to, `accepted:${ask.to}:${me}`, `${name} accepted your friend request`, "/#friends")];
  }
  if (ask.kind === "sent") {
    const r = await db.latestRec(me, ask.to, ask.movieId);
    if (!r || !fresh(r.at)) return [];
    const note = clip(r.note, NOTE_MAX);
    return [out(ask.to, `sent:${r.id}`, `${name} sent you ${ask.title || "a movie"}${note ? `: “${note}”` : ""}`, "/#home")];
  }
  if (ask.kind === "invite") {
    const n = await db.night(ask.nightId);
    if (!n || n.host !== me || !fresh(n.createdAt)) return [];
    return (await db.nightInvited(ask.nightId)).map((to) =>
      out(to, `invite:${ask.nightId}:${to}`, `${name} invited you to watch ${ask.title || "a movie"}`, "/#friends"));
  }
  if (ask.kind === "challenge") {
    const c = await db.challenge(ask.challengeId);
    if (!c || c.host !== me || !fresh(c.createdAt)) return [];
    const what = clip(c.name, 60) || "a movie challenge";
    return (await db.challengeInvited(ask.challengeId)).map((to) =>
      out(to, `challenge:${ask.challengeId}:${to}`, `${name} challenged you: ${what}`, "/#challenges"));
  }
  return [];
}

// Sends what `plan` worked out. Skips anyone who turned that kind off, and anything
// already sent. Devices the push service says are gone are forgotten.
//   send(sub, msg) throws { gone: true } for a device that no longer exists
// Returns how many pop-ups went out.
export async function deliver(ask, list, db, send) {
  let sent = 0;
  for (const p of list) {
    const off = await db.bellOff(p.to);
    if (Array.isArray(off) && off.includes(PUSH_KINDS[ask.kind])) continue;
    const subs = await db.subs(p.to);
    if (!subs.length) continue;
    if (!(await db.claim(p.key))) continue; // already sent once
    for (const s of subs) {
      if (!PUSH_HOST.test(String(s.endpoint))) { await db.dropSub(s.endpoint); continue; } // not a real push service
      try { await send(s, p.msg); sent += 1; }
      catch (e) { if (e?.gone) await db.dropSub(s.endpoint); }
    }
  }
  return sent;
}
