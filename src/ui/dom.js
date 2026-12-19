// Small helpers every view uses: escaping text, posters, stars and icons.
import { presetOf, avatarSvg } from "./avatars.js";
import { safePhoto } from "../logic/friends/profile-look.js";

// Change a part of the page only when the new value is different. Writing the same value again
// still counts as a change for the browser: observers fire, styles are worked out again, and a
// screen reader may read it out again.
//
// If you do this: el.setAttribute(name, value) (or el.hidden =, el.textContent =) on every redraw
// Then this happens: every tap "changes" the header and the bell even when nothing in them did
// (STANDARDS Code 6, tests/idle.test.js). Use these three instead.
export function setAttr(el, name, value) {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
}
export function setHidden(el, hidden) {
  if (el && el.hidden !== hidden) el.hidden = hidden;
}
export function setText(el, text) {
  if (el && el.textContent !== (text ?? "")) el.textContent = text ?? "";
}

// ALWAYS run text from the database, Claude or other people through esc()
// before putting it in HTML. Otherwise a movie titled "<script>" could run code.
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const GENRE_COLOURS = {
  Action: "#e8343e", Adventure: "#f07c1f", Animation: "#16a9c4", Biography: "#8a6fe0",
  Comedy: "#f2b705", Crime: "#5f7590", Documentary: "#6f9a58", Drama: "#a8395e",
  Family: "#2fb57a", Fantasy: "#8f4fd8", History: "#9c6b3f", Horror: "#9a1b30",
  Musical: "#f0569b", Mystery: "#3a5ea0", Romance: "#f0475e", "Sci-Fi": "#2164d4",
  Sport: "#1f9e5c", Thriller: "#45568c", War: "#767d3e", Western: "#b8652c",
};
export const genreColour = (g) => GENRE_COLOURS[g] || "#6b4a57";

// True on a phone-sized screen: the same width where the tabs move to the bottom (base.css).
export function isPhone() {
  try {
    return window.matchMedia("(max-width:759px)").matches;
  } catch {
    return false;
  }
}

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// Real posters from TMDB, keyed by movie id (filled in by store.loadPosters).
// v1 never fills it, so v1 keeps its drawn posters.
let posterPaths = null;
const wanted = new Map(); // drawn movies with no poster looked up yet: id -> { id, title, year }
export function usePosters(map) {
  posterPaths = map;
}
// What the server needs to look up this movie's poster, if it still needs one.
export function posterAsk(id) {
  if (posterPaths?.has(id)) {
    wanted.delete(id);
    return null;
  }
  return wanted.get(id) || null;
}
const TMDB_IMG = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/;
// The real poster's address at a TMDB size (w92, w342, w500, w780), or "" when there isn't one (v1).
export function posterUrl(id, size = "w342") {
  const path = posterPaths?.get(id);
  return typeof path === "string" && TMDB_IMG.test(path) ? `https://image.tmdb.org/t/p/${size}${path}` : "";
}

// The smallest TMDB picture that still looks sharp in each spot (a spot's width x2 for
// sharp phone screens). Smaller picture = fewer bytes = faster. Anything else gets w342.
const POSTER_SIZE = { xs: "w92", sm: "w154", feat: "w500" };

// Pictures that have already arrived, so a redraw shows them at once with no shimmer.
const loaded = new Set();
// Each poster shimmers grey until its picture arrives ("ploaded" switches the shimmer off).
// A picture that fails to load is taken away, so the drawn poster and its title show instead.
// Load and error don't bubble, so this listens on the way down (capture).
export function watchPosters(doc) {
  doc.addEventListener("load", (ev) => {
    const box = posterBox(ev.target);
    if (!box) return;
    loaded.add(ev.target.getAttribute("src"));
    box.classList.add("ploaded");
  }, true);
  doc.addEventListener("error", (ev) => {
    // A tile's picture (ui/views/tiles.js) that won't load just goes, leaving its colours.
    if (ev.target?.tagName === "IMG" && ev.target.parentElement?.classList.contains("ft-pic")) {
      ev.target.remove();
      return;
    }
    const box = posterBox(ev.target);
    if (!box) return;
    ev.target.remove();
    box.classList.remove("img", "ploaded");
  }, true);
}
function posterBox(el) {
  return el?.tagName === "IMG" && el.parentElement?.classList.contains("poster") ? el.parentElement : null;
}

// A poster drawn from the movie's genres: no images needed. With a real poster,
// the picture covers the drawing; the drawing stays underneath while it loads.
//   later  true: the picture is fetched after the ones you can see (a billboard pick waiting its turn)
//   later  a picture nobody can see yet (the billboard's waiting picks): fetched last
//   first  the one big picture on screen (the billboard's showing pick): fetched first
//   cls    the screen's own class for a poster that looks different there (series.css .sr-fan-p)
export function poster(movie, { badge = "", size = "", later = false, first = false, cls = "" } = {}) {
  const path = posterPaths?.get(movie.id);
  if (posterPaths && path === undefined) wanted.set(movie.id, { id: movie.id, title: movie.title, year: movie.year });
  const src = posterUrl(movie.id, POSTER_SIZE[size] || "w342");
  const img = src ? `<img src="${src}" alt="" loading="${size === "feat" ? "eager" : "lazy"}"${later ? ` fetchpriority="low"` : first ? ` fetchpriority="high"` : ""} decoding="async">` : "";
  const arrived = img && loaded.has(src) ? " ploaded" : "";
  const h = hash(movie.id);
  const a = genreColour(movie.genres[0]);
  const b = genreColour(movie.genres[1] || movie.genres[0]);
  const len = movie.title.length;
  const fit = len > 34 ? "xl" : len > 16 ? "l" : "";
  // The spoken name holds every word on the poster, in the same order (title, year, badge),
  // so someone using voice control can say what they see ("Get Out 2017").
  // If you do this: make the name only the title
  // Then this happens: "Click Get Out 2017" finds nothing, and axe's label-in-name rule fails.
  const said = [movie.title, movie.year, spokenBadge(badge)].filter(Boolean).join(", ");
  return `<button class="poster p${h % 3} ${fit} ${size}${cls ? ` ${cls}` : ""}${img ? " img" : ""}${arrived}" data-open="${esc(movie.id)}"
    style="--a:${a};--b:${b};--x:${20 + (h % 60)}%;--y:${15 + ((h >> 5) % 50)}%"
    aria-label="${esc(said)}">${img}
    <span class="pt">${esc(movie.title)}</span>
    <span class="pm">${esc(movie.year || "")}</span>
    ${badge ? `<span class="pb">${badgeShown(badge)}</span>` : ""}
    ${img ? `<span class="po" aria-hidden="true"><b>${esc(movie.title)}</b>${movie.year ? ` <span>${esc(movie.year)}</span>` : ""}</span>` : ""}
  </button>`;
}

// A poster's corner badge in words: "★★★★½" and "★ 4.5" say "4.5 stars", "✓" says "watched".
// Words like "Marked" or "Both" are said as they are.
function spokenBadge(badge) {
  const text = String(badge || "").trim();
  if (!text) return "";
  if (text === "✓") return "watched";
  const number = text.match(/^★\s*(\d+(?:\.\d+)?)$/);
  if (number) return `${number[1]} stars`;
  if (/^[★½]+$/.test(text)) {
    const n = (text.match(/★/g) || []).length + (text.includes("½") ? 0.5 : 0);
    return `${n} star${n === 1 ? "" : "s"}`;
  }
  return text;
}

// The badge as drawn. A "½" is drawn by the style sheet (.pb-half), not written as a letter:
// voice control needs the poster's spoken name to hold its written words in the same order,
// and "4.5 stars" can't hold a "½" without saying it twice.
// If you do this: write the ½ into the badge as text again
// Then this happens: every half-star poster fails axe's label-in-name rule (real-browser.test.js).
function badgeShown(badge) {
  return String(badge).replace(/½/g, `<span class="pb-half" aria-hidden="true"></span>`);
}

// 4.5 -> "★★★★½"
export function starText(r) {
  if (typeof r !== "number") return "";
  return "★".repeat(Math.floor(r)) + (r % 1 ? "½" : "");
}

// A word for each rating, shown beside the stars. 2, 4 and 5 match the quick start's
// "Not for me", "Liked it" and "Loved it".
export const RATING_WORDS = { 0.5: "Awful", 1: "Bad", 1.5: "Weak", 2: "Not for me", 2.5: "So-so", 3: "It's okay", 3.5: "Good", 4: "Liked it", 4.5: "Great", 5: "Loved it" };

// Tap the left half of a star for a half star, the right half for a full one.
// popTo: stars up to this value bounce in (right after a rating).
export function starInput(current, movieId, popTo = 0) {
  let html = `<div class="stars" role="group" aria-label="Your rating">`;
  for (let i = 1; i <= 5; i++) {
    const fill = current >= i ? "full" : current >= i - 0.5 ? "half" : "";
    const pop = popTo && i - 0.5 <= popTo ? " pop" : "";
    html += `<span class="star ${fill}${pop}" style="--i:${i}">★
      <button data-rate="${i - 0.5}" data-id="${esc(movieId)}" aria-label="${i - 0.5} stars" aria-pressed="${current === i - 0.5}"></button>
      <button data-rate="${i}" data-id="${esc(movieId)}" aria-label="${i} ${i === 1 ? "star" : "stars"}" aria-pressed="${current === i}"></button>
    </span>`;
  }
  return html + `<span class="star-n">${current ? `${current} / 5${RATING_WORDS[current] ? ` · ${RATING_WORDS[current]}` : ""}` : "Tap to rate"}</span></div>`;
}

// Turns a recommendation reason into words.
export function reasonText(reason, movieTitle, nameOf) {
  switch (reason.type) {
    case "sent": return `${nameOf(reason.who)} sent you this`;
    case "director": return `Because you loved ${movieTitle(reason.movieId)}`;
    case "similar": return `If you liked ${movieTitle(reason.movieId)}`;
    case "friend": return `${nameOf(reason.who)} gave it ${starText(reason.rating)}`;
    case "genre": return `You rate ${reason.genre} highly`;
    case "starter": return `Because you love ${reason.genre}`;
    case "actor": return `Because you like ${reason.actor}`;
    default: return "";
  }
}

// "148 min" reads slower than "2h 28m".
export const runtimeText = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}` : `${min}m`);

export function timeAgo(ms) {
  const d = Math.round((Date.now() - ms) / 86400000);
  if (d < 1) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Markey: a little bookmark (a "mark") who gives recommendations and tips.
// mood: "happy" | "think" | "wow" | "sleepy"
export function markey(mood = "happy", size = 72) {
  const eyes = {
    happy: `<circle cx="31" cy="38" r="4.2" fill="#1b0b10"/><circle cx="49" cy="38" r="4.2" fill="#1b0b10"/><circle cx="32.5" cy="36.5" r="1.4"
      fill="#fff"/><circle cx="50.5" cy="36.5" r="1.4" fill="#fff"/>`,
    think: `<circle cx="32" cy="35" r="4" fill="#1b0b10"/><circle cx="50" cy="35" r="4" fill="#1b0b10"/><circle cx="33.5" cy="33.5" r="1.3"
      fill="#fff"/><circle cx="51.5" cy="33.5" r="1.3" fill="#fff"/>`,
    wow: `<circle cx="31" cy="37" r="5" fill="#1b0b10"/><circle cx="49" cy="37" r="5" fill="#1b0b10"/><circle cx="32.8" cy="35.2" r="1.7"
      fill="#fff"/><circle cx="50.8" cy="35.2" r="1.7" fill="#fff"/>`,
    sleepy: `<path d="M26.5 39q4.5 3 9 0M44.5 39q4.5 3 9 0" stroke="#1b0b10" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,
  }[mood];
  const mouth = {
    happy: `<path d="M33 48q7 7 14 0" stroke="#1b0b10" stroke-width="2.6" fill="#7a1020" stroke-linecap="round"/>`,
    think: `<path d="M36 50h8" stroke="#1b0b10" stroke-width="2.6" stroke-linecap="round"/>`,
    wow: `<ellipse cx="40" cy="50" rx="4" ry="5" fill="#7a1020" stroke="#1b0b10" stroke-width="2.2"/>`,
    sleepy: `<path d="M36 50q4 2.5 8 0" stroke="#1b0b10" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  }[mood];
  return `<svg class="markey" viewBox="0 0 80 100" width="${size}" height="${size * 1.25}" role="img" aria-label="Markey">
    <ellipse cx="40" cy="96" rx="24" ry="3.5" fill="#000" opacity=".25"/>
    <path d="M10 66q-8 2-8-6" stroke="#b01e35" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M70 66q8 2 8-8" stroke="#b01e35" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M18 4h44a8 8 0 0 1 8 8v80L40 74 10 92V12a8 8 0 0 1 8-8z" fill="#e8343e"/>
    <path d="M52 4h10a8 8 0 0 1 8 8v80L52 81z" fill="#b01e35"/>
    <path d="M16 8q-3 2-3 8v60" stroke="#ff8a95" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".8"/>
    <rect x="22" y="4" width="36" height="9" rx="2" fill="#ffd23f"/>
    <circle cx="25" cy="47" r="4" fill="#ff7a88" opacity=".7"/><circle cx="55" cy="47" r="4" fill="#ff7a88" opacity=".7"/>
    ${eyes}${mouth}
  </svg>`;
}

// Markey with a speech bubble. text is HTML: pass only our own fixed wording,
// or run anything else through esc() first.
export function markeySays(text, mood = "happy", size = 64) {
  return `<div class="says">${markey(mood, size)}<p class="bubble">${text}</p></div>`;
}

// The one look for every "nothing here" spot: Markey, a short headline, one line that
// says what to do, and (when there is one) the button that does it.
//   title, text   HTML: pass only our own fixed wording, or run anything else through esc() first
//   actions       the buttons, as HTML. The first one is the next step, so make it "btn pri"
//   small         true inside a section that already has a heading (Lately, Movie nights)
//   cls           an extra class of the spot's own, for its tests and any spacing it needs
//
// If you do this: write an empty message as a plain grey line (<p class="sub">) under a heading
// Then this happens: ui/info.js folds it away behind a small ⓘ, so an empty section looks
// broken instead of saying "nothing yet, here's what to do".
export function emptyState({ title, text = "", mood = "sleepy", actions = "", small = false, cls = "" }) {
  return `<div class="mm-empty${small ? " sm" : ""}${cls ? ` ${cls}` : ""}">${markey(mood, small ? 40 : 60)}
    <div class="mm-empty-t"><b class="mm-empty-h">${title}</b>${text ? `<p>${text}</p>` : ""}${actions ? `<div class="btns">${actions}</div>` : ""}</div></div>`;
}

// The one look for a whole page that can't show: a link to something that isn't there, or a
// tab that broke. Bigger than emptyState and centred, because it IS the page.
//   title, text   HTML: our own fixed wording only
//   actions       the buttons, as HTML: the way out comes first, as "btn pri"
export function oopsPage({ title, text = "", mood = "sleepy", actions = "", cls = "" }) {
  return `<section class="sec oops${cls ? ` ${cls}` : ""}">${markey(mood, 88)}<h2>${title}</h2>
    ${text ? `<p class="oops-t">${text}</p>` : ""}${actions ? `<div class="btns">${actions}</div>` : ""}</section>`;
}

// A profile photo, or the first letter of the name when there's no photo.
// A friend's picture and name that open their profile (#friends/<id>). Anyone without a
// page you can open (not a friend, profile not open to everyone) stays plain.
// Use it only where it isn't already inside a button or a link: a link inside a
// button is broken HTML, and the tap would open both.
// A link holding only a picture gets a spoken name ("Sam's profile"). Without it a screen
// reader says just "link", and the person can't tell whose page it opens.
export function whoLink(ctx, id, inner) {
  const onlyPicture = /^\s*<(img|svg|span class="av)/.test(inner);
  const mine = id && id === ctx.state.meId;
  const say = onlyPicture ? ` aria-label="${mine ? "Your taste page" : `${esc(ctx.nameOf?.(id) || "Their")}${ctx.nameOf?.(id) ? "'s" : ""} profile`}"` : "";
  if (mine) return `<a class="who-link" href="#taste"${say}>${inner}</a>`;
  return canOpen(ctx, id) ? `<a class="who-link" href="#friends/${encodeURIComponent(id)}"${say}>${inner}</a>` : inner;
}

// The same, for a picture or name that sits INSIDE a button (a line of Lately opens the
// movie; its picture opens the person). ui/friends-events.js catches the tap first.
export function whoTap(ctx, id, inner) {
  return canOpen(ctx, id) ? `<span class="who-tap" data-who="${esc(id)}" title="Open profile">${inner}</span>` : inner;
}

const canOpen = (ctx, id) => Boolean(id) && id !== ctx.state.meId &&
  ((ctx.friends || []).some((f) => f.id === id) || (ctx.publicPeople || []).some((f) => f.id === id));

// size: true = big (64px); "sm" (28px) or "xs" (22px) for faces in a line of text. The sizes
// live with .av in screens.css, so a screen never restyles a face itself.
export function avatar(p, size = false) {
  const cls = size === true ? "av lg" : size ? `av av-${size}` : "av";
  const drawn = presetOf(p.avatarUrl); // one of the drawn pictures (ui/avatars.js)
  if (drawn) return avatarSvg(drawn, cls);
  // Only a Google sign-in photo is ever loaded; any other address shows the initial
  // (logic/friends/profile-look.js safePhoto says why). no-referrer: Google isn't told which page asked.
  const photo = safePhoto(p.avatarUrl);
  return photo
    ? `<img class="${cls}" src="${esc(photo)}" alt="" referrerpolicy="no-referrer">`
    : `<span class="${cls} initial" aria-hidden="true">${esc((p.name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
}

const P = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONS = {
  home: P('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  library: P('<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="16" rx="1"/><path d="M17.5 5l3.5 14.5"/>'),
  friends: P('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.4 0 4 1.5 4.5 4"/>'),
  me: P('<path d="M4 18V6M9 18V10M14 18V4M19 18v-6"/>'),
  alert: P('<path d="M12 3.5L22 20H2z"/><path d="M12 10v4.5M12 17.5v.5"/>'),
  lock: P('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  play: P('<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>'),
  send: P('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
  thumbDown: P('<path d="M17 14V3"/><path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.5l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z"/>'),
  share: P('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>'),
  close: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 ' +
    '1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 ' +
    '0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 ' +
    '1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 ' +
    '1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  download: P('<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'),
  check: P('<path d="M5 12.5l4.5 4.5L19 7"/>'),
  pen: P('<path d="M4 20l1-4.5L16.3 4.2a2.3 2.3 0 0 1 3.3 3.3L8.5 19z"/><path d="M14 6.5l3.5 3.5"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.5"/>'),
  heart: P('<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/>'),
  like: P('<path d="M7 10v9.5M7 10l3.2-6c1.6 0 2.3 1 2 2.5L11.5 10H18a2 2 0 0 1 2 2.3l-1.2 6a2 2 0 0 1-2 1.7H7"/><path d="M3 10h4v10H3z"/>'),
  nope: P('<path d="M7 14V4.5M7 14l3.2 6c1.6 0 2.3-1 2-2.5L11.5 14H18a2 2 0 0 0 2-2.3l-1.2-6A2 2 0 0 0 16.8 4H7"/><path d="M3 4h4v10H3z"/>'),
  left: P('<path d="M15 5l-7 7 7 7"/>'),
  right: P('<path d="M9 5l7 7-7 7"/>'),
  calendar: P('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  bell: P('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>'),
  trophy: P('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4"/>'),
  spark: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'),
};
