// Reactions (NOD-399): 🍿, 😂 or 😱 on a friend's movie news, and who reacted to yours.
//   reactBar     the three emoji buttons under a friend's update (Lately, a movie's page)
//   reactedLine  "🍿 Sam and 😂 Ana reacted to your rating", on your own movie's page
//   bindReactions  the taps
// The thinking (who may react to what) is in logic/friends/reactions.js; the database rules are in
// supabase/migrations/0012_reactions.sql. Only the website has reactions: on the Claude
// artifact (v1) and in "saved on this device only" mode, none of this draws.
//
// If you do this: put a reactBar inside a <button> (like Lately's .feed-i)
// Then this happens: buttons inside a button are broken HTML; the browser moves them out
// and taps open the movie instead. The bar always sits next to the line, never inside it.
import { esc, avatar, whoLink } from "./dom.js";
import { KINDS, kindOf, canReact, myReaction, reactionsToMe, onMyMovie, targetWords } from "../logic/friends/reactions.js";
import { play } from "./sound.js";

// Can reactions show here at all?
const on = (ctx) => Boolean(ctx.state.canReact) && ctx.state.mode === "shared" && Boolean(ctx.state.meId);

// The three buttons for one friend's update. Draws nothing if you may not react to it.
//   owner     whose update it is (a friend's id)
//   target    "mark" (their Watched, stars or Marked) or "review"
//   about     words for screen readers: "Sam's rating of Heat"
export function reactBar(ctx, { owner, movieId, target, about = "this" }) {
  if (!on(ctx)) return "";
  const p = ctx.state.people.get(owner);
  const allowed = canReact({
    meId: ctx.state.meId, owner, movieId, target,
    friendIds: new Set(ctx.rel.friends),
    friend: { entries: p?.doc?.entries, reviews: p?.reviews },
    myEntries: ctx.state.me.entries,
  });
  if (!allowed) return "";
  const mine = myReaction(ctx.state.reactions, ctx.state.meId, owner, movieId, target);
  const buttons = KINDS.map((k) => {
    const lit = mine?.kind === k.id;
    return `<button type="button" class="rct-b${lit ? " on" : ""}" data-react="${k.id}" data-owner="${esc(owner)}" data-movie="${esc(movieId)}"
      data-target="${target}" aria-pressed="${lit}" title="${lit ? `Take back your ${esc(k.label)}` : esc(k.label)}"><span class="rct-e"
      aria-hidden="true">${k.emoji}</span><span class="sr">${esc(k.label)}</span></button>`;
  }).join("");
  return `<div class="rct" role="group" aria-label="React to ${esc(about)}">${buttons}${mine ? `<span class="rct-you" aria-hidden="true">You reacted</span>` : ""}</div>`;
}

// On your own movie's page: who reacted to your Watched/rating/Marked, and to your review.
export function reactedLine(ctx, movieId) {
  if (!on(ctx)) return "";
  const mine = reactionsToMe({
    reactions: ctx.state.reactions, meId: ctx.state.meId, friendIds: new Set(ctx.rel.friends),
    myEntries: ctx.state.me.entries, myReviews: ctx.state.myReviews,
  });
  const groups = onMyMovie(mine, movieId);
  const line = (list, words) => {
    if (!list.length) return "";
    const names = list.map((r) => `<span class="rct-who">${whoLink(ctx, r.from, avatar(ctx.profileOf(r.from), "xs"))}<span class="rct-e"
      aria-hidden="true">${kindOf(r.kind).emoji}</span><b>${whoLink(ctx, r.from, esc(ctx.nameOf(r.from)))}</b><span class="sr"> (${esc(kindOf(r.kind).label)})</span></span>`);
    const shown = names.slice(0, 4).join("");
    const rest = names.length > 4 ? `<span class="meta"> and ${names.length - 4} more</span>` : "";
    return `<p class="rct-got">${shown}${rest}<span class="rct-on">reacted to ${esc(words)}</span></p>`;
  };
  const words = { "your rating of": "your rating", "you watching": "you watching it", "you marking": "you marking it" };
  const mark = line(groups.mark, words[targetWords("mark", ctx.state.me.entries[movieId])]);
  const review = line(groups.review, "your review");
  return mark || review ? `<div class="rct-mine">${mark}${review}</div>` : "";
}

// ---- taps ---------------------------------------------------------------------------
export function bindReactions({ store, toast }) {
  // One tap at a time per update, so a quick double tap can't race itself.
  const busy = new Set();
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest?.("[data-react]");
    if (!b) return;
    ev.preventDefault();
    const d = b.dataset;
    const key = `${d.owner}|${d.movie}|${d.target}`;
    if (busy.has(key)) return;
    busy.add(key);
    play("click");
    try {
      const saving = store.react(d.owner, d.movie, d.target, d.react);
      // The store shows the change straight away, so the bounce doesn't wait for the network.
      if (myReaction(store.state.reactions, store.state.meId, d.owner, d.movie, d.target)?.kind === d.react) pop(d);
      if (!(await saving)) toast("That reaction didn't go through. Try again."); // "full": the note at the top says why
    } finally { busy.delete(key); }
  });
}

// A small bounce on the emoji you just picked (skipped when animations are reduced).
function pop(d) {
  if (document.documentElement.classList.contains("calm")) return;
  const sel = `[data-react="${CSS.escape(d.react)}"][data-owner="${CSS.escape(d.owner)}"][data-movie="${CSS.escape(d.movie)}"][data-target="${CSS.escape(d.target)}"]`;
  requestAnimationFrame(() => document.querySelectorAll(sel).forEach((el) => {
    el.classList.remove("pop");
    void el.offsetWidth;
    el.classList.add("pop");
  }));
}
