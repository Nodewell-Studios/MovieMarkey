// The notification bell: what goes in the list (src/logic/inbox.js) and how the bell
// behaves on the real page (src/ui/bell.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { buildInbox, cleanMemory, markRead, unreadCount, agoShort, lineWords, bellSections, INBOX_MAX } from "../src/logic/inbox.js";

const DAY = 86400000;
const HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 11, 12);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A small world: me, two friends (sam, kit), one person asking (ask), one I asked (out).
function world(over = {}) {
  const people = new Map([
    ["sam", { doc: { entries: {} }, reviews: {}, sentToMe: [] }],
    ["kit", { doc: { entries: {} }, reviews: {}, sentToMe: [] }],
  ]);
  return {
    meId: "me",
    me: { entries: {}, seen: {} },
    rel: { friends: ["sam", "kit"], incoming: [], outgoing: [], others: [] },
    people, mySent: [], replies: new Map(), nights: [],
    memory: { since: NOW - 60 * DAY }, now: NOW,
    ...over,
  };
}
const kinds = (r) => r.items.map((i) => i.kind);

test("a friend request shows, needs an answer, and stays new until it's read", () => {
  const w = world({ rel: { friends: [], incoming: ["ask"], outgoing: [], others: [] } });
  const first = buildInbox(w);
  assert.deepEqual(kinds(first), ["request"]);
  assert.equal(first.items[0].needsAnswer, true);
  assert.equal(first.items[0].unread, true);
  assert.equal(first.changed, true, "the device notes when it first saw the request");
  // Read it: no longer new, still listed (it still needs an answer).
  const read = markRead(first.memory, ["request:ask"], NOW);
  const again = buildInbox({ ...w, memory: read, now: NOW + HOUR });
  assert.equal(again.items[0].unread, false);
  assert.equal(again.items[0].at, NOW, "it keeps the time it was first noticed");
  assert.equal(again.changed, false);
});

test("someone accepting my friend request is noticed from what the device remembers", () => {
  const asking = buildInbox(world({ rel: { friends: [], incoming: [], outgoing: ["sam"], others: [] } }));
  assert.deepEqual(asking.memory.asked, ["sam"]);
  assert.deepEqual(asking.items, []);
  const yes = buildInbox(world({ rel: { friends: ["sam"], incoming: [], outgoing: [], others: [] }, memory: asking.memory, now: NOW + HOUR }));
  assert.deepEqual(kinds(yes), ["accepted"]);
  assert.equal(yes.items[0].unread, true);
  assert.deepEqual(yes.memory.asked, [], "no longer waiting on them");
  // A friend I accepted myself never says "accepted your request".
  assert.deepEqual(kinds(buildInbox(world())), []);
});

test("a withdrawn request is forgotten, but an empty first look doesn't wipe the memory", () => {
  const mem = { since: NOW - DAY, asked: ["sam"] };
  const loading = buildInbox(world({ people: new Map(), rel: { friends: [], incoming: [], outgoing: [], others: [] }, memory: mem }));
  assert.deepEqual(loading.memory.asked, ["sam"]);
  const gone = buildInbox(world({ rel: { friends: [], incoming: [], outgoing: [], others: ["sam"] }, memory: mem }));
  assert.deepEqual(gone.memory.asked, []);
});

test("a sent movie shows with its note; marking or watching it makes it not new", () => {
  const w = world();
  w.people.get("sam").sentToMe = [{ id: "sam:r1", from: "sam", to: "me", movieId: "heat-1995", note: "Watch this", at: NOW - HOUR }];
  const r = buildInbox(w);
  assert.deepEqual(kinds(r), ["sent"]);
  assert.equal(r.items[0].text, "Watch this");
  assert.equal(r.items[0].canMark, true);
  assert.equal(r.items[0].unread, true);
  const watched = buildInbox({ ...w, me: { entries: { "heat-1995": { s: "watched", r: 4, at: NOW } }, seen: {} } });
  assert.equal(watched.items[0].unread, false);
  assert.equal(watched.items[0].canMark, false);
  const added = buildInbox({ ...w, me: { entries: {}, seen: { "sam:r1": "added" } } });
  assert.equal(added.items[0].unread, false);
  // A movie that can't be shown (excluded, or unknown) never appears.
  assert.deepEqual(buildInbox({ ...w, knows: () => false }).items, []);
  // Someone who isn't a friend any more can't reach the bell.
  assert.deepEqual(buildInbox({ ...w, rel: { friends: ["kit"], incoming: [], outgoing: [], others: ["sam"] } }).items, []);
});

test("movie notes: the newest reply from the other person, and answering it counts as reading it", () => {
  const w = world({ mySent: [{ id: "me:r9", from: "me", to: "kit", movieId: "up-2009", note: "", at: NOW - 5 * DAY }] });
  w.replies = new Map([["r9", [
    { id: "a", recId: "r9", from: "kit", text: "On my list", at: NOW - 3 * DAY },
    { id: "b", recId: "r9", from: "kit", text: "Watched it. Cried.", at: NOW - 2 * HOUR },
  ]]]);
  const r = buildInbox(w);
  const reply = r.items.find((i) => i.kind === "reply");
  assert.equal(reply.text, "Watched it. Cried.");
  assert.equal(reply.more, 1);
  assert.equal(reply.who, "kit");
  assert.equal(reply.unread, true);
  w.replies.get("r9").push({ id: "c", recId: "r9", from: "me", text: "Told you", at: NOW - HOUR });
  assert.equal(buildInbox(w).items.find((i) => i.kind === "reply").unread, false);
});

test("a friend watching the movie I sent shows with their stars", () => {
  const w = world({ mySent: [{ id: "me:r9", from: "me", to: "kit", movieId: "up-2009", note: "", at: NOW - 5 * DAY }] });
  w.people.get("kit").doc.entries = { "up-2009": { s: "watched", r: 4.5, at: NOW - DAY } };
  const r = buildInbox(w);
  assert.deepEqual(kinds(r), ["watched"]);
  assert.equal(r.items[0].rating, 4.5);
  // Watched before I sent it: not news.
  w.people.get("kit").doc.entries["up-2009"].at = NOW - 9 * DAY;
  assert.deepEqual(buildInbox(w).items, []);
});

test("movie nights: invites need an answer; hosts hear answers; chat and 'starts soon' show", () => {
  const night = (over) => ({ id: "n1", host: "sam", movieId: "heat-1995", at: NOW + 3 * DAY, note: "My place", invites: [{ person: "me", reply: "invited" }, { person: "kit", reply: "going" }], comments: [], ...over });
  const invited = buildInbox(world({ nights: [night()] }));
  assert.deepEqual(kinds(invited), ["invite"]);
  assert.equal(invited.items[0].needsAnswer, true);
  assert.equal(invited.items[0].nightAt, NOW + 3 * DAY);
  // Once I answer, the invite line goes.
  const going = night({ invites: [{ person: "me", reply: "going" }] });
  assert.deepEqual(kinds(buildInbox(world({ nights: [going] }))), []);
  // The night is tomorrow morning: "starts soon".
  assert.deepEqual(kinds(buildInbox(world({ nights: [{ ...going, at: NOW + 20 * HOUR }] }))), ["soon"]);
  // Someone else's chat line.
  const chatty = { ...going, comments: [{ id: "c1", person: "sam", text: "Bring snacks", at: NOW - HOUR }] };
  const chat = buildInbox(world({ nights: [chatty] })).items[0];
  assert.equal(chat.kind, "chat");
  assert.equal(chat.text, "Bring snacks");
  // I host: each answer is a line, and a changed answer is a new line.
  const hosting = night({ host: "me", invites: [{ person: "sam", reply: "going" }, { person: "kit", reply: "no" }] });
  const h = buildInbox(world({ nights: [hosting] }));
  assert.deepEqual(kinds(h).sort(), ["rsvp", "rsvp"]);
  assert.deepEqual(h.items.map((i) => i.going).sort(), [false, true]);
  // A night that's over leaves the bell.
  assert.deepEqual(buildInbox(world({ nights: [night({ at: NOW - 6 * HOUR })] })).items, []);
});

test("PRIVACY: a friend's review reaches the bell only for a movie I've watched too", () => {
  const w = world();
  const sam = w.people.get("sam");
  sam.doc.entries = { "heat-1995": { s: "watched", r: 5, at: NOW - DAY }, "nope-2022": { s: "watched", r: 4, at: NOW - DAY } };
  sam.reviews = { "heat-1995": { text: "Seen-together review", at: NOW - DAY }, "nope-2022": { text: "SPOILER the ending", at: NOW - HOUR } };
  w.me = { entries: { "heat-1995": { s: "watched", r: 4, at: 1 } }, seen: {} };
  const r = buildInbox(w);
  assert.deepEqual(r.items.map((i) => [i.kind, i.movieId]), [["review", "heat-1995"]]);
  assert.equal(JSON.stringify(r).includes("SPOILER"), false, "a locked review's words are nowhere in the bell's data");
  // Marked but not watched is still locked.
  w.me = { entries: { "heat-1995": { s: "watched", at: 1 }, "nope-2022": { s: "want", at: 1 } }, seen: {} };
  assert.equal(JSON.stringify(buildInbox(w)).includes("SPOILER"), false);
  // Old reviews drop out.
  sam.reviews["heat-1995"].at = NOW - 20 * DAY;
  assert.deepEqual(buildInbox(w).items, []);
});

test("first run on a device: only the last few days and things needing an answer are new", () => {
  const w = world({ memory: null, firstRun: true, rel: { friends: ["sam", "kit"], incoming: ["ask"], outgoing: [], others: [] } });
  w.people.get("sam").sentToMe = [
    { id: "sam:old", from: "sam", to: "me", movieId: "heat-1995", note: "", at: NOW - 20 * DAY },
    { id: "sam:new", from: "sam", to: "me", movieId: "up-2009", note: "", at: NOW - DAY },
  ];
  w.nights = [{ id: "n1", host: "me", movieId: "heat-1995", at: NOW + 3 * DAY, note: "", invites: [{ person: "kit", reply: "going" }], comments: [] }];
  const r = buildInbox(w);
  const unread = r.items.filter((i) => i.unread).map((i) => i.key).sort();
  assert.deepEqual(unread, ["request:ask", "sent:sam:new"]);
  assert.equal(r.memory.since, NOW);
  assert.equal(unreadCount(r.items), 2);
});

test("newest first, never more than the cap, and the device's memory stays small and safe", () => {
  const w = world();
  w.people.get("sam").sentToMe = Array.from({ length: 60 }, (_, k) => ({ id: `sam:r${k}`, from: "sam", to: "me", movieId: `m${k}`, note: "", at: NOW - k * HOUR }));
  const r = buildInbox(w);
  assert.equal(r.items.length, INBOX_MAX);
  assert.equal(r.items[0].key, "sam:r0".replace(/^/, "sent:"));
  assert.ok(r.items.every((i, k) => k === 0 || r.items[k - 1].at >= i.at));
  // Junk in storage can't break it.
  assert.deepEqual(cleanMemory("nope"), { since: 0, read: {}, first: {}, asked: [] });
  assert.deepEqual(cleanMemory({ since: "x", read: { a: "y", b: 5 }, first: [], asked: [1, "ok"] }), { since: 0, read: { b: 5 }, first: {}, asked: ["ok"] });
  let mem = cleanMemory({});
  mem = markRead(mem, Array.from({ length: 900 }, (_, k) => `k${k}`), 5);
  assert.ok(Object.keys(mem.read).length <= 600);
});

test("times and wording read naturally", () => {
  assert.equal(agoShort(NOW - 20000, NOW), "Just now");
  assert.equal(agoShort(NOW - 5 * 60000, NOW), "5 min ago");
  assert.equal(agoShort(NOW - 3 * HOUR, NOW), "3 hr ago");
  assert.equal(agoShort(NOW - 30 * HOUR, NOW), "Yesterday");
  assert.equal(agoShort(NOW - 4 * DAY, NOW), "4 days ago");
  assert.match(agoShort(NOW - 20 * DAY, NOW), /Nov/);
  const w = lineWords({ kind: "sent" }, "Sam", "Heat");
  assert.equal(`${w.who} ${w.did} ${w.title}`, "Sam sent you Heat");
  assert.equal(lineWords({ kind: "rsvp", going: false }, "Kit", "Up").did, "can't make your night for");
  assert.equal(lineWords({ kind: "invite" }, "Sam", "").title, "a movie");
});

test("a challenge invite shows, needs an answer, and leaves once you've joined", () => {
  const ch = (status) => ({ id: "c1", host: "sam", name: "Spooky month", kind: "genre", target: "Horror", goal: 5, start: "2026-12-01", end: "2026-12-31",
    members: [{ person: "sam", status: "joined", progress: 0 }, { person: "me", status, progress: 0 }] });
  const invited = buildInbox(world({ challenges: [ch("invited")] }));
  assert.deepEqual(kinds(invited), ["challenge"]);
  const line = invited.items[0];
  assert.equal(line.needsAnswer, true);
  assert.equal(line.unread, true);
  assert.equal(line.who, "sam");
  const w = lineWords(line, "Sam", "");
  assert.equal(`${w.who} ${w.did} ${w.title}`, "Sam challenged you: Spooky month");
  assert.deepEqual(kinds(buildInbox(world({ challenges: [ch("joined")] }))), []);
});

test("the panel's sections: New first, then Today, This week and Earlier", () => {
  const noon = new Date(2026, 11, 11, 12).getTime();
  const items = [
    { key: "a", at: noon - 3 * DAY, unread: true },
    { key: "b", at: noon - HOUR, unread: false },
    { key: "c", at: noon - 3 * DAY, unread: false },
    { key: "d", at: noon - 20 * DAY, unread: false },
  ];
  const secs = bellSections(items, noon);
  assert.deepEqual(secs.map((x) => x.title), ["New", "Today", "This week", "Earlier"]);
  assert.deepEqual(secs.map((x) => x.items.map((i) => i.key).join()), ["a", "b", "c", "d"]);
  assert.deepEqual(bellSections([{ key: "b", at: noon, unread: false }], noon).map((x) => x.title), ["Today"], "empty sections are left out");
});

// ---- the real page ---------------------------------------------------------------
const ATTACK = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>`;
function fakeClaude() {
  const t = Date.now();
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: ["u_sam"], entries: { "heat-1995": { s: "watched", r: 4, at: 2 } } } },
      { id: "u_ask", data: { joinedAt: 1, friends: ["u_me"] } },
      { id: "u_sam", data: { joinedAt: 1, friends: ["u_me"], entries: {
        "heat-1995": { s: "watched", r: 4.5, at: t - DAY }, "nope-2022": { s: "watched", r: 4, at: t - DAY } } } },
    ],
    "people/u_sam/reviews": [
      { id: "heat-1995", data: { text: `Seen-together review ${ATTACK}`, at: t - HOUR } },
      { id: "nope-2022", data: { text: "SPOILER: the ending is ...", at: t - HOUR } },
    ],
    "people/u_sam/sent": [{ id: "r1", data: { to: "u_me", movieId: "up-2009", note: `You'll love it ${ATTACK}`, at: t - 2 * HOUR } }],
    movies: [],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { setTimeout(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: id === "u_sam" ? "Sam" : ATTACK, avatarUrl: "" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function openPage({ claude = true, url = "https://moviemarkey.test/#home" } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const dom = new JSDOM(await readFile(new URL("../dist/index.html", import.meta.url), "utf8"), {
    url, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { if (claude) window.claude = fakeClaude(); },
  });
  await wait(400);
  return { dom, window: dom.window, doc: dom.window.document, errors };
}

test("real page: the bell counts what's new, opening it reads nothing, tapping a line reads that line", async () => {
  const { window, doc, errors } = await openPage();
  try {
    const wrap = doc.querySelector("#bell-wrap");
    const bell = doc.querySelector("#bell");
    const badge = doc.querySelector("#bell-badge");
    // Friends' movies, reviews and sent movies arrive one after another: wait for all three
    // (a slow GitHub runner can take longer than the page's first half second).
    for (let i = 0; i < 50 && badge.textContent !== "3"; i += 1) await wait(100);
    assert.equal(wrap.hidden, false, "the bell shows once you're on the shared site");
    assert.equal(badge.hidden, false);
    assert.equal(badge.textContent, "3", "a request, a sent movie and a readable review");
    assert.equal(bell.getAttribute("aria-label"), "Notifications, 3 new");
    assert.equal(doc.querySelector("#bell-panel").hidden, true);

    bell.click();
    await wait(60);
    const panel = doc.querySelector("#bell-panel");
    assert.equal(panel.hidden, false);
    assert.equal(bell.getAttribute("aria-expanded"), "true");
    assert.equal(doc.activeElement, panel, "the keyboard's cursor moves into the list");
    const lines = [...panel.querySelectorAll(".bell-i")];
    assert.deepEqual(lines.map((l) => l.dataset.kind).sort(), ["request", "review", "sent"]);
    assert.ok(lines.every((l) => l.classList.contains("new")));
    assert.equal(panel.querySelector(".bell-count").textContent, "3 new");
    assert.equal(badge.textContent, "3", "a quick peek doesn't read anything");
    assert.equal(doc.title.startsWith("(3) "), true, "the browser tab counts the bell");
    // The old Home and Friends numbers are gone: the bell is the only count.
    assert.equal(doc.querySelector("#inbox-badge, #friends-badge, .nbadge"), null);
    const text = panel.textContent;
    assert.match(text, /Sam sent you Up/);
    assert.match(text, /You'll love it/);
    assert.match(text, /Sam reviewed Heat/);
    assert.match(text, /wants to be friends/);
    // The spoiler gate: Nope's review (I haven't watched it) is nowhere in the bell.
    assert.equal(text.includes("SPOILER"), false);
    assert.equal(panel.innerHTML.includes("nope-2022"), false);
    // Attack text in a name, a note and a review stays text.
    assert.equal(window.__pwned, undefined);
    assert.equal(panel.querySelectorAll("img[onerror], script").length, 0);
    // The request can be answered right there, with the site's own Accept.
    assert.ok(panel.querySelector('[data-kind="request"] [data-action="friend-add"][data-id="u_ask"]'));
    assert.ok(panel.querySelector('[data-kind="request"] [data-action="friend-ignore"][data-id="u_ask"]'));
    assert.ok(panel.querySelector('[data-kind="sent"] [data-action="inbox-add"][data-id="up-2009"]'));

    // Mark all read: the number clears, and what was read is remembered on this device.
    panel.querySelector("[data-bell-all]").click();
    await wait(60);
    assert.equal(badge.hidden, true);
    assert.equal(panel.querySelectorAll(".bell-i.new").length, 0);
    assert.equal(panel.querySelector("[data-bell-all]"), null, "nothing left to mark");
    assert.equal(doc.title.startsWith("("), false);
    const kept = JSON.parse(window.localStorage.getItem("moviemarkey:bell:u_me"));
    assert.equal(Object.keys(kept.read).length, 3);

    // Esc puts it away and gives the cursor back to the bell.
    panel.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(panel.hidden, true);
    assert.equal(doc.activeElement, bell);
    assert.equal(bell.getAttribute("aria-expanded"), "false");

    // Open again: nothing is new now, everything sits under when it happened.
    bell.click();
    await wait(60);
    assert.equal(panel.querySelectorAll(".bell-i.new").length, 0);
    assert.match(panel.querySelector(".bell-sec").textContent, /^(Today|This week)$/);

    // Ignore the request: its line leaves.
    panel.querySelector('[data-action="friend-ignore"]').click();
    await wait(150);
    assert.equal(panel.hidden, false, "answering doesn't close the list");
    assert.equal(panel.querySelector('[data-kind="request"]'), null);

    // A line that's about a movie opens that movie and puts the list away.
    panel.querySelector('[data-kind="sent"] .bell-main').click();
    await wait(150);
    assert.equal(panel.hidden, true);
    assert.match(doc.querySelector("#sheet .sheet")?.textContent || "", /Up/);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("real page: a tap outside closes the bell, and changing tab does too", async () => {
  const { window, doc, errors } = await openPage();
  try {
    const panel = doc.querySelector("#bell-panel");
    doc.querySelector("#bell").click();
    await wait(40);
    assert.equal(panel.hidden, false);
    doc.querySelector("#view").click();
    assert.equal(panel.hidden, true);
    doc.querySelector("#bell").click();
    await wait(40);
    window.location.hash = "#library";
    await wait(120);
    assert.equal(panel.hidden, true);
    // The request's line goes to the Friends tab.
    doc.querySelector("#bell").click();
    await wait(40);
    panel.querySelector('[data-kind="request"] .bell-main').click();
    await wait(150);
    assert.equal(window.location.hash, "#friends");
    // Only the line you tapped is read; the other two are still new.
    const kept = JSON.parse(window.localStorage.getItem("moviemarkey:bell:u_me"));
    assert.deepEqual(Object.keys(kept.read), ["request:u_ask"]);
    assert.equal(doc.querySelector("#bell-badge").textContent, "2");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("real page: no bell when movies are saved on this device only (nobody can reach you)", async () => {
  const { window, doc, errors } = await openPage({ claude: false });
  try {
    assert.equal(doc.querySelector("#bell-wrap").hidden, true);
    assert.equal(doc.querySelector(".gear") !== null, true);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("the website has the bell too, and the privacy pages say what it keeps on the device", async () => {
  const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
  const doc = new JSDOM(await read("dist/v2/index.html")).window.document;
  assert.ok(doc.querySelector("header #bell-wrap[hidden] #bell svg"), "in the header, hidden until you're signed in");
  assert.equal(doc.querySelector("#bell-panel").getAttribute("role"), "dialog");
  assert.match(await read("site/privacy.html"), /notification bell keeps a note/);
  assert.match(await read("src/ui/privacy.js"), /Which notifications in the bell you've already seen/);
  // "Read" lives on the device: the bell's code never asks the store to save anything.
  const bell = await read("src/ui/bell.js");
  assert.equal(/store\.(patchMe|setSeen|save|send)/.test(bell), false);
  assert.match(await read("src/ui/settings-events.js"), /"sign-out": \(\) => \{ clearRecent\(\); forgetBell\(\);/);
});
