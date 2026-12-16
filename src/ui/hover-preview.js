// The hover preview: rest the mouse on a poster and it grows into a card, like a streaming
// site. The card has the movie's art (and its trailer, once you press play), Mark it,
// Watched, star rating, Not interested, Plan a movie night, and the facts: Markey's guess,
// year, age rating, length, genres, who made it, and what your friends gave it.
//
// Computers only. Phones and tablets have no "pointing at", so nothing here runs for a
// finger: they keep tapping a poster to open the movie.
//
// How it fits in:
//   - The card is NOT inside the page's tabs. It floats in its own layer (#hp-layer, added
//     to the end of the page), so a redraw of the tab underneath can't wipe it out.
//   - Its buttons carry the same data-* labels as every other button (data-status,
//     data-rate, data-open, data-action="hide"), so ui/events.js already knows what to do
//     with a click. Only the trailer button is handled here.
//   - The trailer plays in YouTube's player only after you press its button. Nothing is
//     sent to YouTube by pointing at a poster (the privacy policy promises exactly that).
//
// If you do this: put the card inside the row of posters
// Then this happens: the row cuts it off (rows hide whatever sticks out, that's how they
// scroll sideways), and the next redraw deletes it while your mouse is still on it.
import { esc, posterUrl, genreColour, starInput, ICONS } from "./dom.js";
import { runtimeText } from "./shelves.js";
import { nightQuick } from "./nights.js";
import { motionOff, getPrefs } from "./settings/prefs.js";
import { panelOpen } from "./closing.js";
import { youtubeId } from "../logic/validate.js";
import { dwellFor, previewWidth, placePreview, friendAverage, friendsText, shortText } from "../logic/hover-preview.js";

const half = (x) => Math.round(x * 2) / 2;
const PLAY = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>`;
const DOWN = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>`;

// ---- drawing ----------------------------------------------------------------

// The top of the card: the movie's art, its title, and the trailer button.
// The website has real posters, so the art is the poster cropped wide (its top third, where the
// faces usually are). v1 has drawn posters, so the art is the movie's genre colours.
export function previewMedia(ctx, m) {
  const art = posterUrl(m.id, "w500");
  const trailer = youtubeId(ctx.state.details.get(m.id)?.trailer);
  const len = m.title.length;
  return `<button class="hp-open" data-open="${esc(m.id)}" aria-label="Open ${esc(m.title)}">
      ${art ? `<img src="${art}" alt="" decoding="async">` : ""}
      <span class="hp-shade" aria-hidden="true"></span>
      <b class="hp-title${len > 34 ? " xl" : len > 18 ? " l" : ""}">${esc(m.title)}</b>
    </button>
    ${trailer ? `<button class="hp-play" data-hp="trailer" data-v="${esc(trailer)}" aria-label="Play the trailer for ${esc(m.title)}">${PLAY}<span>Trailer</span></button>` : ""}`;
}

// The trailer, playing where the art was. The same YouTube address the movie's page uses
// (youtube-nocookie.com: no cookies until the video plays).
function trailerMedia(m, v) {
  return `<iframe src="https://www.youtube-nocookie.com/embed/${esc(v)}?autoplay=1&rel=0&playsinline=1" title="Trailer for ${esc(m.title)}"
    allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
    <button class="hp-stop" data-hp="stop" aria-label="Stop the trailer" data-tip="Stop the trailer">${ICONS.close}</button>`;
}

// Everything under the art: the buttons, then the facts.
function previewBody(ctx, m) {
  const id = esc(m.id);
  const t = esc(m.title);
  const { state } = ctx;
  const e = state.me.entries[m.id];
  const status = e?.s || "";
  const watched = status === "watched";
  const guess = watched ? null : ctx.guessFor(m.id);
  const details = state.details.get(m.id);
  const overview = shortText(details?.overview);
  const friends = friendsText(friendAverage(ctx.friends.map((f) => f.entries), m.id));
  const night = nightQuick(ctx, m) ? `<button class="hp-btn" data-open="${id}" data-night-plan="${id}" aria-label="Plan a movie night for ${t}"
    data-tip="Plan a movie night">${ICONS.calendar}</button>` : "";
  // Mark it flips to a gold tick; pressing the tick takes the movie back off your list.
  // A watched movie has no Mark button: moving it back to Marked would wipe its rating.
  const mark = watched ? ""
    : status === "want" ? `<button class="hp-btn on" data-status="" data-id="${id}" aria-pressed="true" aria-label="${t} is Marked. Unmark it"
      data-tip="Marked. Press to unmark">${ICONS.check}</button>`
    : `<button class="hp-btn pri" data-status="want" data-id="${id}" aria-pressed="false" aria-label="Mark ${t}" data-tip="Mark it">${ICONS.plus}</button>`;
  const seen = watched ? `<span class="hp-seen">${ICONS.check}<span>Watched</span></span>`
    : `<button class="hp-btn" data-status="watched" data-id="${id}" aria-label="I've watched ${t}" data-tip="Watched it">${EYE}</button>`;
  const nope = status || state.me.hidden[m.id] ? ""
    : `<button class="hp-btn" data-action="hide" data-id="${id}" aria-label="Not interested in ${t}" data-tip="Not interested">${ICONS.nope}</button>`;
  const cast = (m.cast || []).slice(0, 3);
  const facts = [
    m.year ? `<span>${esc(m.year)}</span>` : "",
    m.rating && m.rating !== "NR" ? `<span class="hp-age">${esc(m.rating)}</span>` : "",
    runtimeText(m.runtime) ? `<span>${esc(runtimeText(m.runtime))}</span>` : "",
  ].filter(Boolean).join("");
  return `<div class="hp-btns">
      ${mark}${seen}${nope}${night}
      <button class="hp-btn hp-more" data-open="${id}" aria-label="More about ${t}" data-tip="More info">${DOWN}</button>
    </div>
    ${watched ? `<div class="hp-rate">${starInput(e.r, m.id)}</div>` : ""}
    <p class="hp-facts">${guess != null ? `<b class="hp-fit" title="Markey's guess at what you'd give it">★ ${half(guess).toFixed(1).replace(".0", "")} for you</b>` : ""}${facts}</p>
    <p class="hp-genres">${m.genres.map((g) => `<span style="--c:${genreColour(g)}">${esc(g)}</span>`).join("")}</p>
    ${overview ? `<p class="hp-over">${esc(overview)}</p>` : ""}
    <p class="hp-by">${m.director ? `Directed by <b>${esc(m.director)}</b>` : ""}${cast.length ? `${m.director ? " · " : ""}With ${esc(cast.join(", "))}` : ""}</p>
    ${friends ? `<p class="hp-friends">${ICONS.friends}<span>${esc(friends)}</span></p>` : ""}`;
}

// ---- the moving parts -------------------------------------------------------
// Only where there's a real mouse and room for the card. Asked each time, so plugging
// in a mouse or dragging the window wider just works.
const canHover = () => {
  try {
    return window.matchMedia("(hover:hover) and (pointer:fine)").matches && window.innerWidth >= 760;
  } catch {
    return false;
  }
};
// The poster cards that get a preview: the ones in a tab's rows and grids. Posters inside
// an open movie ("More like this") are left alone: the movie's page is already on top.
const cardOf = (target) => {
  const el = target instanceof Element ? target.closest(".card") : null;
  if (!el || !el.closest("#view") || !target.closest(".poster, .qa")) return null;
  return el.querySelector(":scope > .poster[data-open]") ? el : null;
};
const idOf = (cardEl) => cardEl.querySelector(":scope > .poster[data-open]").dataset.open;

// The card itself, sized from the poster it grows out of.
function makeCard(ctx, m, poster) {
  const el = document.createElement("div");
  el.className = "hp";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", `Preview of ${m.title}`);
  el.dataset.id = m.id;
  el.style.setProperty("--a", genreColour(m.genres[0]));
  el.style.setProperty("--b", genreColour(m.genres[1] || m.genres[0]));
  el.style.width = `${previewWidth(poster.width)}px`;
  el.innerHTML = `<div class="hp-media">${previewMedia(ctx, m)}</div><div class="hp-body">${previewBody(ctx, m)}</div>`;
  return el;
}

// Put the card over its poster. The layer scrolls with the page, so the screen spot
// from placePreview is turned into a spot on the page.
function place(el, poster) {
  const header = document.querySelector("header.top")?.getBoundingClientRect().bottom || 0;
  const spot = placePreview({
    poster,
    minTop: header + 8,
    card: { width: el.offsetWidth, height: el.offsetHeight },
    view: { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight },
  });
  el.style.left = `${spot.left + window.scrollX}px`;
  el.style.top = `${spot.top + window.scrollY}px`;
  el.style.transformOrigin = `${spot.originX}px ${spot.originY}px`;
  el.style.setProperty("--hp-s", String(spot.scale));
}

// The card's Play trailer and Stop buttons.
function playOrStop(showing, t, m, getCtx) {
  const media = showing.el.querySelector(".hp-media");
  if (t.dataset.hp === "trailer" && youtubeId(t.dataset.v)) {
    showing.playing = true;
    showing.el.classList.add("playing");
    media.innerHTML = trailerMedia(m, t.dataset.v);
  } else if (t.dataset.hp === "stop") {
    showing.playing = false;
    showing.el.classList.remove("playing");
    media.innerHTML = previewMedia(getCtx(), m);
  }
}


// Grow out of the poster. With animations off it's simply there.
function growIn(el) {
  if (motionOff()) el.classList.add("in");
  else {
    void el.offsetWidth;
    requestAnimationFrame(() => el.classList.add("in"));
  }
}

// now: skip the shrink-away (something else is taking the screen).
function shrinkAway(el, now) {
  if (now || motionOff()) {
    el.remove();
    return;
  }
  el.classList.remove("in");
  el.classList.add("out");
  setTimeout(() => el.remove(), 170);
}

// A tap on the open card: a button that opens the movie, or play and stop.
function cardTap(ev, showing, { close, getCtx }) {
  const t = ev.target instanceof Element ? ev.target.closest("[data-hp],[data-open]") : null;
  if (!t || !showing) return;
  // Opening the movie: ui/events.js does the opening (this click reaches it next), and
  // the card steps aside just after.
  //
  // If you do this: close the card right here
  // Then this happens: the button you pressed is gone before events.js measures it, and
  // the movie's page grows out of the screen's top-left corner instead of out of the card.
  if (t.dataset.open !== undefined) {
    setTimeout(() => close(true), 0);
    return;
  }
  const m = getCtx().byId.get(showing.id);
  if (m) playOrStop(showing, t, m, getCtx);
}

//   store   saved data (to hear when a Mark or a rating lands, and to fetch the trailer)
//   ui      the screen's state (to know when a movie or Settings is open on top)
//   getCtx  everything worked out from saved data (ui/derive.js)
export function bindHoverPreview({ store, ui, getCtx }) {
  let pending = null;   // waiting to open: { id, cardEl, timer }
  let showing = null;   // open now: { id, el, playing, leaveTimer }
  let lastClosed = 0;
  let mouse = { x: 0, y: 0 };
  let layer = null;

  const allowed = () => canHover() && getPrefs().hoverPreview && !panelOpen(ui) && !ui.signIn; // can be turned off in Settings

  function getLayer() {
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "hp-layer";
      document.body.appendChild(layer);
      layer.addEventListener("click", onCardClick);
    }
    return layer;
  }

  function disarm() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending = null;
  }

  function arm(cardEl) {
    const id = idOf(cardEl);
    if (showing?.id === id || pending?.id === id) return;
    disarm();
    const timer = setTimeout(() => {
      const p = pending;
      pending = null;
      if (!p || !allowed()) return;
      // A redraw may have swapped the poster for a fresh copy while we waited: find the
      // one under the mouse now.
      let el = p.cardEl;
      if (!el.isConnected) {
        const under = document.elementFromPoint?.(mouse.x, mouse.y);
        el = under ? cardOf(under) : null;
        if (!el || idOf(el) !== p.id) return;
      }
      open(p.id, el);
    }, dwellFor(Date.now(), showing ? Date.now() : lastClosed));
    pending = { id, cardEl, timer };
  }

  function open(id, cardEl) {
    const ctx = getCtx();
    const m = ctx.byId.get(id);
    if (!m) return;
    close(true);
    const poster = cardEl.querySelector(":scope > .poster").getBoundingClientRect();
    const el = makeCard(ctx, m, poster);
    getLayer().appendChild(el);
    showing = { id, el, playing: false, leaveTimer: null };
    place(el, poster);
    el.addEventListener("pointerleave", () => leave());
    el.addEventListener("pointerenter", () => stay());
    growIn(el);
    // The trailer and the overview are saved per movie. Read them now (a movie is only
    // read once, then remembered), and add them to the card when they arrive.
    if (!store.state.details.has(id)) {
      store.getDetails(id).then((d) => {
        if (d && showing?.id === id) refresh();
      }).catch(() => {});
    }
  }

  // Saved data changed (a Mark, a rating, the trailer arriving): redraw the card's words
  // and buttons in place. A playing trailer is left alone so it doesn't start over.
  function refresh() {
    if (!showing) return;
    const ctx = getCtx();
    const m = ctx.byId.get(showing.id);
    // Not interested: the movie leaves the row, so its card goes too.
    if (!m || ctx.state.me.hidden[showing.id]) {
      close();
      return;
    }
    const hadFocus = showing.el.contains(document.activeElement);
    showing.el.querySelector(".hp-body").innerHTML = previewBody(ctx, m);
    if (!showing.playing) showing.el.querySelector(".hp-media").innerHTML = previewMedia(ctx, m);
    // The button you pressed was redrawn: keep the keyboard on the card's first button.
    if (hadFocus) showing.el.querySelector(".hp-btns button")?.focus({ preventScroll: true });
  }

  const onCardClick = (ev) => cardTap(ev, showing, { close, getCtx });

  // The mouse left the card: close after a moment, unless it comes back. A playing
  // trailer gets longer, so a small slip of the hand doesn't cut it off.
  function leave() {
    if (!showing || showing.leaveTimer) return;
    const s = showing;
    s.leaveTimer = setTimeout(() => {
      if (showing === s) close();
    }, s.playing ? 700 : 110);
  }
  function stay() {
    if (!showing?.leaveTimer) return;
    clearTimeout(showing.leaveTimer);
    showing.leaveTimer = null;
  }

  // now: skip the shrink-away (something else is taking the screen).
  function close(now = false) {
    if (!showing) return;
    const { el, leaveTimer } = showing;
    clearTimeout(leaveTimer);
    showing = null;
    lastClosed = Date.now();
    if (el.contains(document.activeElement)) document.activeElement.blur();
    el.querySelector("iframe")?.remove(); // stops the trailer's sound at once
    shrinkAway(el, now);
  }

  // ---- listening ------------------------------------------------------------
  document.addEventListener("pointermove", (ev) => {
    mouse = { x: ev.clientX, y: ev.clientY };
  }, { passive: true });
  document.addEventListener("pointerover", (ev) => {
    if (ev.pointerType && ev.pointerType !== "mouse") return; // fingers and pens tap instead
    mouse = { x: ev.clientX, y: ev.clientY };
    const cardEl = cardOf(ev.target);
    if (!cardEl) return;
    if (ev.buttons) return; // mid-drag (selecting text, dragging a row)
    if (allowed()) arm(cardEl);
  });
  document.addEventListener("pointerout", (ev) => {
    if (!pending) return;
    const to = ev.relatedTarget;
    // Still on the same poster card (say, moving from the poster to its buttons): keep waiting.
    if (to instanceof Element && cardOf(to) && idOf(cardOf(to)) === pending.id) return;
    disarm();
  });
  putAwayWhen({ disarm, close, shown: () => showing, waiting: () => pending });
  store.subscribe(() => {
    if (showing) requestAnimationFrame(refresh);
  });

  return { close: () => close(true), isOpen: () => Boolean(showing) };
}

// What puts the card away (or stops one about to open): a press anywhere else, a row sliding,
// the window changing, a new page, the keyboard, or a panel opening on top.
function putAwayWhen({ disarm, close, shown, waiting }) {
  // A click anywhere else closes the card; a press on a poster means "open it", not "preview it".
  document.addEventListener("pointerdown", (ev) => {
    disarm();
    const showing = shown();
    if (showing && !(ev.target instanceof Element && showing.el.contains(ev.target))) close(true);
  }, true);
  // A row sliding sideways moves the posters out from under the card.
  document.addEventListener("scroll", (ev) => {
    if (ev.target instanceof Element && ev.target.matches(".rail .row")) {
      disarm();
      close(true);
    }
  }, { capture: true, passive: true });
  window.addEventListener("resize", () => {
    disarm();
    close(true);
  }, { passive: true });
  window.addEventListener("hashchange", () => {
    disarm();
    close(true);
  });
  window.addEventListener("blur", () => disarm());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && shown()) close();
    else if (waiting()) disarm(); // typing or tabbing: the keyboard is driving now
  });
  // A movie, Settings or any other panel opening on top (by a click, a key or a link).
  const sheet = document.getElementById("sheet");
  if (sheet && typeof MutationObserver === "function") {
    new MutationObserver(() => {
      if (sheet.firstElementChild) {
        disarm();
        close(true);
      }
    }).observe(sheet, { childList: true });
  }
}
