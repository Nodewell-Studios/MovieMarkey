// Movie nights: the thinking (logic/nights.js), the checker, saving through the Supabase
// adapter with a pretend database, and what the planner and the Friends list draw.
// The database rules themselves (who can see a night) are in tests/sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { upcomingNights, waitingOnMe, checkNight, isOver, whenText, toLocalInput, fromLocalInput, defaultNightTime, NIGHT_LASTS } from "../src/logic/nights.js";
import { validateNight } from "../src/logic/validate.js";
import { createSupabaseAdapter } from "../src/store/adapters/supabase.js";
import { createStore } from "../src/store/store.js";
import { nightBlock, nightsSection, nightQuick } from "../src/ui/nights.js";
import { privacyView } from "../src/ui/privacy.js";
import { readFile } from "node:fs/promises";
import { fakeClock } from "./wait.js";

const HOUR = 3600000;
const NOW = new Date(2026, 11, 11, 14, 0).getTime(); // Dec 11, 2026, 2 PM on this machine
const ME = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const ANA = "00000000-0000-0000-0000-00000000000c";
const ATTACK = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;

const night = (over = {}) => ({ id: "n1", host: ME, movieId: "heat-1995", at: NOW + 6 * HOUR, note: "", invites: [{ person: SAM, reply: "invited" }], comments: [], ...over });

test("nights: the list shows what I host or am invited to, soonest first, and drops finished ones", () => {
  const list = upcomingNights([
    night({ id: "later", at: NOW + 48 * HOUR }),
    night({ id: "soon", host: SAM, invites: [{ person: ME, reply: "going" }, { person: ANA, reply: "no" }] }),
    night({ id: "started", at: NOW - 1 * HOUR }),                // an hour in: still showing
    night({ id: "over", at: NOW - NIGHT_LASTS - 1 }),            // finished: gone
    night({ id: "not-mine", host: SAM, invites: [{ person: ANA, reply: "going" }] }),
  ], ME, NOW);
  assert.deepEqual(list.map((n) => n.id), ["started", "soon", "later"]);
  const soon = list[1];
  assert.equal(soon.hosting, false);
  assert.equal(soon.myReply, "going");
  assert.deepEqual(soon.going, [ME]);
  assert.deepEqual(soon.cant, [ANA]);
  assert.equal(list[2].hosting, true);
  assert.equal(list[2].myReply, null);
  assert.equal(isOver(night({ at: NOW - NIGHT_LASTS - 1 }), NOW), true);
});

test("nights: the Friends number counts only invites I haven't answered", () => {
  const nights = [
    night({ id: "a", host: SAM, invites: [{ person: ME, reply: "invited" }] }),
    night({ id: "b", host: SAM, invites: [{ person: ME, reply: "going" }] }),
    night({ id: "c" }), // mine: nothing to answer
    night({ id: "d", host: SAM, at: NOW - 9 * HOUR, invites: [{ person: ME, reply: "invited" }] }), // over
  ];
  assert.equal(waitingOnMe(nights, ME, NOW), 1);
});

test("nights: a night needs a time that hasn't passed and at least one friend", () => {
  const ok = { at: NOW + HOUR, invite: [SAM], friends: [SAM, ANA] };
  assert.equal(checkNight(ok, NOW), "");
  assert.match(checkNight({ ...ok, at: NaN }, NOW), /day and a time/);
  assert.match(checkNight({ ...ok, at: NOW - HOUR }, NOW), /already passed/);
  assert.match(checkNight({ ...ok, at: NOW + 400 * 24 * HOUR }, NOW), /year away/);
  assert.match(checkNight({ ...ok, invite: [] }, NOW), /at least one friend/);
  assert.match(checkNight({ ...ok, invite: ["someone-else"] }, NOW), /only invite friends/);
  const crowd = Array.from({ length: 21 }, (_, i) => `f${i}`);
  assert.match(checkNight({ at: NOW + HOUR, invite: crowd, friends: crowd }, NOW), /up to 20/);
});

test("nights: times read naturally, and the time box round-trips", () => {
  assert.match(whenText(new Date(2026, 11, 11, 20, 0).getTime(), NOW), /^Tonight · /);
  assert.match(whenText(new Date(2026, 11, 11, 15, 0).getTime(), NOW), /^Today · /);
  assert.match(whenText(new Date(2026, 11, 12, 20, 0).getTime(), NOW), /^Tomorrow · /);
  assert.match(whenText(new Date(2026, 11, 19, 20, 0).getTime(), NOW), /19/);
  assert.equal(toLocalInput(new Date(2026, 0, 5, 9, 7).getTime()), "2026-01-05T09:07");
  assert.equal(fromLocalInput("2026-01-05T09:07"), new Date(2026, 0, 5, 9, 7).getTime());
  assert.ok(Number.isNaN(fromLocalInput("soon")));
  assert.equal(defaultNightTime(NOW), "2026-12-11T20:00", "2 PM: tonight at 8");
  assert.equal(defaultNightTime(new Date(2026, 11, 11, 21, 30).getTime()), "2026-12-12T20:00", "9:30 PM: tomorrow at 8");
});

test("nights: the checker drops junk and refuses a night with no movie or time", () => {
  const n = validateNight({
    host: SAM, movieId: "heat-1995", at: NOW, note: "x".repeat(500),
    invites: [{ person: ME, reply: "going" }, { person: ME, reply: "no" }, { person: "__proto__", reply: "going" }, { person: ANA, reply: "dancing" }, { person: SAM, reply: "going" }, null],
    comments: [{ id: "c2", person: ME, text: "second", at: 20 }, { id: "c1", person: SAM, text: "first", at: 10 }, { id: "c3", person: ME, text: "   " }, { id: "../x", person: ME, text: "bad id" }],
  }, "n1");
  assert.equal(n.note.length, 280);
  assert.deepEqual(n.invites, [{ person: ME, reply: "going" }, { person: ANA, reply: "invited" }], "one row each, no host, odd answers become unanswered");
  assert.deepEqual(n.comments.map((c) => c.text), ["first", "second"], "oldest first, empty and odd ones dropped");
  assert.equal(validateNight({ host: SAM, movieId: "heat-1995" }, "n1"), null);
  assert.equal(validateNight({ host: SAM, movieId: "../evil", at: NOW }, "n1"), null);
  assert.equal(validateNight({ host: SAM, movieId: "heat-1995", at: NOW }, "__proto__"), null);
});

// A pretend Supabase: tables in memory, with real inserts and deletes so a saved night
// can be read back. (It has no rules of its own; those are tested in sql.test.js.)
function fakeSupabase(tables, userId = ME) {
  const writes = [];
  const from = (table) => {
    const q = { filters: [], op: "select", payload: null };
    const match = (r) => q.filters.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v));
    const run = () => {
      const list = (tables[table] ||= []);
      if (q.op === "select") return { data: list.filter(match), error: null };
      writes.push({ table, op: q.op, payload: q.payload, filters: q.filters });
      // Like the real tables: a chat line gets its id and time from the database.
      if (q.op === "insert") list.push(...[].concat(q.payload).map((r) => (table === "movie_night_comments" ? { id: `c-new-${list.length}`, created_at: new Date().toISOString(), ...r } : { ...r })));
      if (q.op === "update") for (const r of list.filter(match)) Object.assign(r, q.payload);
      if (q.op === "delete") tables[table] = list.filter((r) => !match(r));
      return { data: null, error: null };
    };
    const api = {
      select: () => api, order: () => api, range: () => api,
      eq: (k, v) => { q.filters.push([k, v]); return api; },
      in: (k, v) => { q.filters.push([k, v]); return api; },
      insert: (p) => { q.op = "insert"; q.payload = p; return api; },
      update: (p) => { q.op = "update"; q.payload = p; return api; },
      upsert: (p) => { q.op = "insert"; q.payload = p; return api; },
      delete: () => { q.op = "delete"; return api; },
      maybeSingle: async () => ({ data: (tables[table] || []).filter(match)[0] ?? null, error: null }),
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    return api;
  };
  return {
    tables, writes, from,
    auth: { getUser: async () => ({ data: { user: { id: userId, email: "me@example.com", identities: [] } }, error: null }) },
    functions: { invoke: async () => ({ data: { count: 0 }, error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
  };
}

async function started(clock, extra = {}) {
  const sb = fakeSupabase({
    people: [{ id: ME, doc: { joinedAt: 1 } }, { id: SAM, doc: { joinedAt: 1 } }, { id: ANA, doc: { joinedAt: 1 } }],
    profiles: [{ id: ME, display_name: "Titus" }],
    friendships: [{ requester: ME, addressee: SAM, status: "accepted" }, { requester: ME, addressee: ANA, status: "pending" }],
    ...extra,
  });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  return { sb, store };
}
const tomorrow = () => Date.now() + 24 * HOUR;

test("nights: planning one saves the night first, then an invite for each friend", async (t) => {
  const clock = fakeClock(t);
  const { sb, store } = await started(clock);
  assert.equal(store.state.nightsOn, true);
  const problem = await store.planNight({ movieId: "heat-1995", at: tomorrow(), note: "  My place  ", invite: [SAM, SAM] });
  assert.equal(problem, "");
  const saved = sb.writes.filter((w) => w.table.startsWith("movie_night"));
  assert.deepEqual(saved.map((w) => [w.table, w.op]), [["movie_nights", "insert"], ["movie_night_invites", "insert"]]);
  assert.equal(saved[0].payload.host_id, ME);
  assert.equal(saved[0].payload.note, "My place");
  assert.deepEqual(saved[1].payload.map((r) => r.person_id), [SAM], "each friend once");
  await clock.advance(250);
  assert.equal(store.state.nights.length, 1);
  assert.deepEqual(store.state.nights[0].invites, [{ person: SAM, reply: "invited" }]);
});

test("nights: you can't plan one in the past, with nobody, or with someone who isn't a friend yet", async (t) => {
  const clock = fakeClock(t);
  const { sb, store } = await started(clock);
  assert.match(await store.planNight({ movieId: "heat-1995", at: Date.now() - HOUR, invite: [SAM] }), /already passed/);
  assert.match(await store.planNight({ movieId: "heat-1995", at: tomorrow(), invite: [] }), /at least one friend/);
  assert.match(await store.planNight({ movieId: "heat-1995", at: tomorrow(), invite: [ANA] }), /only invite friends/, "Ana hasn't accepted yet");
  assert.notEqual(await store.planNight({ movieId: "../evil", at: tomorrow(), invite: [SAM] }), "");
  assert.equal(sb.writes.filter((w) => w.table.startsWith("movie_night")).length, 0, "nothing was sent");
});

test("nights: answering, chatting, deleting my own line and cancelling", async (t) => {
  const clock = fakeClock(t);
  const at = new Date(tomorrow()).toISOString();
  const { sb, store } = await started(clock, {
    movie_nights: [{ id: "n-sam", host_id: SAM, movie_id: "up-2009", starts_at: at, note: "" }, { id: "n-me", host_id: ME, movie_id: "heat-1995", starts_at: at, note: "" }],
    movie_night_invites: [{ night_id: "n-sam", person_id: ME, reply: "invited" }, { night_id: "n-me", person_id: SAM, reply: "going" }],
    movie_night_comments: [{ id: "c-sam", night_id: "n-sam", person_id: SAM, text: "Bring snacks", created_at: new Date(Date.now() - HOUR).toISOString() }],
  });
  assert.equal(store.state.nights.length, 2);
  assert.equal(await store.replyNight("n-sam", "going"), true);
  assert.equal(sb.tables.movie_night_invites.find((i) => i.night_id === "n-sam").reply, "going");
  assert.equal(await store.replyNight("n-sam", "maybe"), false, "only the three answers exist");

  assert.equal(await store.sayInNight("n-sam", "  On it  "), true);
  assert.equal(await store.sayInNight("n-sam", "   "), false, "nothing to say, nothing sent");
  assert.equal(await store.sayInNight("n-nope", "hello"), false, "not a night I'm in");
  await clock.advance(250);
  const chat = store.state.nights.find((n) => n.id === "n-sam").comments;
  assert.deepEqual(chat.map((c) => c.text), ["Bring snacks", "On it"]);

  assert.equal(await store.unsayInNight("n-sam", "c-sam"), false, "Sam's line isn't mine to delete");
  assert.equal(await store.cancelNight("n-sam"), false, "only the host cancels");
  assert.equal(await store.cancelNight("n-me"), true);
  assert.equal(sb.tables.movie_nights.some((n) => n.id === "n-me"), false);
});

test("nights: a night I hosted more than a day ago is erased when the page opens", async (t) => {
  const clock = fakeClock(t);
  const old = new Date(Date.now() - 30 * HOUR).toISOString();
  const recent = new Date(Date.now() - 2 * HOUR).toISOString();
  const { sb } = await started(clock, {
    movie_nights: [
      { id: "old-mine", host_id: ME, movie_id: "heat-1995", starts_at: old, note: "" },
      { id: "recent-mine", host_id: ME, movie_id: "heat-1995", starts_at: recent, note: "" },
      { id: "old-sams", host_id: SAM, movie_id: "heat-1995", starts_at: old, note: "" },
    ],
  });
  await clock.advance(100);
  assert.deepEqual(sb.tables.movie_nights.map((n) => n.id).sort(), ["old-sams", "recent-mine"]);
});

test("nights: Copy my data and Delete my data both cover movie nights", async (t) => {
  const clock = fakeClock(t);
  const at = new Date(tomorrow()).toISOString();
  const { sb, store } = await started(clock, {
    movie_nights: [{ id: "n-me", host_id: ME, movie_id: "heat-1995", starts_at: at, note: "My place", created_at: at }, { id: "n-sam", host_id: SAM, movie_id: "up-2009", starts_at: at, note: "Sam's secret note" }],
    movie_night_invites: [{ night_id: "n-me", person_id: SAM, reply: "going" }, { night_id: "n-sam", person_id: ME, reply: "no" }, { night_id: "n-sam", person_id: ANA, reply: "going" }],
    movie_night_comments: [{ id: "c1", night_id: "n-sam", person_id: ME, text: "Sorry, can't", created_at: at }, { id: "c2", night_id: "n-sam", person_id: SAM, text: "Sam said this", created_at: at }],
  });
  const out = (await store.exportMine()).movieNights;
  assert.deepEqual(out.hosting, [{ id: "n-me", movieId: "heat-1995", startsAt: at, note: "My place", madeAt: at, invited: [{ person: SAM, reply: "going" }] }]);
  assert.deepEqual(out.invitedTo, [{ night: "n-sam", myReply: "no" }]);
  assert.deepEqual(out.chatMessages, [{ night: "n-sam", text: "Sorry, can't", at }]);
  // Mine only: not what a friend wrote, or their note.
  const text = JSON.stringify(out);
  for (const theirs of ["Sam said this", "Sam's secret note"]) assert.ok(!text.includes(theirs), theirs);

  assert.equal(await store.deleteMine(), true);
  assert.deepEqual(sb.tables.movie_nights.map((n) => n.id), ["n-sam"], "my night is gone, Sam's stays");
  assert.equal(sb.tables.movie_night_invites.some((i) => i.person_id === ME), false, "I've left Sam's night");
  assert.deepEqual(sb.tables.movie_night_comments.map((c) => c.id), ["c2"], "my chat line is gone, Sam's stays");
});

// ---- what the page draws -----------------------------------------------------
const HEAT = { id: "heat-1995", title: "Heat", year: 1995, runtime: 170, genres: ["Crime"], director: "Michael Mann" };
function ctxWith({ nights = [], friends = [{ id: SAM }], ui = {}, names = {}, nightsOn = true } = {}) {
  const nameOf = (id) => names[id] || "Someone";
  return {
    state: { nightsOn, mode: "shared", meId: ME, nights },
    ui: { night: null, nightDrafts: {}, nightCancel: null, ...ui },
    friends,
    byId: new Map([[HEAT.id, HEAT]]),
    nameOf,
    profileOf: (id) => ({ name: nameOf(id), avatarUrl: "" }),
  };
}
const soon = () => Date.now() + 5 * HOUR;

test("nights on the page: the planner on a movie, and the calendar button on a card", () => {
  const closed = nightBlock(ctxWith(), HEAT.id);
  assert.match(closed, /data-night-ask="heat-1995"/);
  assert.match(closed, /Start a movie night/);
  assert.equal(closed.includes("data-night-plan"), false, "one tap only asks");
  const ask = nightBlock(ctxWith({ ui: { nightAsk: HEAT.id } }), HEAT.id);
  assert.match(ask, /data-night-plan="heat-1995"/);
  assert.match(ask, /data-night-act="ask-cancel"/);
  const open = nightBlock(ctxWith({ ui: { night: { id: HEAT.id, when: "2026-12-12T20:00", note: "Snacks", invite: [SAM], error: "" } }, names: { [SAM]: "Sam" } }), HEAT.id);
  assert.match(open, /type="datetime-local"[^>]*value="2026-12-12T20:00"/);
  assert.match(open, /data-night-invite="[^"]+" checked/);
  assert.match(open, /Only you and the friends you invite can see this night/);
  // No friends yet: it says so, with nothing to tap that can't work.
  const alone = nightBlock(ctxWith({ friends: [] }), HEAT.id);
  assert.match(alone, /Add a friend/);
  assert.equal(alone.includes("data-night-plan"), false);
  // Where the database has no movie nights (the old Claude version), nothing shows at all.
  assert.equal(nightBlock(ctxWith({ nightsOn: false }), HEAT.id), "");
  assert.equal(nightsSection(ctxWith({ nightsOn: false })), "");

  const quick = nightQuick(ctxWith(), HEAT);
  assert.match(quick, /aria-label="Plan a movie night for Heat"/);
  assert.match(quick, /data-open="heat-1995"/, "it opens the movie, with the planner open");
  assert.equal(nightQuick(ctxWith({ friends: [] }), HEAT), "", "nobody to invite: no button");
});

test("nights on the page: invited friends answer, the host cancels, and attack text stays text", () => {
  const invited = nightsSection(ctxWith({
    names: { [SAM]: ATTACK },
    nights: [{ id: "n1", host: SAM, movieId: HEAT.id, at: soon(), note: ATTACK, invites: [{ person: ME, reply: "invited" }], comments: [{ id: "c1", person: SAM, text: `${ATTACK} https://example.com`, at: Date.now() }] }],
  }));
  assert.match(invited, /data-reply="going"/);
  assert.match(invited, /data-reply="no"/);
  assert.equal(invited.includes("data-night-act=\"cancel\""), false, "only the host can cancel");
  assert.equal(invited.includes("<img src=x"), false);
  assert.equal(invited.includes("<script>"), false);
  assert.equal(invited.includes("<a href=\"https://example.com"), false, "a typed link stays plain text");
  assert.equal(invited.includes("data-night-act=\"unsay\""), false, "can't delete Sam's line");

  const hosting = nightsSection(ctxWith({
    names: { [SAM]: "Sam" },
    nights: [{ id: "n2", host: ME, movieId: HEAT.id, at: soon(), note: "", invites: [{ person: SAM, reply: "going" }], comments: [{ id: "c2", person: ME, text: "See you at 8", at: Date.now() }] }],
  }));
  assert.match(hosting, /You're hosting · 1 going/);
  assert.match(hosting, /data-night-act="cancel"/);
  assert.equal(hosting.includes("data-reply="), false, "the host has nothing to answer");
  assert.match(hosting, /data-night-act="unsay"[^>]*data-comment="c2"/);

  // A finished night is gone; with friends but no nights there's a pointer to the planner.
  const none = nightsSection(ctxWith({ nights: [{ id: "n3", host: ME, movieId: HEAT.id, at: Date.now() - 9 * HOUR, note: "", invites: [{ person: SAM, reply: "going" }], comments: [] }] }));
  assert.match(none, /Nothing planned yet/);
});

test("nights: What we store and the Privacy Policy both list movie nights", async () => {
  const panel = privacyView({}, true);
  for (const words of ["Movie nights", "which friends you invited", "night's chat", "only to the host and the friends invited"]) {
    assert.ok(panel.includes(words), `the website panel should mention "${words}"`);
  }
  assert.equal(privacyView({}, false).includes("Movie nights"), false, "the old Claude version has no movie nights");
  const policy = await readFile(new URL("../site/privacy.html", import.meta.url), "utf8");
  for (const words of ["<td>Movie nights</td>", "which friends you invited", "that night's chat", "The host and invited friends of a movie night", "erased"]) {
    assert.ok(policy.includes(words), `the policy should mention "${words}"`);
  }
});
