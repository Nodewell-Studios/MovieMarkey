// A movie's friends (the movie page, ui/movie-page/sheet.js): the "Recommended by" line at the top,
// and the one Friends section further down. Kept apart from sheet.js so tests can load it.
import { esc, avatar, starText, timeAgo, ICONS, whoLink } from "../dom.js";
import { reactBar } from "../reactions.js";
import { nightButton } from "../nights.js";
import { LIMITS } from "../../logic/limits.js";

// Friends sent you this movie: "Recommended by" and their names, at the top of its page,
// with the newest note. It stays after you've watched it, so you remember who to thank.
export function sentLine(ctx, id) {
  const sent = ctx.friends.flatMap((f) => (ctx.state.people.get(f.id)?.sentToMe || []).filter((r) => r.movieId === id).map((r) => ({ f, r })))
    .sort((a, b) => (b.r.at || 0) - (a.r.at || 0));
  if (!sent.length) return "";
  const who = [...new Map(sent.map((x) => [x.f.id, x.f])).values()];
  const note = sent.find((x) => x.r.note);
  const names = who.slice(0, 3).map((f) => `<b>${whoLink(ctx, f.id, esc(ctx.nameOf(f.id)))}</b>`).join(", ") + (who.length > 3 ? ` <span class="meta">and ${who.length - 3} more</span>` : "");
  // The faces are only a picture: the names right after them are the links. Faces as links too
  // were 19 px wide (they overlap), too small for a finger, and said each name twice to a screen reader.
  const faces = `<span class="sent-faces" aria-hidden="true">${who.slice(0, 3).map((f) => avatar(ctx.profileOf(f.id), "sm")).join("")}</span>`;
  const sender = who.length > 1 && note ? ` <span class="meta">${esc(ctx.nameOf(note.f.id))}</span>` : "";
  const noteHtml = note ? `<span class="sent-note">“${esc(note.r.note)}”${sender}</span>` : "";
  return `<p class="guess sent">${faces}<span>Recommended by: ${names}${noteHtml}</span></p>`;
}

// Reactions under a friend's line: on their review when you can read it, otherwise on
// their rating. A review you can't read yet never gets a button (ui/reactions.js).
function friendBar(ctx, f, id, onReview) {
  const name = ctx.nameOf(f.id);
  const title = ctx.byId.get(id)?.title || "this movie";
  return onReview
    ? reactBar(ctx, { owner: f.id, movieId: id, target: "review", about: `${name}'s review of ${title}` })
    : reactBar(ctx, { owner: f.id, movieId: id, target: "mark", about: `${name}'s ${ctx.state.people.get(f.id)?.doc?.entries?.[id]?.r ? "rating" : "watch"} of ${title}` });
}

// A friend's line: Seen (with their stars, and "same as you"), Marked it, or Not seen.
function friendState(e, mine) {
  const stars = e?.r ? ` <b class="gold">${esc(starText(e.r))}</b>` : "";
  const same = mine?.s === "watched" && mine.r && mine.r === e?.r ? ` <span class="meta same">same as you</span>` : "";
  return e?.s === "watched"
    ? `<span class="fr-st seen">${ICONS.check}<span>Seen</span>${stars}</span>${same}`
    : e?.s === "want" ? `<span class="fr-st want">Marked it</span>` : `<span class="fr-st">Not seen</span>`;
}

// Recommend it to a friend who hasn't seen it ("Recommended" once sent), and its note box.
function recButton({ id, f, name, rec, sent }) {
  return sent.has(f.id) ? `<span class="fr-sent">${ICONS.check}<span>Recommended</span></span>`
    : `<button class="btn sm${rec?.to === f.id ? " pri" : ""}" data-sheet="rec" data-id="${esc(id)}" data-v="${esc(f.id)}" aria-expanded="${rec?.to === f.id}"
      aria-label="Recommend it to ${name}">${ICONS.send}<span>Recommend</span></button>`;
}
function recForm({ id, f, name, rec }) {
  return `<form class="fr-rec" data-form="send" data-id="${esc(id)}" data-to="${esc(f.id)}">
        <label class="sr" for="send-note">A note for ${name} (optional)</label>
        <input id="send-note" maxlength="${LIMITS.sendNote.max}" data-cap="sendNote" placeholder="Add a note (optional), like “You'd love the ending”">
        <button class="btn sm pri" type="submit" ${rec.sending ? "disabled" : ""}>${rec.sending ? "Sending…" : "Send"}</button>
        <button class="btn sm" type="button" data-sheet="rec-cancel">Cancel</button></form>`;
}

// Friends: one section. Every friend, with Seen (and their stars) or Not seen, their review,
// a Recommend button on anyone who hasn't seen it, and one
// "Plan a movie night" button. The first few show; "View all" shows the rest.
const FRIENDS_SHOWN = 5;
export function friendsBlock(ctx, id, _myStatus) {
  if (ctx.state.mode !== "shared" || !ctx.friends.length) return "";
  const all = ctx.friends.map((f) => ({ f, e: ctx.state.people.get(f.id)?.doc?.entries?.[id], rv: ctx.state.people.get(f.id)?.reviews?.[id] }));
  // Seen first (written reviews, then the highest ratings), then Marked, then the rest.
  const rank = (x) => (x.e?.s === "watched" ? 0 : x.e?.s === "want" ? 1 : 2);
  all.sort((a, b) => rank(a) - rank(b) || Boolean(b.rv?.text) - Boolean(a.rv?.text) || (b.e?.r || 0) - (a.e?.r || 0));
  const seen = all.filter((x) => x.e?.s === "watched");
  const mine = ctx.state.me.entries[id];
  const open = ctx.ui.sheetOpen;
  // A long review shows its first lines with "Read more", so one essay doesn't bury the rest.
  const reviewText = (f, rv) => {
    const long = rv.text.length > 420;
    const key = `${id}:${f.id}`;
    const isOpen = Boolean(open?.has(key));
    return `<p${long && !isOpen ? ` class="clamp"` : ""}>${esc(rv.text)}</p>${long ? `<button class="link rv-more" data-sheet="more" data-v="${esc(key)}"
      aria-expanded="${isOpen}">${isOpen ? "Show less" : "Read more"}</button>` : ""}`;
  };
  const sent = new Set([...(ctx.state.mySent || []).filter((r) => r.movieId === id).map((r) => r.to), ...(ctx.ui.recSent?.[id] || [])]);
  const showAll = ctx.ui.friendsAll === id;
  const shown = showAll ? all : all.slice(0, FRIENDS_SHOWN);
  const rec = ctx.ui.recTo?.id === id ? ctx.ui.recTo : null;
  const row = ({ f, e, rv }) => {
    const name = esc(ctx.nameOf(f.id));
    const state = friendState(e, mine);
    const action = e?.s === "watched" ? "" : recButton({ id, f, name, rec, sent });
    const form = rec?.to === f.id ? recForm({ id, f, name, rec }) : "";
    const when = rv?.text && rv.at && e?.s === "watched" ? ` <span class="meta rv-when">${esc(timeAgo(rv.at))}</span>` : "";
    return `<li class="fr-li">
      ${whoLink(ctx, f.id, avatar(ctx.profileOf(f.id)))}
      <div class="rv"><div class="fr-top"><strong>${whoLink(ctx, f.id, name)}</strong>${state}${when}<span class="fr-act">${action}</span></div>
        ${e?.s === "watched" && rv?.text ? reviewText(f, rv) : ""}
        ${e?.s === "watched" ? friendBar(ctx, f, id, Boolean(rv?.text)) : ""}
        ${form}
      </div></li>`;
  };
  const night = nightButton(ctx, id);
  return `<div class="blk fr-blk"><h3>Friends <span class="sh-n" title="${seen.length} of ${all.length} have seen it">${seen.length} of ${all.length} seen</span></h3>
    <ul class="reviews fr-list">${shown.map(row).join("")}</ul>
    ${all.length > FRIENDS_SHOWN ? `<button class="link" data-sheet="friends-all" data-id="${esc(id)}"
      aria-expanded="${showAll}">${showAll ? "Show fewer" : `View all ${all.length} friends`}</button>` : ""}
    ${night ? `<div class="btns">${night}</div>` : ""}
  </div>`;
}
