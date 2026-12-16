// What the public profile page draws (NOD-443). Pure: data in, HTML out, so tests can
// check every state without a browser. src/public/u.js fetches the data and puts it on
// the page.
//
// Everything from the database goes through esc(), like the rest of MovieMarkey.
// The person picked what's here in Settings → Privacy; logic/friends/public-profile.js lists it.
import { esc, genreColour, markey } from "../ui/dom.js";
import { byAchievementId, GROUPS } from "../logic/achievements.js";

// The same eight accent colours as a Taste page (ui/views/profile.js ACCENT_COLOURS;
// tests/app/public-profile.test.js checks they still match).
export const ACCENT_COLOURS = {
  red: "#f2525e", gold: "#f5b83d", orange: "#ff8a3d", green: "#3ecf7a",
  teal: "#2bc4c4", blue: "#4f8cff", purple: "#9b6bff", pink: "#ff5fa2",
};
const GROUP_ICON = Object.fromEntries(GROUPS.map(([g, , icon]) => [g, icon]));
const TIER_WORD = { bronze: "Bronze", silver: "Silver", gold: "Gold", platinum: "Platinum", diamond: "Diamond", original: "Original" };

const posterSrc = (path, size = "w342") => (path ? `https://image.tmdb.org/t/p/${size}${path}` : "");
const possessive = (name) => `${name}'s`; // "Titus's", "James's": one rule, never a stray apostrophe
export const titleFor = (p) => (p?.name ? `${possessive(p.name)} movie taste · MovieMarkey` : "A movie taste on MovieMarkey");

// One favourite. No poster yet: a drawn card with the title, the same idea as the app's.
function fav(f, i) {
  const label = `${f.title}${f.year ? ` (${f.year})` : ""}`;
  return `<li class="pp-fav" style="--i:${i}">
    <figure>
      <div class="pp-poster${f.poster ? "" : " none"}">
        ${f.poster ? `<img src="${esc(posterSrc(f.poster))}" alt="" loading="${i < 2 ? "eager" : "lazy"}" decoding="async">` : `<span aria-hidden="true">${esc(f.title)}</span>`}
        <b class="pp-rank" aria-hidden="true">${i + 1}</b>
      </div>
      <figcaption><span class="pp-ft">${esc(f.title)}</span>${f.year ? `<span class="pp-fy">${f.year}</span>` : ""}</figcaption>
    </figure>
    <span class="sr">Favourite ${i + 1}: ${esc(label)}</span>
  </li>`;
}

function badge(id) {
  const a = byAchievementId.get(id);
  if (!a) return "";
  return `<li class="pp-bdg ${a.tier}">
    <span class="pp-medal" aria-hidden="true"><span>${GROUP_ICON[a.group] || "★"}</span></span>
    <span class="pp-bt"><b>${esc(a.name)}</b><span>${TIER_WORD[a.tier] || ""}</span><span class="pp-bd">${esc(a.desc)}</span></span>
  </li>`;
}

// A found profile.
export function profileHtml(p) {
  const name = p.name || "This movie fan";
  const accent = ACCENT_COLOURS[p.accent] || ACCENT_COLOURS.red;
  const backdrop = posterSrc(p.favs.find((f) => f.poster)?.poster || "", "w780");
  const badges = p.badges.map(badge).filter(Boolean);
  const watched = `${p.watched.toLocaleString("en-US")} movie${p.watched === 1 ? "" : "s"} watched`;
  return `<article class="pp-card" style="--acc:${accent}" aria-labelledby="pp-name">
    <section class="pp-hero">
      ${backdrop ? `<div class="pp-backdrop" style="background-image:url('${esc(backdrop)}')" aria-hidden="true"></div>` : ""}
      <div class="pp-hero-in">
        <span class="pp-av" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>
        <div>
          <p class="pp-eyebrow">Movie taste</p>
          <h1 id="pp-name">${esc(name)}</h1>
          <p class="pp-stats"><b>${esc(watched)}</b>${p.genres.length ? `<span aria-hidden="true">·</span><span>Into ${esc(listWords(p.genres))}</span>` : ""}</p>
        </div>
      </div>
    </section>

    <section class="pp-sec" aria-labelledby="pp-favs-h">
      <h2 id="pp-favs-h">Favourite four</h2>
      ${p.favs.length ? `<ol class="pp-favs">${p.favs.map(fav).join("")}</ol>`
        : `<p class="pp-empty">${esc(name)} hasn't picked a favourite four yet.</p>`}
    </section>

    <div class="pp-two">
      <section class="pp-sec" aria-labelledby="pp-genres-h">
        <h2 id="pp-genres-h">Top genres</h2>
        ${p.genres.length ? `<ol class="pp-genres">${p.genres.map((g, i) => `<li style="--gc:${genreColour(g)}"><b>${i + 1}</b><span>${esc(g)}</span></li>`).join("")}</ol>`
          : `<p class="pp-empty">Not enough movies watched to tell yet.</p>`}
      </section>
      <section class="pp-sec" aria-labelledby="pp-badges-h">
        <h2 id="pp-badges-h">Badges</h2>
        ${badges.length ? `<ul class="pp-bdgs">${badges.join("")}</ul>` : `<p class="pp-empty">No badges on show yet.</p>`}
      </section>
    </div>

    <section class="pp-cta" aria-labelledby="pp-cta-h">
      ${markey("happy", 64)}
      <div>
        <h2 id="pp-cta-h">What's your taste?</h2>
        <p>Track what you've watched, rate it, and swap picks with friends. Free, with no ads.</p>
      </div>
      <a class="pp-btn pri big" href="./">Start on MovieMarkey</a>
    </section>
  </article>`;
}

// "Crime", "Crime and Drama", "Crime, Drama and Sci-Fi".
export function listWords(xs) {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

// The other states. "missing" covers a link to a profile that was turned off AND one that
// never existed: the page can't tell them apart, on purpose (0014_public_profile.sql).
export function stateHtml(kind) {
  const box = (mood, title, text, btn) => `<section class="pp-state">
    ${markey(mood, 88)}<h1>${title}</h1><p>${text}</p><div class="pp-btns">${btn}</div></section>`;
  if (kind === "nohandle") return box("think", "Whose profile?", "This link is missing the name at the end. Ask whoever sent it for the full link.",
    `<a class="pp-btn pri" href="./">Go to MovieMarkey</a>`);
  if (kind === "missing") return box("sleepy", "This profile isn't public",
    "It may have been turned off, or the link has a typo. Ask whoever sent it to check.", `<a class="pp-btn pri" href="./">Go to MovieMarkey</a>`);
  return box("sleepy", "Couldn't load this profile", "Check your internet connection, then try again.", `<button class="pp-btn pri" type="button"
    data-retry>Try again</button><a class="pp-btn" href="./">Go to MovieMarkey</a>`);
}
