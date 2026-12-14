// Friends tab, laid out like a social app (NOD-461):
//   you           your picture, name, friend count, Edit profile, your friend link and QR code
//   invited card  opened someone's friend link? Their name and one Add button
//   requests      Accept (or Accept all), straight away, or Block
//   find box      near the top, like a social app's "Add friends" search (NOD-465)
//   friends row   everyone's picture in a row you can swipe; tap one to open their profile
//   Feed | Friends  a switch (NOD-483). Both halves are drawn; the one not picked is hidden.
//     Feed        your own and your friends' marks, ratings and reviews, newest first
//     Friends     find box, movie nights, your friends, waiting, add friends
import { esc, avatar, starText, timeAgo, ICONS, whoTap, emptyState } from "../dom.js";
import { activityFeed, matchWord, watchTogether, MAX_PEOPLE } from "../../logic/friends.js";
import { friendView } from "../../logic/privacy.js";
import { sortFriends, bestMatch, lastActive, feedOfKind, FEED_KINDS, snippet } from "../../logic/friend-lists.js";
import { invitedBy } from "../../v2/friend-link.js";
import { qrSvg } from "../../logic/qr.js";
import { friendProfile, blockConfirm } from "./friend-profile.js";
import { nightsSection } from "../nights.js";
import { reactBar } from "../reactions.js";

const FEED_FIRST = 8;   // lines of the Feed before "Show more"
const FIRST_PEOPLE = 6; // people listed under Add friends before "Show all"
const FRESH = 3 * 24 * 3600 * 1000; // active this recently: a gold ring round their picture

// Whose page is open, if any: a friend, or someone whose page is open to everyone.
const openPerson = (ctx) => ctx.ui.friend && (ctx.friends.find((f) => f.id === ctx.ui.friend) || ctx.publicPeople.find((f) => f.id === ctx.ui.friend));

// A friend's page as a part (ui/parts.js): one element, written in a step of its own and
// put on the page a few pieces per frame (NOD-517). The Friends list and Feed answer null:
// they're light, and are drawn the plain way.
export function friendsParts(ctx) {
  const open = openPerson(ctx);
  return open ? [{ key: "profile", html: friendProfile(ctx, open) }] : null;
}

export function friendsView(ctx) {
  const open = openPerson(ctx);
  if (open) return friendProfile(ctx, open);
  if (ctx.state.mode === "local") {
    return `<section class="sec"><div class="sec-h"><h2>Friends</h2></div>
      ${emptyState({ title: "Friends need the real site", text: "Friends work on the published page when you're signed in. Right now your movies are saved on this device only.", mood: "think" })}</section>`;
  }
  const { rel } = ctx;
  const web = ctx.state.platform === "web";
  const waiting = rel.outgoing.filter(notOnCard(ctx));
  const nights = nightsSection(ctx);
  // Typing in the find box only makes sense on the Friends side, so a search keeps you there.
  const onFeed = ctx.ui.friendsView !== "list" && !(ctx.ui.peopleQ || "").trim();
  return `<section class="sec">
    <div class="sec-h"><h2>Friends</h2></div>
    ${meCard(ctx, web)}
    ${qrCard(ctx, "top")}
    ${ctx.ui.friendLink ? `<input class="field" readonly value="${esc(ctx.ui.friendLink)}" aria-label="Your friend link">` : ""}
    ${invitedCard(ctx)}
    ${requests(ctx)}
    ${friendsRow(ctx, web)}
    ${viewSwitch(ctx, onFeed)}
    <div class="fr-pane" id="fr-feed" role="region" aria-label="Feed"${onFeed ? "" : " hidden"}>${activity(ctx)}</div>
    <div class="fr-pane" id="fr-list" role="region" aria-label="Friends"${onFeed ? " hidden" : ""}>
    ${findBox(ctx)}
    ${foundByName(ctx)}
    ${nights}
    ${yourFriends(ctx)}
    ${waiting.length ? `<h3 class="h3">Waiting for them to accept</h3><ul class="people">${waiting.map((id) => personRow(ctx, id, `
      <button class="btn sm" data-action="friend-remove" data-id="${esc(id)}">Cancel</button>`, "request sent")).join("")}</ul>` : ""}
    ${addFriends(ctx)}
    ${web ? "" : invite()}
    </div>
  </section>`;
}

// The Feed | Friends switch, in the same clear glass as the nav. Both halves are on the page;
// a tap only swaps which one is hidden (friends-events.js), so nothing is fetched again.
//
// If you do this: draw only the picked half
// Then this happens: the find box loses what you typed when you flip back and forth.
function viewSwitch(ctx, onFeed) {
  const n = ctx.friends.length;
  return `<div class="fr-switch" role="group" aria-label="Feed or friends">
    <button data-fr-view="feed" aria-pressed="${onFeed}" aria-controls="fr-feed">Feed</button>
    <button data-fr-view="list" aria-pressed="${!onFeed}" aria-controls="fr-list">Friends${n ? `<b>${n}</b>` : ""}</button>
  </div>`;
}

// You, at the top, the way a social app shows your own profile: picture, name, counts,
// and the buttons to change it or bring people in. The friend link and QR code live here
// only (they used to show twice: here and again in an Invite box at the bottom).
function meCard(ctx, web) {
  const me = ctx.profileOf(ctx.state.meId);
  const named = me.name && me.name !== "Someone";
  const watched = Object.values(ctx.state.me.entries || {}).filter((e) => e?.s === "watched").length;
  const n = ctx.friends.length;
  const edit = ctx.store?.canEditProfile?.();
  return `<div class="fr-me">
    ${edit ? `<button class="fr-me-pic" data-action="profile-edit" aria-label="Change your picture">${avatar({ ...me, name: named ? me.name : "You" }, true)}</button>` : avatar({ ...me, name: named ? me.name : "You" }, true)}
    <div class="fr-me-t"><strong>${esc(named ? me.name : "You")}</strong>
      <span class="fr-me-stats"><span><b>${n}</b> friend${n === 1 ? "" : "s"}</span><span><b>${watched}</b> watched</span></span></div>
    <span class="btns fr-me-btns">
      ${edit ? `<button class="btn sm" data-action="profile-edit">${ICONS.pen}<span>Edit profile</span></button>` : ""}
      ${web ? `<button class="btn sm ${inviteAsks(ctx) ? "see-through" : "pri"}" data-action="copy-friend-link">${ICONS.plus}<span>${shareWord()} my friend link</span></button>${qrButton(ctx, "top", "btn sm")}` : ""}
    </span>
  </div>`;
}

// Every friend's picture in one row you can swipe, newest-active first. A gold ring means
// they've been active in the last 3 days. One tap opens their profile.
function friendsRow(ctx, web) {
  if (!ctx.friends.length) {
    return web ? emptyState({ cls: "fr-none", small: true, mood: "happy", title: "No friends yet", text: "Share your friend link, or show your QR code to someone next to you." }) : "";
  }
  const now = Date.now();
  const list = sortFriends(ctx.friends, "active", ctx.nameOf);
  return `<ul class="fr-row" aria-label="Your friends">${list.map((f) => {
    const p = ctx.profileOf(f.id);
    const fresh = now - (lastActive(f.entries) || 0) < FRESH;
    return `<li><button class="fr-face${fresh ? " fr-fresh" : ""}" data-friend="${esc(f.id)}" aria-label="Open ${esc(p.name)}'s profile">
      ${avatar(p, true)}<span>${esc(p.name.split(" ")[0])}</span></button></li>`;
  }).join("")}</ul>`;
}

// One box for both: your friends and people you could add. On the website it also looks
// up names in the database (ui.peopleFound), so it always shows there.
const canFind = (ctx) => ctx.state.platform === "web" && Boolean(ctx.store?.canBlock?.());
function findBox(ctx) {
  const others = ctx.rel.others.filter(notOnCard(ctx));
  if (!canFind(ctx) && ctx.friends.length + others.length < 2) return "";
  const words = canFind(ctx) ? "Search a name to add someone" : "Find a friend or someone new";
  return `<label class="search small fr-find" for="people-q"><span class="sr">${words}</span>
    <input id="people-q" type="search" autocomplete="off" placeholder="${words}" value="${esc(ctx.ui.peopleQ)}"></label>`;
}

// People found by name (NOD-465): only people who turned on "Let people find me by name"
// in Settings, never anyone blocked. Anyone already in a list below is left out here, so
// nobody shows twice.
function foundByName(ctx) {
  const f = ctx.ui.peopleFound;
  const q = ctx.ui.peopleQ.trim();
  if (!canFind(ctx) || !f || f.q !== q || q.length < 3) return "";
  const known = new Set([...ctx.rel.friends, ...ctx.rel.incoming, ...ctx.rel.outgoing, ...ctx.rel.others, ctx.state.meId]);
  const list = f.people.filter((p) => !known.has(p.id));
  if (!list.length) return "";
  return `<h3 class="h3">People named “${esc(q)}”</h3>
    <ul class="people fr-found">${list.map((p) => `<li class="prow">
      ${avatar(p)}
      <span class="hit-b"><strong>${esc(p.name || "Someone")}</strong></span>
      <span class="btns tight"><button class="btn sm see-through" data-action="friend-add" data-id="${esc(p.id)}">${ICONS.plus}<span>Add</span></button></span>
    </li>`).join("")}</ul>`;
}

const matches = (ctx, id) => {
  const q = (ctx.ui.peopleQ || "").trim().toLowerCase();
  return !q || ctx.nameOf(id).toLowerCase().includes(q);
};

const shareWord = () => (typeof navigator !== "undefined" && navigator.share ? "Share" : "Copy");

// Whoever is on the invited card at the top is left out of the lists under it.
//
// If you do this: forget this filter on one of the lists (requests, waiting, add friends)
// Then this happens: the same person shows twice on the page, on the card and in that list.
const notOnCard = (ctx) => (id) => id !== invitedBy() || ctx.ui.inviteHidden;

// True when the invited card shows its red Add/Accept button. Then your own friend-link button
// steps down to clear glass, so the screen keeps one red button (NOD-492).
function inviteAsks(ctx) {
  const id = invitedBy();
  const { rel } = ctx;
  return Boolean(id) && !ctx.ui.inviteHidden && id !== ctx.state.meId && !rel.friends.includes(id) && !rel.outgoing.includes(id);
}

// You opened someone's friend link: show them first, with one button.
function invitedCard(ctx) {
  const id = invitedBy();
  const { rel } = ctx;
  if (!id || ctx.ui.inviteHidden || id === ctx.state.meId || rel.friends.includes(id)) return "";
  const p = ctx.profileOf(id);
  const name = esc(p.name);
  if (rel.outgoing.includes(id)) {
    return `<div class="invited">${avatar(p, true)}<div class="hit-b"><strong>Request sent to ${name}</strong>
      <span class="meta">You'll be friends as soon as they accept. They'll see it on their Friends tab.</span>
      <span class="btns"><button class="link" data-action="friend-remove" data-id="${esc(id)}">Cancel request</button></span></div></div>`;
  }
  const accept = rel.incoming.includes(id);
  return `<div class="invited">${avatar(p, true)}<div class="hit-b"><strong>${name} invited you</strong>
      <span class="meta">Be friends to see each other's taste and send recommendations.</span>
      <span class="btns"><button class="btn pri" data-action="friend-add" data-id="${esc(id)}">${ICONS.plus}<span>${accept ? "Accept" : "Add"} ${name}</span></button>
      <button class="link" data-action="invite-hide">Not now</button></span></div></div>`;
}

function requests(ctx) {
  const { incoming } = ctx.rel;
  const list = incoming.filter(notOnCard(ctx));
  if (!list.length) return "";
  return `<div class="sec-h sub-h"><h3 class="h3">Friend requests</h3>
    ${list.length > 1 ? `<button class="btn sm see-through" data-action="friend-accept-all">Accept all ${list.length}</button>` : ""}</div>
    <ul class="people">${list.map((id) => ctx.ui.blockAsk === id ? `<li>${blockConfirm(ctx, id)}</li>` : personRow(ctx, id, `
      <button class="btn sm see-through" data-action="friend-add" data-id="${esc(id)}">Accept</button>
      <button class="btn sm" data-action="friend-ignore" data-id="${esc(id)}">Ignore</button>
      ${ctx.store?.canBlock?.() ? `<button class="btn sm fr-block-b" data-action="block-ask" data-id="${esc(id)}">Block</button>` : ""}`, "wants to be friends")).join("")}</ul>`;
}


// Everyone you could add. The find box above narrows this list and Your friends.
function addFriends(ctx) {
  const others = ctx.rel.others.filter(notOnCard(ctx));
  const q = ctx.ui.peopleQ.trim();
  if (!others.length) return q && !ctx.friends.some((f) => matches(ctx, f.id)) ? noOne(q, ctx) : "";
  const found = others.filter((id) => matches(ctx, id));
  const shown = q || ctx.ui.peopleAll ? found : found.slice(0, FIRST_PEOPLE);
  if (!found.length) return ctx.friends.some((f) => matches(ctx, f.id)) ? "" : noOne(q, ctx);
  return `<h3 class="h3">Add friends</h3>
    <ul class="people">${shown.map((id) => personRow(ctx, id, `
      ${ctx.publicPeople.some((p) => p.id === id) ? `<button class="btn sm" data-friend="${esc(id)}">View</button>` : ""}
      <button class="btn sm" data-action="friend-add" data-id="${esc(id)}">${ICONS.plus}<span>Add</span></button>`, tasteHint(ctx, id))).join("")}</ul>
    ${!q && found.length > shown.length ? `<button class="link" data-action="people-all">Show all ${found.length}</button>` : ""}`;
}

const noOne = (q, ctx) => {
  // Still looking it up in the database, or it found someone: say nothing yet.
  const f = ctx?.ui.peopleFound;
  if (ctx && canFind(ctx) && q.length >= 3 && (!f || f.q !== q.trim() || foundByName(ctx))) return "";
  const why = ctx && canFind(ctx) ? " Only people who turned on “Let people find me by name” show up." : "";
  return emptyState({ cls: "fr-noone", small: true, mood: "think", title: `No one called “${esc(q)}” here yet.`, text: `${why} Send them your friend link instead.`.trim() });
};

// Only the Claude version (v1) needs this: the website's friend link sits in your card at the top.
function invite() {
  return `<div class="invite">
      <h3>Invite people</h3>
      <p class="sub">Open the Share menu on this page and invite friends by email as <b>Editor</b>. Editor is the level that lets them save their own movies. They need a free Claude account to sign in. Once they're here, they show up under <b>Add friends</b>.</p>
      <p class="sub">Editors can also change the page itself, so only invite people you trust.</p>
    </div>`;
}

// Your friend link as a QR code, for adding someone who is standing next to you.
// One "QR code" button, in your card at the top; the code opens under it.
// ctx.ui.friendQr is { link, at } while it's open.
//
// If you do this: build the picture with an outside "QR maker" website instead of logic/qr.js
// Then this happens: that website gets sent your friend link, which breaks the promise
// that the code is drawn by the page itself and nothing leaves your browser.
const qrOpen = (ctx, at) => ctx.ui.friendQr?.at === at;

function qrButton(ctx, at, cls) {
  return `<button class="${cls}" data-action="friend-qr" data-at="${at}" aria-expanded="${qrOpen(ctx, at)}">${qrOpen(ctx, at) ? "Hide QR code" : "Show QR code"}</button>`;
}

function qrCard(ctx, at) {
  if (!qrOpen(ctx, at)) return "";
  const svg = qrSvg(ctx.ui.friendQr.link, { label: "QR code of your friend link" });
  if (!svg) return "";
  return `<div class="qr-card">${svg}
    <p class="sub"><b>Scan to add me.</b> Your friend points their phone camera at this and taps the link that pops up. It opens your friend link.</p></div>`;
}

// A line about someone's taste, only for people whose profile is open to everyone.
function tasteHint(ctx, id) {
  const p = ctx.publicPeople.find((x) => x.id === id);
  if (!p || !p.taste.watchedCount) return "";
  return `${p.taste.watchedCount} watched${p.taste.genres[0] ? ` · loves ${p.taste.genres[0].name}` : ""}`;
}

function personRow(ctx, id, buttons, note) {
  const p = ctx.profileOf(id);
  return `<li class="prow">
    ${avatar(p)}
    <span class="hit-b"><strong>${esc(p.name)}</strong>${note ? `<span class="meta">${esc(note)}</span>` : ""}</span>
    <span class="btns tight">${buttons}</span>
  </li>`;
}

// Your friends, with a choice of order once there are enough of them to need one.
const SORTS = [["match", "Best match"], ["name", "A to Z"], ["active", "Lately active"]];
const SORT_FROM = 3; // friends before the order buttons show
function yourFriends(ctx) {
  if (!ctx.friends.length) return "";
  const how = SORTS.some(([k]) => k === ctx.ui.friendSort) ? ctx.ui.friendSort : "match";
  const list = sortFriends(ctx.friends, how, ctx.nameOf).filter((f) => matches(ctx, f.id));
  if (!list.length) return "";
  const best = bestMatch(ctx.friends);
  return `<div class="sec-h sub-h"><h3 class="h3">Your friends</h3>
    ${ctx.friends.length >= SORT_FROM ? `<div class="seg small fr-sort" role="group" aria-label="Order of your friends">${SORTS.map(([k, v]) => `<button data-fr-sort="${k}" aria-pressed="${how === k}">${v}</button>`).join("")}</div>` : ""}</div>
    <ul class="people">${list.map((f) => friendRow(ctx, f, f.id === best)).join("")}</ul>
    ${ctx.friends.length >= MAX_PEOPLE ? `<p class="fr-cap">${ICONS.alert}<span>MovieMarkey reads reviews for up to ${MAX_PEOPLE - 1} friends at once, so some of your friends' reviews won't show here.</span></p>` : ""}`;
}

function friendRow(ctx, f, best = false) {
  const p = ctx.profileOf(f.id);
  const seen = lastActive(f.entries);
  const together = watchTogether(ctx.state.me.entries, f.entries).filter((m) => ctx.byId.has(m)).length;
  const more = [seen ? `Active ${timeAgo(seen)}` : "", together ? `${together} to watch together` : ""].filter(Boolean).join(" · ");
  const match = f.match.score != null
    ? `<b class="match">${f.match.score}%</b>
      <span class="match-bar" aria-hidden="true"><span style="width:${f.match.score}%"></span></span>
      <span class="meta">${matchWord(f.match.score)} · ${f.match.shared} shared</span>`
    : `<span class="meta">Match after 3 shared ratings${f.match.shared ? ` (${f.match.shared} so far)` : ""}</span>`;
  return `<li><button class="person" data-friend="${esc(f.id)}">
    ${avatar(p)}
    <span class="hit-b"><strong>${esc(p.name)}${best ? ` <span class="best-tag">Best match</span>` : ""}</strong>
      <span class="meta">${f.taste.watchedCount} watched${f.taste.genres[0] ? ` · loves ${esc(f.taste.genres[0].name)}` : ""}</span>
      ${more ? `<span class="meta fr-more">${esc(more)}</span>` : ""}</span>
    <span class="mcol">${match}</span>
    <span class="fr-go" aria-hidden="true">›</span>
  </button></li>`;
}

const VERBS = { rated: "rated", watched: "watched", marked: "marked", reviewed: "reviewed" };

const FILTER_FROM = 4; // lines of the feed before the kind buttons show

// The Feed: you and your friends together, newest first. Only what is already saved:
// marks, ratings and reviews (yours from state.myReviews, theirs through friendView).
function activity(ctx) {
  const meId = ctx.state.meId;
  const people = [
    { id: meId, entries: ctx.state.me.entries, reviews: ctx.state.myReviews || {} },
    ...ctx.friends.map((f) => ({ id: f.id, entries: f.entries, reviews: ctx.state.people.get(f.id)?.reviews })),
  ];
  // A friend's "marked" line only shows when it's a movie you've marked too (Titus, Dec 14):
  // their whole watchlist was noise; a shared one is a movie night waiting to happen.
  const mine = ctx.state.me.entries || {};
  const worthIt = (e) => e.who === meId || e.kind !== "marked" || mine[e.movieId]?.s === "want";
  const everything = activityFeed(people, ctx.state.me.entries, { limit: 80 }).filter((e) => ctx.byId.has(e.movieId) && worthIt(e)).slice(0, 40);
  // Nothing from anyone in the last 30 days: say so instead of leaving a gap.
  if (!everything.length) {
    return emptyState({ small: true, title: "Nothing in your feed yet", text: ctx.friends.length
      ? "Rate, mark or review a movie and it shows up here, next to your friends' news from the last 30 days."
      : "Rate, mark or review a movie and it shows up here. Add friends and their news joins it." });
  }
  const kind = FEED_KINDS.some(([k]) => k === ctx.ui.feedKind) ? ctx.ui.feedKind : "all";
  const all = feedOfKind(everything, kind);
  const feed = ctx.ui.feedAll ? all : all.slice(0, FEED_FIRST);
  // A review shows its first lines right here (friends read all of each other's
  // reviews, NOD-479). A friend's goes through friendView like everywhere else.
  const gates = new Map();
  const readable = (e) => {
    if (e.kind !== "reviewed") return "";
    if (!gates.has(e.who)) {
      const p = people.find((x) => x.id === e.who);
      gates.set(e.who, new Map(friendView(p.entries, p.reviews).rows.map((r) => [r.movieId, r])));
    }
    const row = gates.get(e.who).get(e.movieId);
    return row && row.review ? snippet(row.review) : "";
  };
  const chips = everything.length >= FILTER_FROM ? `<div class="fchips fr-kinds" role="group" aria-label="Kind of news">${FEED_KINDS.map(([k, v]) => `<button class="chip${kind === k ? " on" : ""}" data-fr-feed="${k}" aria-pressed="${kind === k}">${v}</button>`).join("")}</div>` : "";
  if (!feed.length) return `${chips}${emptyState({ small: true, title: "Nothing of that kind in the last 30 days", actions: `<button class="btn sm" data-fr-feed="all">Show all news</button>` })}`;
  return `${chips}<ul class="feed">${feed.map((e) => {
    const m = ctx.byId.get(e.movieId);
    const you = e.who === meId;
    const myEntry = ctx.state.me.entries[e.movieId];
    const extra = e.kind === "rated" ? ` <span class="gold">${esc(starText(e.rating))}</span>${!you && myEntry?.s === "watched" && myEntry.r ? ` <span class="meta">(you: ${esc(starText(myEntry.r))})</span>` : ""}`
      : "";
    const words = readable(e);
    // Reactions: only on a friend's line (you don't react to yourself). On a review line
    // only when you can read it; on the rest, the mark itself.
    const name = ctx.nameOf(e.who);
    const bar = you ? ""
      : e.kind === "reviewed"
        ? (words ? reactBar(ctx, { owner: e.who, movieId: m.id, target: "review", about: `${name}'s review of ${m.title}` }) : "")
        : reactBar(ctx, { owner: e.who, movieId: m.id, target: "mark", about: `${name}'s ${e.kind === "rated" ? "rating" : e.kind === "marked" ? "mark" : "watch"} of ${m.title}` });
    const face = you ? avatar(ctx.profileOf(meId)) : whoTap(ctx, e.who, avatar(ctx.profileOf(e.who)));
    const who = you ? "You" : whoTap(ctx, e.who, esc(name));
    const cls = [bar ? "has-rct" : "", you ? "feed-you" : ""].filter(Boolean).join(" ");
    return `<li${cls ? ` class="${cls}"` : ""}><button class="feed-i" data-open="${esc(m.id)}">
      ${face}
      <span class="feed-t"><b>${who}</b> ${VERBS[e.kind]} <b>${esc(m.title)}</b>${extra}${words ? `<span class="feed-q">“${esc(words)}”</span>` : ""}</span>
      <span class="meta">${esc(timeAgo(e.at))}</span></button>${bar}</li>`;
  }).join("")}</ul>${all.length > feed.length ? `<button class="link" data-action="feed-more">Show ${all.length - feed.length} more</button>`
    : ctx.ui.feedAll && all.length > FEED_FIRST ? `<button class="link" data-action="feed-less">Show fewer</button>` : ""}`;
}
