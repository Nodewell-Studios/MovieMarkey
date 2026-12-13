// One friend's page: match, Watch together, You vs them, their taste, and their
// movies with reviews through the privacy gate.
import { esc, avatar, poster, starText, timeAgo, ICONS, emptyState } from "../dom.js";
import { friendView } from "../../logic/privacy.js";
import { watchTogether, youVsThem, matchWord, bothWatched, onTheirList } from "../../logic/friends.js";
import { tasteBlock, ACCENT_COLOURS } from "./profile.js";
import { sortTheirMovies } from "../../logic/friend-lists.js";
import { listsShelf } from "../lists.js"; // their custom lists (NOD-393)
import { reactBar } from "../reactions.js"; // 🍿 😂 😱 on their movies (NOD-465)

const PAGE = 60; // their movies shown before "Show more" (the same number as THEIR_PAGE in ui/friends-events.js)

export function friendProfile(ctx, f) {
  const id = f.id;
  const p = ctx.profileOf(id);
  const person = ctx.state.people.get(id);
  const view = friendView(person.doc.entries, person.reviews, ctx.state.me.entries);
  const top = ctx.ui.theirSort === "top";
  const shown = sortTheirMovies(ctx.ui.friendTab === "reviews" ? view.rows.filter((r) => r.hasReview) : view.rows, top ? "top" : "recent");
  const upTo = Math.max(PAGE, ctx.ui.theirShown || PAGE);
  const together = watchTogether(ctx.state.me.entries, person.doc.entries).filter((m) => ctx.byId.has(m));
  const vs = youVsThem(ctx.state.me.entries, person.doc.entries, { hidden: ctx.state.me.hidden });
  const name = p.name;
  const seenBoth = bothWatched(ctx.state.me.entries, person.doc.entries);
  const theirList = together.length ? [] : onTheirList(ctx.state.me.entries, person.doc.entries, { hidden: ctx.state.me.hidden }).filter((m) => ctx.byId.has(m));
  const isFriend = ctx.friends.some((x) => x.id === id);

  const profile = person.doc.profile || {};
  return `<section class="sec taste-page" style="--accent:${ACCENT_COLOURS[profile.accent] || ACCENT_COLOURS.red}">
    <button class="back" data-friend="">‹ All friends</button>
    <div class="fhead">
      ${avatar(p, true)}
      <div><h2>${esc(name)}</h2>
        <p class="meta">${f.match.score != null ? `<b class="match">${f.match.score}%</b> taste match from ${f.match.shared} movies you've both rated` : `Rate ${3 - f.match.shared} more of the same movie${3 - f.match.shared === 1 ? "" : "s"} to see your taste match`}</p>
        <p class="meta fhead-more">${f.match.score != null ? `<b class="match-word">${matchWord(f.match.score)}</b> · ` : ""}${seenBoth ? `You've both watched ${seenBoth} movie${seenBoth === 1 ? "" : "s"}` : "No movies you've both watched yet"}</p></div>
    </div>

    <h3 class="h3">Watch together</h3>
    ${together.length ? `<p class="sub">You've both marked ${together.length === 1 ? "this" : `these ${together.length}`}. Movie night sorted.</p>
      <div class="row" id="row-together">${together.map((mid) => `<div class="card">${poster(ctx.byId.get(mid), { badge: "Both" })}</div>`).join("")}</div>`
      : theirList.length ? `<p class="mm-none">Nothing you've both marked yet. These are on ${esc(name)}'s list: mark one and it's a movie night.</p>
      <div class="row" id="row-their-list">${theirList.map((mid) => `<div class="card">${poster(ctx.byId.get(mid), { badge: "Their list" })}</div>`).join("")}</div>`
        : emptyState({ small: true, mood: "think", title: "Nothing you've both marked yet", text: "Mark a few of their favourites below and you have a movie night." })}

    <h3 class="h3">You vs ${esc(name)}</h3>
    <div class="panels">
      ${vsList(ctx, "You both loved", vs.bothLoved, (x) => `you ${starText(x.mine)} · them ${starText(x.theirs)}`, "Rate more of the same movies to find these.")}
      ${vsList(ctx, "Biggest disagreements", vs.disagreements, (x) => `you ${starText(x.mine)} · them ${starText(x.theirs)}`, "No big disagreements yet.")}
      ${vsList(ctx, "Their favourites you haven't seen", vs.theirFaves, (x) => `they gave it ${starText(x.theirs)}`, "You've seen all their favourites.")}
    </div>

    ${tasteBlock(ctx, f.taste, { summary: person.doc.tasteSummary || "", profile, earned: person.doc.badges || {}, friendId: id })}
    ${isFriend ? listsShelf(ctx, id, { name }) : ""}

    <div class="sec-h"><h3 class="h3">Their movies</h3></div>
    <div class="seg small">
      <button aria-selected="${ctx.ui.friendTab !== "reviews"}" data-ftab="all">All watched ${view.rows.length}</button>
      <button aria-selected="${ctx.ui.friendTab === "reviews"}" data-ftab="reviews">Reviews ${view.readable + view.locked}</button>
    </div>
    ${shown.length > 3 ? `<div class="seg small their-sort" role="group" aria-label="Order of their movies">
      <button aria-selected="${!top}" data-fr-msort="recent">Newest</button>
      <button aria-selected="${top}" data-fr-msort="top">Highest rated</button>
    </div>` : ""}
    ${view.locked ? `<p class="lockline">${ICONS.lock}<span>${view.locked} review${view.locked === 1 ? " is" : "s are"} locked until you've watched ${view.locked === 1 ? "that movie" : "those movies"} too.</span></p>` : ""}
    <ul class="reviews">${shown.slice(0, upTo).map((r) => {
      const m = ctx.byId.get(r.movieId);
      if (!m) return "";
      const mine = ctx.state.me.entries[r.movieId];
      return `<li>${poster(m, { size: "xs" })}
        <div class="rv"><strong>${esc(m.title)}</strong> <span class="gold">${esc(starText(r.rating))}</span>
          ${mine?.s === "watched" && mine.r ? `<span class="meta you-gave">you: ${esc(starText(mine.r))}</span>` : ""}
          <span class="meta"> ${esc(timeAgo(r.at))}</span>
          ${r.locked ? `<p class="locked">${ICONS.lock}<span>Watch it to read this review</span></p>`
            : r.review ? `<p>${esc(r.review)}</p>` : ""}
          ${isFriend ? rowReact(ctx, id, name, m, r) : ""}
        </div></li>`;
    }).join("") || `<li class="mm-none">${ctx.ui.friendTab === "reviews" ? `${esc(name)} hasn't written a review yet.` : `${esc(name)} hasn't marked a movie Watched yet.`}</li>`}</ul>
    ${shown.length > upTo ? `<button class="link" data-fr-more>Show ${Math.min(PAGE, shown.length - upTo)} more</button> <span class="meta">Showing ${upTo} of ${shown.length}.</span>` : ""}
    ${isFriend && ctx.ui.unfriend === id ? `<div class="unfriend" role="group" aria-label="Remove friend">
        <p class="sub">Remove ${esc(name)}? You'll stop seeing each other's taste. You can add them again later.</p>
        <span class="btns"><button class="btn sm danger-btn" data-action="friend-remove" data-id="${esc(id)}">Yes, remove</button>
        <button class="btn sm" data-action="unfriend-cancel">Keep ${esc(name)}</button></span></div>`
      : isFriend ? `<button class="link" data-action="unfriend-ask" data-id="${esc(id)}">Remove ${esc(name)} as a friend</button>`
      : `<button class="btn sm" data-action="friend-add" data-id="${esc(id)}">Add ${esc(name)} as a friend</button>`}
    ${ctx.store?.canBlock?.() ? (ctx.ui.blockAsk === id ? blockConfirm(ctx, id)
      : `<button class="link fr-block-l" data-action="block-ask" data-id="${esc(id)}">Block ${esc(name)}</button>`) : ""}
  </section>`;
}

// React to a movie they watched, right on their profile (NOD-465). A review you can read
// gets the reaction on the review; anything else (locked review, stars only) on the watch.
// reactBar itself checks the rules again, so a locked review can never be reacted to.
function rowReact(ctx, id, name, m, r) {
  const onReview = r.review && !r.locked;
  return reactBar(ctx, { owner: id, movieId: m.id, target: onReview ? "review" : "mark",
    about: `${name}'s ${onReview ? "review" : r.rating ? "rating" : "watch"} of ${m.title}` });
}

function vsList(ctx, title, items, line, empty) {
  const list = items.filter((x) => ctx.byId.has(x.id)).slice(0, 5);
  return `<div class="panel"><h3>${title}</h3>${list.length
    ? `<ul class="vs">${list.map((x) => `<li><button class="feed-i" data-open="${esc(x.id)}">
        <b>${esc(ctx.byId.get(x.id).title)}</b><span class="meta gold">${esc(line(x))}</span></button></li>`).join("")}</ul>`
    : `<p class="mm-none">${empty}</p>`}</div>`;
}

// "Block Sam?" asked once, in place, before it happens. Also used by Friend requests.
export function blockConfirm(ctx, id) {
  const name = esc(ctx.profileOf(id).name);
  return `<div class="fr-block-ask" role="group" aria-label="Block ${name}">
    <p class="sub"><b>Block ${name}?</b> They won't be able to find you, add you or see your taste, and you stop being friends. They aren't told. You can unblock them in Settings, Privacy.</p>
    <span class="btns"><button class="btn sm danger-btn" data-action="block" data-id="${esc(id)}">Block ${name}</button>
    <button class="btn sm" data-action="block-cancel">Cancel</button></span></div>`;
}
