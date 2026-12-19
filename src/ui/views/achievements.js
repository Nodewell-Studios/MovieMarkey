// Badges. Every achievement you earn becomes a badge, and you equip up to three of them
// on your Taste page, like flexes. Friends see the ones you've equipped.
//
// Two pieces:
//   badgeShelf()    the small row on a Taste page: your three equipped badges (empty
//                   "+" slots on your own page) and a button into the badge case
//   badgeCaseView() the panel that opens over the page: every badge, with progress on
//                   yours, and an Equip button on each one you've earned
//
// Equipped badges are saved in your profile as `showcase` (the same three-slot list the
// old "Pin" button used), so nothing new is stored and old pins show up as equipped.
//
// If you do this: show a badge that's equipped but not in `earned`
// Then this happens: someone could edit their record and flex a badge they never earned.
// So both pieces only ever show equipped badges that are also earned.
import { esc, timeAgo, ICONS } from "../dom.js";
import { ACHIEVEMENTS, GROUPS, byAchievementId, upNext } from "../../logic/achievements.js";
import { badgeArt } from "../badge-art.js";
import { LIMITS } from "../../logic/limits.js";

const EQUIP_MAX = LIMITS.badges.max;
const FILTERS = [["all", "All"], ["earned", "Earned"], ["locked", "Not yet"]];
const TIER_WORD = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum", diamond: "Diamond", original: "Original" };

// Equipped badges that are really earned, in the order they were equipped.
export function equippedBadges(showcase = [], earned = {}) {
  return showcase.map((id) => byAchievementId.get(id)).filter((a) => a && a.id in earned).slice(0, EQUIP_MAX);
}

// The badge picture: a metal pin for its tier with its own icon (see ui/badge-art.js).
const medal = (a) => `<span class="bdg-medal" aria-hidden="true">${badgeArt(a)}</span>`;

// ---- the row on a Taste page ----
// earned: { id: when }. showcase: equipped ids. earnedCount: how many they've earned.
// friendId: set on a friend's page, so the case opens with their badges.
export function badgeShelf({ earned = {}, showcase = [], isMe = false, friendId = "" }) {
  const count = Object.keys(earned).filter((id) => byAchievementId.has(id)).length;
  if (!isMe && !count) return "";
  const on = equippedBadges(showcase, earned);
  if (!isMe && !on.length) {
    return `<div class="bdgs"><div class="sec-h"><h3 class="h3">Badges</h3></div>
      <p class="sub">No badges equipped yet. <button class="link" data-action="badge-case" data-id="${esc(friendId)}">See all ${count} earned</button></p></div>`;
  }
  const empty = isMe ? Array.from({ length: EQUIP_MAX - on.length }, () => `<li><button class="btn bdg-slot" data-action="badge-case"
      aria-label="Equip a badge"><span aria-hidden="true">+</span><small>${count ? "Equip a badge" : "Earn a badge"}</small></button></li>`).join("") : "";
  return `<div class="bdgs">
    <div class="sec-h"><h3 class="h3">Badges</h3>
      <button class="btn sm" data-action="badge-case" data-id="${esc(friendId)}">${isMe ? "Badge case" : "All badges"} <span class="bdg-count">${count}</span></button></div>
    <ul class="bdg-row">${on.map((a) => `<li class="bdg ${a.tier}" title="${esc(a.desc)}">
      ${medal(a)}<span class="bdg-t"><b>${esc(a.name)}</b><span class="bdg-tier">${TIER_WORD[a.tier]}</span></span></li>`).join("")}${empty}</ul>
  </div>`;
}

// ---- the badge case ----
function tile(a, { isMe, equipped, earnedAt, full }) {
  const done = earnedAt != null || a.done;
  return `<li class="ach ${a.tier} ${done ? "done" : "locked"}">
    ${medal(a)}
    <span class="ach-b"><strong>${esc(a.name)}</strong>
      <span class="meta">${esc(a.desc)}</span>
      ${done ? `<span class="meta">${earnedAt ? `Earned ${esc(timeAgo(earnedAt))}` : "Earned"}</span>`
        : a.value != null ? `<span class="ach-bar" aria-label="${a.value} of ${a.goal}"><span style="width:${Math.round(a.progress * 100)}%"></span></span>
          <span class="meta">${a.value.toLocaleString("en-US")} / ${a.goal.toLocaleString("en-US")}</span>` : ""}
    </span>
    ${isMe && done ? `<button class="chip${equipped ? " on" : ""}" data-action="badge-equip" data-id="${esc(a.id)}" aria-pressed="${equipped}"
      ${!equipped && full ? `title="${LIMITS.badges.says}"` : ""}>${equipped ? "Equipped" : "Equip"}</button>` : ""}
  </li>`;
}

// Earned badges as a wall of medals, by group. On your own case each one is a button
// that equips it or takes it off.
function trophyGrid(done, { isMe, on, earned }) {
  const full = on.length >= EQUIP_MAX;
  return GROUPS.map(([g, label, icon]) => {
    const items = done.filter((a) => a.group === g);
    if (!items.length) return "";
    return `<h4 class="bwall-h">${icon} ${esc(label)} <span class="meta">${items.length}</span></h4>
      <ul class="bwall">${items.map((a) => {
        const eq = on.some((x) => x.id === a.id);
        const when = earned[a.id];
        const inner = `${medal(a)}<span class="bdg-t"><b>${esc(a.name)}</b><span class="bdg-tier">${eq ? "Equipped" : TIER_WORD[a.tier]}</span></span>`;
        const tip = `${a.desc}${typeof when === "number" ? `. Earned ${timeAgo(when)}` : ""}`;
        return `<li class="bdg ${a.tier}${eq ? " eq" : ""}">${isMe
          ? `<button class="bdg-pick" data-action="badge-equip" data-id="${esc(a.id)}" aria-pressed="${eq}"
            title="${esc(tip)}${!eq && full ? `. ${LIMITS.badges.says}` : ""}">${inner}</button>`
          : `<div class="bdg-pick" title="${esc(tip)}">${inner}</div>`}</li>`;
      }).join("")}</ul>`;
  }).join("");
}

// "Latest: <badge>, earned 2 days ago", or "" before the first one.
function latestLine(earned) {
  const [latestId, latestAt] = Object.entries(earned).filter(([id, at]) => byAchievementId.has(id) && typeof at === "number").sort((a, b) => b[1] - a[1])[0] || [];
  return latestId ? `<p class="meta ach-latest">Latest: <b>${esc(byAchievementId.get(latestId).name)}</b>, earned ${esc(timeAgo(latestAt))}</p>` : "";
}

// The case itself: earned badges as a trophy grid (a friend's, or your Earned filter), else
// "Closest to earning" and every group, folded.
function caseList({ isMe, filter, list, shown, next, evaluated, on, earned, ui, opts }) {
  return filter === "earned" || !isMe ? trophyGrid(list.filter((a) => a.done), { isMe, on, earned }) : `
    ${next.length ? `<h4>Closest to earning</h4><ul class="ach-list">${next.map((a) => tile(a, opts(a))).join("")}</ul>` : ""}
    ${GROUPS.map(([g, label, icon]) => {
      const items = shown.filter((a) => a.group === g);
      if (!items.length) return "";
      const open = ui.achOpen?.has(g);
      const doneHere = list.filter((a) => a.group === g && a.done).length;
      const allHere = evaluated ? list.filter((a) => a.group === g).length : null;
      return `<div class="ach-group">
        <button class="ach-head" data-action="ach-group" data-id="${g}" aria-expanded="${Boolean(open)}">
          <span>${icon} ${esc(label)}</span><span class="meta">${doneHere}${allHere != null ? ` / ${allHere}` : ""} ${open ? "▲" : "▼"}</span></button>
        ${open ? `<ul class="ach-list">${items.map((a) => tile(a, opts(a))).join("")}</ul>` : ""}
      </div>`;
    }).join("")}`;
}

// who: "" for you, or a friend's id.
export function badgeCaseView(ctx, { who = "" } = {}) {
  const ui = ctx.ui;
  const isMe = !who;
  const doc = isMe ? ctx.state.me : ctx.state.people.get(who)?.doc || {};
  const earned = doc.badges || {};
  const showcase = doc.profile?.showcase || [];
  const name = isMe ? "" : ctx.profileOf?.(who)?.name || "Your friend";
  // A special badge (Certified Original) stays out of sight until you have it.
  const evaluated = isMe ? ctx.achievements.filter((a) => !a.special || a.done) : null;
  const list = evaluated || ACHIEVEMENTS.filter((a) => a.id in earned).map((a) => ({ ...a, done: true, value: null }));
  const earnedCount = evaluated ? evaluated.filter((a) => a.done).length : list.length;
  const total = evaluated ? evaluated.length : ACHIEVEMENTS.length;
  const on = equippedBadges(showcase, earned);
  const filter = isMe ? ui.achFilter || "all" : "all";
  const shown = list.filter((a) => (filter === "earned" ? a.done : filter === "locked" ? !a.done : true));
  const next = evaluated ? upNext(evaluated, 3) : [];
  const opts = (a) => ({ isMe, equipped: on.some((x) => x.id === a.id), earnedAt: earned[a.id] ?? null, full: on.length >= EQUIP_MAX });
  const pct = Math.round((earnedCount / total) * 100);

  return `<div class="sheet-bg" data-action="close"></div>
  <div class="sheet bcase" role="dialog" aria-modal="true" aria-labelledby="bcase-title">
    <button class="x" data-action="close" aria-label="Close">${ICONS.close}</button>
    <h2 id="bcase-title">${isMe ? "Your badge case" : `${esc(name)}'s badges`}</h2>
    <p class="sub">${isMe ? `Equip up to ${EQUIP_MAX} to flex on your Taste page. Friends see them.` : `The ones ${esc(name)} has earned.`}</p>
    <div class="bcase-top">
      <span class="ach-total" role="img" aria-label="${pct}% of all badges earned"><span style="width:${pct}%"></span></span>
      <span class="meta"><b>${earnedCount}</b> of ${total} earned${isMe ? ` · <b>${on.length}</b> of ${EQUIP_MAX} equipped` : ""}</span>
    </div>
    ${latestLine(earned)}
    ${isMe ? `<div class="seg small">${FILTERS.map(([k, label]) => `<button data-action="ach-filter" data-id="${k}" aria-pressed="${filter === k}">${label}</button>`).join("")}</div>` : ""}
    ${caseList({ isMe, filter, list, shown, next, evaluated, on, earned, ui, opts })}
    ${filter === "earned" && !earnedCount ? `<p class="mm-none">Nothing earned yet. Mark a movie Watched to get your first badge.</p>` : ""}
  </div>`;
}
