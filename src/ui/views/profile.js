// "Taste" tab: your taste profile, your way. tasteBlock() is also used for a friend's profile.
// What's on it: a header you write yourself (a short line, a few paragraphs, an accent
// colour), your favourite four, then the numbers, each section of which you can hide,
// and your equipped badges (views/achievements.js). The year's recap card lives on the
// Stats page now (views/stats.js), so this page opens straight on "Your taste".
import { tileShelf, tilePics } from "./tiles.js"; // "Your stuff": tiles for every extra feature (NOD-464)
import { hasPage, personHash } from "../../logic/person.js";
import { esc, poster, starText, genreColour, ICONS, emptyState } from "../dom.js";
import { badgeShelf } from "./achievements.js";
import { GENRES } from "../../data/genres.js";
import { lengthText, dateText } from "../../logic/library.js";
import { nextMilestone, yearCompare, records, blindSpots } from "../../logic/taste-extras.js";
import { STATS_MIN } from "../../logic/stats.js";
import { listsShelf } from "../lists.js"; // "Your lists" (NOD-393)
import { ACCENT_COLOURS } from "../../data/palette.js";

// The Share card button's icon (the page is views/share-card.js).

// The eight accent colours live in data/palette.js; Friends and the share card import them from here.
export { ACCENT_COLOURS };

const SECTION_LABELS = {
  stats: "Numbers", style: "Critic style", genres: "Top genres", ratings: "How they rate", hours: "Hours by genre",
  decades: "Favourite decades", directors: "Go-to directors", actors: "Favourite actors", favourites: "Highest rated",
  achievements: "Badges",
};
export const sectionLabel = (key) => SECTION_LABELS[key] || key;

// link: on your own page, (group) => the data- attributes that make its name a button
// into your Library (ui/library-events.js reads them). A friend's page has plain names.
//   page  (g) => an address, or "": the name becomes a link to it (a director's or actor's own page)
function bars(groups, { colourOf = () => "var(--red)", max = 5, value = (g) => g.count, label = defaultLabel, link = null, page = null } = {}) {
  if (!groups.length) return `<p class="sub">Watch and rate more movies to fill this in.</p>`;
  const top = groups.slice(0, max);
  const most = Math.max(...top.map(value), 1);
  return `<ul class="bars">${top.map((g) => `<li>
    ${page && page(g) ? `<a class="bl bl-go" href="${page(g)}" title="See ${esc(g.name)}'s page">${esc(g.name)}</a>` : link ? `<button class="bl bl-go"
      data-libgo ${link(g)} title="See these in your Library">${esc(g.name)}</button>` : `<span class="bl">${esc(g.name)}</span>`}
    <span class="bt"><span style="width:${Math.max(6, (value(g) / most) * 100)}%;background:${colourOf(g.name)}"></span></span>
    <span class="bv">${esc(label(g))}</span>
  </li>`).join("")}</ul>`;
}
function defaultLabel(g) {
  return g.avg != null ? `${g.count} · ${g.avg.toFixed(1)}★` : `${g.count} watched`;
}

// The rating given most often. A tie goes to the higher rating.
export function mostGiven(h) {
  let top = -1;
  h.forEach((n, i) => {
    if (n && (top < 0 || n >= h[top])) top = i;
  });
  return top < 0 ? null : { rating: (top + 1) / 2, count: h[top] };
}

function histogram(h) {
  const most = Math.max(1, ...h);
  const top = mostGiven(h);
  // role="img" makes a screen reader say the label once instead of reading ten empty bars.
  return `<div class="histo" role="img"
    aria-label="How often each rating is given, from half a star to 5 stars.${top ? ` Most given: ${top.rating} stars, ${top.count} time${top.count === 1 ? "" : "s"}.` : ""}">${h.map((n, i) => `
    <span class="hcol${top && (i + 1) / 2 === top.rating ? " most" : ""}" title="${(i + 1) / 2} stars: ${n}"><span style="height:${(n / most) * 100}%"></span></span>`).join("")}
  </div><div class="hax"><span>½★</span><span>5★</span></div>
  ${top ? `<p class="meta histo-top">Most given: <b class="gold">${esc(starText(top.rating))}</b> (${top.count} time${top.count === 1 ? "" : "s"})</p>` : ""}`;
}

// The part you write: tagline, about, taste words.
function header(profile, taste) {
  const paras = (profile.bio || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (!profile.tagline && !paras.length && !taste.tags.length) return "";
  return `<div class="tcard about">
    ${profile.tagline ? `<p class="tagline tcard-t">${esc(profile.tagline)}</p>` : ""}
    ${paras.map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}
    ${taste.tags.length ? `<div class="tags">${taste.tags.map((t) => `<span class="tag mood">${esc(t)}</span>`).join("")}</div>` : ""}
  </div>`;
}

// On your own page the empty places show as "+" slots that open Customize, so it's
// obvious there's room for more. A friend only ever sees the movies.
function favouriteFour(ctx, profile, isMe) {
  const movies = (profile.favs || []).map((id) => ctx.byId.get(id)).filter(Boolean).slice(0, 4);
  const canPick = isMe && ctx.taste.watchedCount > 0;
  if (!movies.length && !canPick) return "";
  const slots = canPick ? Array.from({ length: 4 - movies.length }, (_, i) => `<button class="btn fav-slot" data-action="profile-edit"
      aria-label="Pick favourite number ${movies.length + i + 1}"><span aria-hidden="true">+</span></button>`).join("") : "";
  return `<div class="sec-h"><h3 class="h3">Favourite four</h3></div>
    <div class="fav4">${movies.map((m) => `<div class="card">${poster(m)}</div>`).join("")}${slots}</div>`;
}

// profile: their validated profile. earned: { badgeId: when }. isMe: show the edit controls.
// extraPanels: more panels for your own page only (Records, Not tried yet).
// friendId: on a friend's page, whose badge case the Badges button opens.
export function tasteBlock(ctx, taste, { summary = "", summaryControl = "", profile = {}, earned = {}, isMe = false, friendId = "", extraPanels = "" } = {}) {
  const goGenre = isMe ? (g) => `data-genre="${esc(g.name)}"` : null;
  const goName = isMe ? (g) => `data-q="${esc(g.name)}"` : null;
  // A director or an actor opens their own page, on your Taste and on a friend's.
  const goPage = (g) => (hasPage(ctx.movies, g.name) ? personHash(g.name) : "");
  const unrated = taste.watchedCount - taste.ratedCount;
  const hide = new Set(profile.hide || []);
  const show = (key) => !hide.has(key);
  // A section with too little behind it is left out, not shown as a placeholder or a one-bar chart.
  // Minimums: genres, ratings and hours need 3 movies (3 rated for ratings); decades need 3 movies
  // across 2+ decades; directors and actors only show once 2 movies share one.
  const n = taste.watchedCount;
  const enough = {
    genres: n >= 3 && taste.genres.length > 0,
    ratings: taste.ratedCount >= 3,
    hours: n >= 3 && taste.hoursByGenre.length > 1,
    decades: n >= 3 && taste.decades.length >= 2,
    directors: taste.directors.length > 0,
    actors: taste.actors.length > 0,
  };
  const panel = (key, body) => (show(key) && enough[key] ? `<div class="panel"><h3>${key === "ratings" && isMe ? "How you rate" : sectionLabel(key)}</h3>${body}</div>` : "");
  const panels = [
    panel("genres", bars(taste.genres, { colourOf: genreColour, link: goGenre })),
    panel("ratings", histogram(taste.histogram)
      + (isMe && unrated > 0 && taste.ratedCount ? `<p class="meta rate-rest">You've rated ${taste.ratedCount} of ${taste.watchedCount} watched.
        <button class="link" data-libgo data-filter="unrated">Rate the other ${unrated}</button></p>` : "")),
    panel("hours", bars(taste.hoursByGenre, { colourOf: genreColour, value: (g) => g.hours, label: (g) => `${g.hours} h` })),
    panel("decades", bars(taste.decades, { max: 4 })),
    panel("directors", bars(taste.directors, { max: 4, colourOf: () => "var(--gold)", link: goName, page: goPage })),
    panel("actors", bars(taste.actors, { max: 5, colourOf: () => "var(--gold)", link: goName, page: goPage })),
  ].join("") + extraPanels;
  // One short line, not one per section, while there's nothing to chart yet.
  const thin = n > 0 && n < 3 && !panels ? `<p class="meta taste-thin">More charts appear here once you've watched 3 movies.</p>` : "";

  return `
    ${header(profile, taste)}
    ${favouriteFour(ctx, profile, isMe)}
    ${show("achievements") && Object.keys(earned || {}).length ? badgeShelf({ earned, showcase: profile.showcase || [], isMe, friendId }) : ""}
    ${show("stats") ? statsCard(taste) : ""}
    ${show("style") ? styleCard(taste, summary, summaryControl) : ""}
    ${panels ? `<div class="panels">${panels}</div>` : thin}
    ${show("favourites") && taste.favourites.length ? highestRated(ctx, taste, isMe) : ""}`;
}

// 1234 -> "1,234", so a big number is easy to read.
const stat = (n, l) => `<div class="stat"><b>${typeof n === "number" ? n.toLocaleString("en-US") : n}</b><span>${l}</span></div>`;

// The numbers: watched, hours, this year, average stars, marked, typical length.
function statsCard(taste) {
  return `<div class="stats">
      ${stat(taste.watchedCount, "watched")}
      ${stat(taste.hours, "hours")}
      ${stat(taste.hoursThisYear, "hours this year")}
      ${stat(taste.avg != null ? taste.avg.toFixed(1) : "–", "average ★")}
      ${stat(taste.wantCount, "marked")}
      ${taste.runtime ? stat(lengthText(Math.round(taste.runtime)), "typical length") : ""}
    </div>`;
}

// Your watching style in a few words, and the summary under it.
function styleCard(taste, summary, summaryControl) {
  return `<div class="style-card">
      <p class="style">${esc(taste.style.label)}</p>
      <p class="sub">${esc(taste.style.note)}</p>
      ${summary ? `<p class="summary">${esc(summary)}</p>` : ""}
      ${summaryControl}
    </div>`;
}

// Highest rated: the favourites' posters with their stars.
function highestRated(ctx, taste, isMe) {
  return `<div class="sub-h hr-h"><h3 class="h3">Highest rated</h3>${isMe && taste.ratedCount > taste.favourites.length ? `<button class="link" data-libgo
    data-sort="rating">See all ${taste.ratedCount} by rating</button>` : ""}</div>
      <div class="row">${taste.favourites.map((f) => {
        const m = ctx.byId.get(f.id);
        return m ? `<div class="card">${poster(m)}<p class="cap">${starText(f.rating)}</p></div>` : "";
      }).join("")}</div>`;
}

// "3 movies to go until 50 watched. 12 this year, 20 last year."
function progressLine(taste, entries, now) {
  if (!taste.watchedCount) return "";
  const { goal, left } = nextMilestone(taste.watchedCount);
  const y = yearCompare(entries, now);
  const years = y.thisYear || y.lastYear ? ` ${y.thisYear} watched in ${y.year}${y.lastYear ? `, ${y.lastYear} in ${y.year - 1}` : ""}.` : "";
  return `<p class="meta taste-progress"><b>${left} movie${left === 1 ? "" : "s"} to go</b> until ${goal.toLocaleString("en-US")} watched.${years}</p>`;
}

// Your records, each one a button that opens the movie.
function recordsPanel(ctx, now) {
  const r = records(ctx.state.me.entries, ctx.byId);
  const row = (label, x, note) => (x ? `<li><span class="rec-l">${label}</span>
    <button class="link rec-m" data-open="${esc(x.movie.id)}">${esc(x.movie.title)}</button><span class="rec-n">${esc(note(x))}</span></li>` : "");
  const rows = [
    row("Longest", r.longest, (x) => lengthText(x.movie.runtime)),
    row("Shortest", r.shortest, (x) => lengthText(x.movie.runtime)),
    row("Oldest", r.oldest, (x) => String(x.movie.year)),
    row("Newest", r.newest, (x) => String(x.movie.year)),
    row("First logged", r.first, (x) => dateText(x.e.at, now)),
  ].join("");
  if (!rows || ctx.taste.watchedCount < 3) return "";
  return `<div class="panel"><h3>Your records</h3><ul class="recs">${rows}</ul>
    ${r.days >= 1 ? `<p class="meta">Played back to back, your movies would run for ${r.days} day${r.days === 1 ? "" : "s"}.</p>` : ""}
    <p class="meta">Only you see this panel.</p></div>`;
}

// Genres with nothing watched yet. Shown once you've watched a few, and only when the
// list is short enough to be a nudge and not a telling-off.
function blindSpotsPanel(taste) {
  const spots = blindSpots(taste.genres, GENRES);
  if (taste.watchedCount < 10 || !spots.length || spots.length > 8) return "";
  return `<div class="panel"><h3>Not tried yet</h3>
    <p class="sub">You haven't watched ${spots.length === 1 ? "a single movie from this genre" : "anything from these genres"}:</p>
    <div class="tags">${spots.map((g) => `<span class="tag" style="--c:${genreColour(g)}">${esc(g)}</span>`).join("")}</div>
    <p class="meta">Only you see this panel.</p></div>`;
}

export function meView(ctx) {
  const { taste, state } = ctx;
  const profile = state.me.profile;
  const now = Date.now();
  return `<section class="sec taste-page" style="--accent:${ACCENT_COLOURS[profile.accent] || ACCENT_COLOURS.red}">
    <div class="sec-h"><h2>Your taste</h2>
      <span class="taste-btns">      <button class="btn sm" data-action="profile-edit">${ICONS.gear}<span>Customize</span></button></span></div>
    ${tileShelf({ title: "Your stuff", ids: ["stats", "share", "diary", "lists", "badges", "series"], state: { watched: taste.watchedCount,
      shared: ctx.state.mode === "shared", off: [ctx.state.listsOn ? "" : "lists"] }, id: "your-stuff", pics: tilePics(ctx) })}
    <p class="sub">Friends see this page, plus all your reviews.</p>
    ${profile.hide.length ? `<p class="meta hidden-note">Hidden on your page right now: ${profile.hide.map((k) => esc(sectionLabel(k))).join(", ")}. <button class="link"
      data-action="profile-edit">Change</button></p>` : ""}
    ${progressLine(taste, state.me.entries, now)}
    ${!taste.watchedCount ? emptyState({ cls: "taste-empty", mood: "think", title: "Your taste page is blank for now",
      text: "Mark a movie <b>Watched</b>, give it some stars, and this page fills itself in.", actions: `<a class="btn pri" href="#search">Find a movie</a>` }) : ""}
    ${!profile.bio && !profile.tagline && !profile.favs.length ? `<div class="tcard tc-hint">
      <p class="tcard-t">Make it yours</p><p>Write a bit about your taste, pick your favourite four and choose what friends see.</p>
      <button class="btn sm" data-action="profile-edit">${ICONS.gear}<span>Customize</span></button></div>` : ""}
    ${taste.watchedCount >= STATS_MIN ? `<a class="tcard st-promo"
      href="#stats"><b class="tcard-t">See your stats</b>
      <span>A calendar of your movie days, movies per month, genres over time, top directors and actors, and more.</span><i aria-hidden="true">›</i></a>` : ""}
    ${tasteBlock(ctx, taste, { summary: state.me.tasteSummary, profile, earned: state.me.badges, isMe: true,
      extraPanels: taste.watchedCount ? recordsPanel(ctx, now) + blindSpotsPanel(taste) : "" })}
    ${taste.watchedCount >= 3 || ctx.state.lists?.some?.((l) => l.owner === state.meId) ? listsShelf(ctx, state.meId, { isMe: true }) : ""}
    ${state.me.starter ? "" : `<div class="panel starter">
      <h3>Your taste starter</h3>
      <p class="sub">Optional: tell Markey which genres you love or skip to get picks before you've rated much.</p>
      <button class="btn sm" data-action="starter-open">Start it</button>
    </div>`}
  </section>`;
}

// Your Taste page as a part (ui/app/parts.js): the page is one element, so it's one part. The app writes it
// in a step of its own, then puts it on the page a few pieces per frame, top first (NOD-517).
//
// If you do this: take it out of the `parts` list in ui/app/app.js
// Then this happens: the page still works, but it's built in one go again: a freeze of a
// quarter to a third of a second on an old iPhone when it opens.
export const meParts = (ctx) => [{ key: "page", html: meView(ctx) }];
