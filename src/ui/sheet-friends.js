// A movie's friends (the movie page, ui/sheet.js): the "Recommended by" line at the top,
// and the one Friends section further down. Kept apart from sheet.js so tests can load it.
import { esc, avatar, starText, timeAgo, ICONS, whoLink } from "./dom.js";
import { reactBar } from "./reactions.js";
import { canReadReview } from "../logic/privacy.js";
import { nightButton } from "./nights.js";

// Friends sent you this movie: "Recommended by" and their names, at the top of its page,
// with the newest note. It stays after you've watched it, so you remember who to thank.
export function sentLine(ctx, id) {
  const sent = ctx.friends.flatMap((f) => (ctx.state.people.get(f.id)?.sentToMe || []).filter((r) => r.movieId === id).map((r) => ({ f, r })))
    .sort((a, b) => (b.r.at || 0) - (a.r.at || 0));
  if (!sent.length) return "";
  const who = [...new Map(sent.map((x) => [x.f.id, x.f])).values()];
  const note = sent.find((x) => x.r.note);
  const names = who.slice(0, 3).map((f) => `<b>${whoLink(ctx, f.id, esc(ctx.nameOf(f.id)))}</b>`).join(", ") + (who.length > 3 ? ` <span class="meta">and ${who.length - 3} more</span>` : "");
  return `<p class="guess sent">${who.slice(0, 3).map((f) => whoLink(ctx, f.id, avatar(ctx.profileOf(f.id)))).join("")}<span>Recommended by: ${names}${note ? `<span class="sent-note">“${esc(note.r.note)}”${who.length > 1 ? ` <span class="meta">${esc(ctx.nameOf(note.f.id))}</span>` : ""}</span>` : ""}</span></p>`;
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

// Friends: one section. Every friend, with Seen (and their stars) or Not seen, their review
// once you've watched it too, a Recommend button on anyone who hasn't seen it, and one
// "Plan a movie night" button. The first few show; "View all" shows the rest.
const FRIENDS_SHOWN = 5;
export function friendsBlock(ctx, id, myStatus) {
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
    return `<p${long && !isOpen ? ` class="clamp"` : ""}>${esc(rv.text)}</p>${long ? `<button class="link more" data-sheet="more" data-v="${esc(key)}" aria-expanded="${isOpen}">${isOpen ? "Show less" : "Read more"}</button>` : ""}`;
  };
  const unlocked = canReadReview(ctx.state.me.entries, id);
  const written = seen.filter((x) => x.rv?.text).length;
  const sent = new Set([...(ctx.state.mySent || []).filter((r) => r.movieId === id).map((r) => r.to), ...(ctx.ui.recSent?.[id] || [])]);
  const showAll = ctx.ui.friendsAll === id;
  const shown = showAll ? all : all.slice(0, FRIENDS_SHOWN);
  const rec = ctx.ui.recTo?.id === id ? ctx.ui.recTo : null;
  const row = ({ f, e, rv }) => {
    const name = esc(ctx.nameOf(f.id));
    const state = e?.s === "watched"
      ? `<span class="fr-st seen">${ICONS.check}<span>Seen</span>${e.r ? ` <b class="gold">${esc(starText(e.r))}</b>` : ""}</span>${mine?.s === "watched" && mine.r && mine.r === e.r ? ` <span class="meta same">same as you</span>` : ""}`
      : e?.s === "want" ? `<span class="fr-st want">Marked it</span>` : `<span class="fr-st">Not seen</span>`;
    const action = e?.s === "watched" ? ""
      : sent.has(f.id) ? `<span class="fr-sent">${ICONS.check}<span>Recommended</span></span>`
      : `<button class="btn sm${rec?.to === f.id ? " pri" : ""}" data-sheet="rec" data-id="${esc(id)}" data-v="${esc(f.id)}" aria-expanded="${rec?.to === f.id}" aria-label="Recommend it to ${name}">${ICONS.send}<span>Recommend</span></button>`;
    const form = rec?.to === f.id ? `<form class="fr-rec" data-form="send" data-id="${esc(id)}" data-to="${esc(f.id)}">
        <label class="sr" for="send-note">A note for ${name} (optional)</label>
        <input id="send-note" maxlength="280" placeholder="Add a note (optional), like “You'd love the ending”">
        <button class="btn sm pri" type="submit" ${rec.sending ? "disabled" : ""}>${rec.sending ? "Sending…" : "Send"}</button>
        <button class="btn sm" type="button" data-sheet="rec-cancel">Cancel</button></form>` : "";
    return `<li class="fr-li">
      ${whoLink(ctx, f.id, avatar(ctx.profileOf(f.id)))}
      <div class="rv"><div class="fr-top"><strong>${whoLink(ctx, f.id, name)}</strong>${state}${rv?.text && rv.at && e?.s === "watched" ? ` <span class="meta rv-when">${esc(timeAgo(rv.at))}</span>` : ""}<span class="fr-act">${action}</span></div>
        ${e?.s === "watched" && rv?.text ? (unlocked ? reviewText(f, rv) : `<p class="locked">${ICONS.lock}<span>Mark it Watched to read this review</span></p>`) : ""}
        ${e?.s === "watched" ? friendBar(ctx, f, id, rv?.text && unlocked) : ""}
        ${form}
      </div></li>`;
  };
  const night = nightButton(ctx, id);
  return `<div class="blk fr-blk"><h3>Friends <span class="h-n" title="${seen.length} of ${all.length} have seen it">${seen.length} of ${all.length} seen</span></h3>
    <ul class="reviews fr-list">${shown.map(row).join("")}</ul>
    ${all.length > FRIENDS_SHOWN ? `<button class="link" data-sheet="friends-all" data-id="${esc(id)}" aria-expanded="${showAll}">${showAll ? "Show fewer" : `View all ${all.length} friends`}</button>` : ""}
    ${!unlocked && myStatus !== "watched" && written ? `<p class="meta">${written === 1 ? "1 review is" : `${written} reviews are`} waiting for you. Reviews stay hidden until you've seen it, so nothing gets spoiled.</p>` : ""}
    ${night ? `<div class="btns">${night}</div>` : ""}
  </div>`;
}
