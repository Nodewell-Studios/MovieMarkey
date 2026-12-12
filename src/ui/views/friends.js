// Friends tab, built so adding someone takes as few taps as possible:
//   invited card    opened someone's friend link? Their name and one Add button, at the top
//   requests        Accept (or Accept all), straight away
//   group picker    "Watching with friends?" opens it (ui/views/group-pick.js)
//   Lately          friends' activity
//   your friends    with taste match
//   add friends     a box to find people by name, the first few people, "Show all"
//   invite          your friend link (v2) or how to invite (v1). At the top until you have
//                   a friend, then at the bottom.
import { esc, avatar, starText, timeAgo, ICONS } from "../dom.js";
import { activityFeed, matchWord, watchTogether } from "../../logic/friends.js";
import { friendView } from "../../logic/privacy.js";
import { sortFriends, bestMatch, lastActive, feedOfKind, FEED_KINDS, snippet } from "../../logic/friend-lists.js";
import { invitedBy } from "../../v2/friend-link.js";
import { qrSvg } from "../../logic/qr.js";
import { friendProfile } from "./friend-profile.js";
import { nightsSection } from "../nights.js";
import { groupPromo } from "./group-pick.js";

const FEED_FIRST = 6;   // lines of Lately before "Show more"
const FIRST_PEOPLE = 6; // people listed under Add friends before "Show all"

export function friendsView(ctx) {
  const open = ctx.ui.friend && (ctx.friends.find((f) => f.id === ctx.ui.friend) || ctx.publicPeople.find((f) => f.id === ctx.ui.friend));
  if (open) return friendProfile(ctx, open);
  if (ctx.state.mode === "local") {
    return `<section class="sec"><div class="sec-h"><h2>Friends</h2></div>
      <p class="empty">Friends work on the published page when you're signed in. Right now your movies are saved on this device only.</p></section>`;
  }
  const { rel } = ctx;
  const web = ctx.state.platform === "web";
  const none = !ctx.friends.length;
  const waiting = rel.outgoing.filter(notOnCard(ctx));
  return `<section class="sec">
    <div class="sec-h"><h2>Friends</h2>
      <span class="sec-tools"><span class="count">${ctx.friends.length}</span>
      ${web ? `${qrButton(ctx, "top", "btn sm")}<button class="btn sm pri" data-action="copy-friend-link">${ICONS.plus}<span>${shareWord()} my friend link</span></button>` : ""}</span></div>
    ${qrCard(ctx, "top")}
    ${ctx.ui.friendLink ? `<input class="field" readonly value="${esc(ctx.ui.friendLink)}" aria-label="Your friend link">` : ""}
    ${invitedCard(ctx)}
    ${requests(ctx)}
    ${groupPromo(ctx)}
    ${nightsSection(ctx)}
    ${none ? invite(ctx) : ""}
    ${activity(ctx)}
    ${none ? "" : yourFriends(ctx)}
    ${waiting.length ? `<h3 class="h3">Waiting for them to accept</h3><ul class="people">${waiting.map((id) => personRow(ctx, id, `
      <button class="btn sm" data-action="friend-remove" data-id="${esc(id)}">Cancel</button>`, "request sent")).join("")}</ul>` : ""}
    ${addFriends(ctx)}
    ${none ? "" : invite(ctx)}
  </section>`;
}

const shareWord = () => (typeof navigator !== "undefined" && navigator.share ? "Share" : "Copy");

// Whoever is on the invited card at the top is left out of the lists under it.
//
// If you do this: forget this filter on one of the lists (requests, waiting, add friends)
// Then this happens: the same person shows twice on the page, on the card and in that list.
const notOnCard = (ctx) => (id) => id !== invitedBy() || ctx.ui.inviteHidden;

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
    ${list.length > 1 ? `<button class="btn sm pri" data-action="friend-accept-all">Accept all ${list.length}</button>` : ""}</div>
    <ul class="people">${list.map((id) => personRow(ctx, id, `
      <button class="btn sm pri" data-action="friend-add" data-id="${esc(id)}">Accept</button>
      <button class="btn sm" data-action="friend-ignore" data-id="${esc(id)}">Ignore</button>`, "wants to be friends")).join("")}</ul>`;
}

// Everyone you could add, with a box to find someone by name.
function addFriends(ctx) {
  const others = ctx.rel.others.filter(notOnCard(ctx));
  if (!others.length) return "";
  const q = ctx.ui.peopleQ.trim().toLowerCase();
  const found = q ? others.filter((id) => ctx.nameOf(id).toLowerCase().includes(q)) : others;
  const shown = q || ctx.ui.peopleAll ? found : found.slice(0, FIRST_PEOPLE);
  return `<h3 class="h3">Add friends</h3>
    ${others.length > FIRST_PEOPLE ? `<label class="search small" for="people-q"><span class="sr">Find someone</span>
      <input id="people-q" type="search" autocomplete="off" placeholder="Find someone by name" value="${esc(ctx.ui.peopleQ)}"></label>` : ""}
    ${shown.length ? `<ul class="people">${shown.map((id) => personRow(ctx, id, `
      ${ctx.publicPeople.some((p) => p.id === id) ? `<button class="btn sm" data-friend="${esc(id)}">View</button>` : ""}
      <button class="btn sm" data-action="friend-add" data-id="${esc(id)}">${ICONS.plus}<span>Add</span></button>`, tasteHint(ctx, id))).join("")}</ul>`
      : `<p class="empty">No one called “${esc(ctx.ui.peopleQ.trim())}” here yet. Send them your friend link instead.</p>`}
    ${!q && found.length > shown.length ? `<button class="link" data-action="people-all">Show all ${found.length}</button>` : ""}`;
}

function invite(ctx) {
  if (ctx.state.platform === "web") {
    return `<div class="invite">
      <h3>Invite people</h3>
      <p class="sub">Send someone your friend link (Messages, Snapchat, anywhere). When they open it and sign in, your name is waiting at the top of their Friends tab with one <b>Add</b> button. Accept their request and you're friends.</p>
      <span class="btns"><button class="btn pri" data-action="copy-friend-link">${shareWord()} my friend link</button>
      ${qrButton(ctx, "invite", "btn")}</span>
      ${qrCard(ctx, "invite")}
    </div>`;
  }
  return `<div class="invite">
      <h3>Invite people</h3>
      <p class="sub">Open the Share menu on this page and invite friends by email as <b>Editor</b>. Editor is the level that lets them save their own movies. They need a free Claude account to sign in. Once they're here, they show up under <b>Add friends</b>.</p>
      <p class="sub">Editors can also change the page itself, so only invite people you trust.</p>
    </div>`;
}

// Your friend link as a QR code, for adding someone who is standing next to you.
// There are two "QR code" buttons (top of the tab, and the Invite box). The code opens
// under the one you pressed. ctx.ui.friendQr is { link, at } while it's open.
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
  const how = SORTS.some(([k]) => k === ctx.ui.friendSort) ? ctx.ui.friendSort : "match";
  const list = sortFriends(ctx.friends, how, ctx.nameOf);
  const best = bestMatch(ctx.friends);
  return `<div class="sec-h sub-h"><h3 class="h3">Your friends</h3>
    ${ctx.friends.length >= SORT_FROM ? `<div class="seg small fr-sort" role="group" aria-label="Order of your friends">${SORTS.map(([k, v]) => `<button data-fr-sort="${k}" aria-selected="${how === k}">${v}</button>`).join("")}</div>` : ""}</div>
    <ul class="people">${list.map((f) => friendRow(ctx, f, f.id === best)).join("")}</ul>`;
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
    : `<span class="meta">${f.match.shared} shared rating${f.match.shared === 1 ? "" : "s"}. Match shows at 3.</span>`;
  return `<li><button class="person" data-friend="${esc(f.id)}">
    ${avatar(p)}
    <span class="hit-b"><strong>${esc(p.name)}${best ? ` <span class="best-tag">Best match</span>` : ""}</strong>
      <span class="meta">${f.taste.watchedCount} watched${f.taste.genres[0] ? ` · loves ${esc(f.taste.genres[0].name)}` : ""}</span>
      ${more ? `<span class="meta fr-more">${esc(more)}</span>` : ""}</span>
    <span class="mcol">${match}</span>
  </button></li>`;
}

const VERBS = { rated: "rated", watched: "watched", marked: "marked", reviewed: "reviewed" };

const FILTER_FROM = 4; // lines of Lately before the kind buttons show

function activity(ctx) {
  const people = ctx.friends.map((f) => ({ id: f.id, entries: f.entries, reviews: ctx.state.people.get(f.id)?.reviews }));
  const everything = activityFeed(people, ctx.state.me.entries, { limit: 30 }).filter((e) => ctx.byId.has(e.movieId));
  // Friends, but nothing from them in the last 30 days: say so instead of leaving a gap.
  if (!everything.length) return ctx.friends.length ? `<h3 class="h3">Lately</h3><p class="sub">Quiet lately. Nothing new from your friends in the last 30 days.</p>` : "";
  const kind = FEED_KINDS.some(([k]) => k === ctx.ui.feedKind) ? ctx.ui.feedKind : "all";
  const all = feedOfKind(everything, kind);
  const feed = ctx.ui.feedAll ? all : all.slice(0, FEED_FIRST);
  // A review you're allowed to read shows its first lines right here. It goes through the
  // same gate as everywhere else (logic/privacy.js): only if you've watched that movie too.
  //
  // If you do this: read the text straight from the friend's reviews instead of friendView
  // Then this happens: reviews of movies you haven't watched show up here, which breaks
  // the no-spoilers promise.
  const gates = new Map();
  const readable = (e) => {
    if (e.kind !== "reviewed" || e.locked) return "";
    if (!gates.has(e.who)) {
      const p = people.find((x) => x.id === e.who);
      gates.set(e.who, new Map(friendView(p.entries, p.reviews, ctx.state.me.entries).rows.map((r) => [r.movieId, r])));
    }
    const row = gates.get(e.who).get(e.movieId);
    return row && !row.locked && row.review ? snippet(row.review) : "";
  };
  const chips = everything.length >= FILTER_FROM ? `<div class="fchips fr-kinds" role="group" aria-label="Kind of news">${FEED_KINDS.map(([k, v]) => `<button class="chip${kind === k ? " on" : ""}" data-fr-feed="${k}" aria-pressed="${kind === k}">${v}</button>`).join("")}</div>` : "";
  if (!feed.length) return `<h3 class="h3">Lately</h3>${chips}<p class="sub">Nothing of that kind in the last 30 days.</p>`;
  return `<h3 class="h3">Lately</h3>${chips}<ul class="feed">${feed.map((e) => {
    const m = ctx.byId.get(e.movieId);
    const mine = ctx.state.me.entries[e.movieId];
    const extra = e.kind === "rated" ? ` <span class="gold">${esc(starText(e.rating))}</span>${mine?.s === "watched" && mine.r ? ` <span class="meta">(you: ${esc(starText(mine.r))})</span>` : ""}`
      : e.kind === "reviewed" && e.locked ? ` <span class="locked inline">${ICONS.lock}<span>watch it to read</span></span>` : "";
    const words = readable(e);
    return `<li><button class="feed-i" data-open="${esc(m.id)}">
      ${avatar(ctx.profileOf(e.who))}
      <span class="feed-t"><b>${esc(ctx.nameOf(e.who))}</b> ${VERBS[e.kind]} <b>${esc(m.title)}</b>${extra}${words ? `<span class="feed-q">“${esc(words)}”</span>` : ""}</span>
      <span class="meta">${esc(timeAgo(e.at))}</span></button></li>`;
  }).join("")}</ul>${all.length > feed.length ? `<button class="link" data-action="feed-more">Show ${all.length - feed.length} more</button>`
    : ctx.ui.feedAll && all.length > FEED_FIRST ? `<button class="link" data-action="feed-less">Show fewer</button>` : ""}`;
}
