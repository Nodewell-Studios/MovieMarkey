// The movie page's own small behaviours, kept apart from events.js:
//   links        a genre, the director or a cast name opens Search showing their movies
//   remove       asks once more before a rating or review is thrown away
//   review box   grows as you type, counts characters, says "Not saved yet",
//                and Ctrl+Enter (⌘+Enter on a Mac) saves
//   the tab      shows the movie's name while it's open
//   keyboard     the cursor moves into the movie when it opens, Tab stays inside it,
//                and closing puts the cursor back on the poster you opened it from
//   trailer      plays in a player over the movie, instead of sending you to YouTube
//   poster       tap the movie's own poster to see it big
//   share        a link that opens MovieMarkey on this movie (and opening such a link)
//   keys         1 to 5 rates, W marks it Watched, T plays the trailer
//   title bar    scroll down and the movie's name stays at the top; tap it to go back up
import { EMPTY_FILTERS } from "../../logic/filter.js";
import { movieLinkFor, movieFromLink } from "../../logic/links.js";
import { isTyping } from "../shortcuts.js";
import { ICONS } from "../dom.js";
import { personHash } from "../../logic/person.js";
import { loadCatalog } from "../../data/movies.js";
import { LIMITS, REVIEW_NEAR } from "../../logic/limits.js";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/;
const OPEN_KEY = "moviemarkey:open-movie";
const escAttr = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SCROLLED_AT = 170; // px scrolled before the title bar shows
// Only what Tab can reach: a row's scroll arrows are tabindex="-1" (the arrow keys do their job).
// If you do this: count tabindex="-1" buttons as stops
// Then this happens: the last real stop isn't seen as the last, and Tab leaves the movie page
// for the page behind it (the Dec 16 audit found this after the "More from" row).
const FOCUSABLE = "a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

// The review box is as tall as its text (up to 320px), so a long review isn't read
// through a four-line slot.
function fitBox(box) {
  if (!box) return;
  box.style.height = "auto";
  if (box.scrollHeight > box.clientHeight) box.style.height = `${Math.min(box.scrollHeight + 2, 320)}px`;
}

// ---- the layer over the movie: the trailer player, or the big poster --------
// It lives outside the part of the page that gets redrawn.
//
// If you do this: draw the player inside the movie like everything else
// Then this happens: any redraw (you Mark it, a friend's rating arrives) rebuilds the
// player and the trailer starts again from 0:00.
function makeOver() {
  let over = null;
  const closeOver = () => {
    if (over) {
      over.remove();
      over = null;
    }
  };
  const showOver = (label, inner) => {
    closeOver();
    over = document.createElement("div");
    over.className = "sheet-over";
    over.setAttribute("role", "dialog");
    over.setAttribute("aria-modal", "true");
    over.setAttribute("aria-label", label);
    over.innerHTML = `<button class="btn-icon sheet-over-x" aria-label="Close" title="Close (Esc)">${ICONS.close}</button>${inner}`;
    over.addEventListener("click", (ev) => {
      if (ev.target === over || ev.target.closest(".sheet-over-x")) closeOver();
    });
    document.body.append(over);
    over.querySelector(".sheet-over-x").focus();
  };
  // Esc closes the player first, and only the next Esc closes the movie under it.
  window.addEventListener("keydown", (ev) => {
    if (!over) return;
    if (ev.key === "Escape") {
      ev.stopImmediatePropagation();
      ev.preventDefault();
      closeOver();
    }
    else if (ev.key === "Tab") {
      ev.stopImmediatePropagation();
      ev.preventDefault();
      over.querySelector(".sheet-over-x").focus();
    }
  }, true);
  window.addEventListener("popstate", closeOver); // the phone's Back button
  return { showOver, closeOver };
}

// ---- a link to one movie (?movie=<id>) ---------------------------------------
// The id is taken out of the address and kept for this browser tab only, so it survives
// the trip to Google sign-in and back. The movie opens once your movies have loaded.
function openFromLink({ ui, getCtx, open, toast, store }) {
  let pending = movieFromLink(location.href);
  try {
    if (pending) window.sessionStorage.setItem(OPEN_KEY, pending);
    else pending = movieFromLink(`https://x/?movie=${window.sessionStorage.getItem(OPEN_KEY) || ""}`);
  } catch { /* storage blocked: the link still works if you're already signed in */ }
  if (!pending) return;
  try {
    const u = new URL(location.href);
    if (u.searchParams.has("movie")) {
      u.searchParams.delete("movie");
      window.history.replaceState(window.history.state, "", u);
    }
  } catch { /* leave the address as it is */ }
  // The built-in movies come in their own file (data/movies-file.js), so wait for them too.
  // If you do this: look the id up as soon as your saved movies arrive
  // Then this happens: when they beat the movie file, every link says the movie isn't here.
  let waiting = false;
  const tryOpen = () => {
    if (!pending || waiting) return;
    if (ui.signIn || getCtx().state.mode === "loading") return;
    waiting = true;
    loadCatalog().then(() => {
      const id = pending;
      pending = null;
      try {
        window.sessionStorage.removeItem(OPEN_KEY);
      } catch { /* ignore */ }
      if (getCtx().byId.has(id)) open(id);
      else toast("That movie isn't on MovieMarkey");
    }, () => { waiting = false; }); // no movies yet: the next change tries again
  };
  store?.subscribe?.(tryOpen);
  setTimeout(tryOpen, 0);
}

// Share: phones get the share sheet (Messages, Snapchat, ...). Elsewhere: copy it.
async function shareMovie(d, { getCtx, toast }) {
  const link = movieLinkFor(d.id, location.href);
  const m = getCtx().byId.get(d.id);
  if (!link || !m) return;
  if (navigator.share) {
    try {
      await navigator.share({ title: m.title, text: `${m.title}${m.year ? ` (${m.year})` : ""} on MovieMarkey`, url: link });
      return;
    }
    catch (e) { if (e?.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(link);
    toast("Movie link copied");
  }
  catch { toast("Couldn't copy the link. Try again."); }
}

// What each [data-sheet] button does, by its name. `deps` is bindSheetEvents' own.
const SHEET_TAPS = {
  trailer(d, ev, { showOver }) {
    // Ctrl-click, middle-click and friends still open YouTube in a new tab, like any link.
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey || ev.button || !YOUTUBE_ID.test(d.v)) return;
    ev.preventDefault();
    // youtube-nocookie.com is YouTube's own player address that sets no cookies until you press play.
    showOver(`Trailer for ${d.name || "this movie"}`,
      `<div class="sheet-over-video"><iframe src="https://www.youtube-nocookie.com/embed/${d.v}?autoplay=1&rel=0&playsinline=1"
      title="Trailer for ${escAttr(d.name || "this movie")}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen
      referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
        <a class="sheet-over-link" href="https://www.youtube.com/watch?v=${d.v}" target="_blank" rel="noopener noreferrer">Not playing? Open it on YouTube ↗</a>`);
  },
  top() { document.getElementById("movie-sheet")?.scrollTo({ top: 0, behavior: "smooth" }); },
  more(d, ev, { ui, render }) { // Read more / Show less on a friend's long review
    const set = (ui.sheetOpen ||= new Set());
    if (set.has(d.v)) set.delete(d.v);
    else set.add(d.v);
    render();
  },
  share: (d, ev, deps) => shareMovie(d, deps),
  // Friends section: Recommend opens a small note box under that friend; View all shows everyone.
  rec(d, ev, { ui, render }) {
    ui.recTo = ui.recTo?.id === d.id && ui.recTo.to === d.v ? null : { id: d.id, to: d.v, sending: false };
    render();
    if (ui.recTo) setTimeout(() => document.getElementById("send-note")?.focus(), 30);
  },
  "rec-cancel"(d, ev, { ui, render }) {
    ui.recTo = null;
    render();
  },
  "friends-all"(d, ev, { ui, render }) {
    ui.friendsAll = ui.friendsAll === d.id ? null : d.id;
    render();
  },
  remove(d, ev, { ui, render }) {
    ui.removeAsk = d.id;
    render();
  },
  "remove-cancel"(d, ev, { ui, render }) {
    ui.removeAsk = null;
    render();
  },
  // A name: close the movie and open that person's own page (ui/views/person.js).
  person(d, ev, { closeNow }) {
    closeNow();
    window.location.hash = personHash(d.v);
  },
};
// Close the movie and show Search with just this one filter on.
const ONE_FILTER = { genre: "genres", decade: "decades", extra: "extras" };
function searchJustThis(one, d, { ui, render, closeNow }) {
  ui.q = "";
  ui.filters = { ...EMPTY_FILTERS, [one]: [d.v] };
  closeNow();
  window.scrollTo(0, 0);
  if (ui.tab === "search") render();
  else location.hash = "#search";
}

// ---- links into Search, and the two-tap remove ----------------------------
async function onSheetTap(ev, deps) {
  // The movie's own poster: tap it to see it big (only real poster pictures).
  const pic = ev.target.closest?.("#movie-sheet .sh-head > .poster")?.querySelector("img");
  if (pic?.src) {
    deps.showOver("Poster", `<img class="sheet-over-poster" src="${escAttr(pic.src.replace(/\/t\/p\/w\d+\//, "/t/p/w780/"))}" alt="${escAttr(pic.alt || "Poster")}">`);
    return;
  }
  const t = ev.target.closest?.("[data-sheet]");
  if (!t) return;
  const d = t.dataset;
  const tap = Object.hasOwn(SHEET_TAPS, d.sheet) ? SHEET_TAPS[d.sheet] : null;
  if (tap) {
    await tap(d, ev, deps);
    return;
  }
  const one = ONE_FILTER[d.sheet];
  if (one) searchJustThis(one, d, deps);
}

// ---- the review box --------------------------------------------------------
function onReviewInput(ev, slot) {
  const box = ev.target;
  if (!box.dataset?.draft || !slot.contains(box)) return;
  fitBox(box);
  const count = document.getElementById("rv-count");
  if (count) {
    count.textContent = `${box.value.length} / ${LIMITS.review.max}`;
    count.classList.toggle("near", box.value.length >= REVIEW_NEAR);
  }
  const state = document.getElementById("rv-state");
  if (state) state.textContent = box.value !== (box.dataset.saved || "") ? "Not saved yet" : state.dataset.when || "";
  // Nothing changed, nothing to save: the button rests until you type.
  const save = document.getElementById("rv-save");
  if (save) save.disabled = box.value === (box.dataset.saved || "");
}

// Keys for the open movie (never while typing): 1 to 5 rates it, W marks it Watched,
// T plays the trailer. Pressing the number you already gave does nothing, so a slip
// can't wipe a rating. W never un-watches, for the same reason.
function movieKey(ev, ui) {
  if (!ui.sheet || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat || isTyping(ev.target)) return false;
  const page = document.getElementById("movie-sheet");
  const k = String(ev.key || "").toLowerCase();
  const hit = /^[1-5]$/.test(k) ? page?.querySelector(`[data-rate="${k}"][aria-pressed="false"]`)
    : k === "w" ? page?.querySelector('[data-status="watched"][aria-pressed="false"]')
    : k === "t" ? page?.querySelector('[data-sheet="trailer"]') : null;
  if (!hit) return false;
  ev.preventDefault();
  hit.click();
  return true;
}

// Tab stays inside the open movie instead of wandering onto the page behind it.
function keepTabInside(ev) {
  const panel = document.getElementById("movie-sheet");
  if (!panel) return;
  const stops = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && !el.closest("[inert]") && (el.offsetParent !== null || el === document.activeElement));
  if (!stops.length) return;
  const first = stops[0];
  const last = stops[stops.length - 1];
  const at = document.activeElement;
  if (!panel.contains(at) || at === panel) {
    ev.preventDefault();
    (ev.shiftKey ? last : first).focus();
  }
  else if (ev.shiftKey && at === first) {
    ev.preventDefault();
    last.focus();
  }
  else if (!ev.shiftKey && at === last) {
    ev.preventDefault();
    first.focus();
  }
}

function onSheetKey(ev, ui) {
  if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && ev.target.dataset?.draft) {
    ev.preventDefault();
    document.getElementById("rv-save")?.click();
    return;
  }
  if (movieKey(ev, ui)) return;
  if (ev.key === "Tab" && ui.sheet) keepTabInside(ev);
}

// ---- after every draw of the movie ----------------------------------------
function makeAfterDraw({ ui, slot, getCtx, closeOver }) {
  let shown = null;  // the movie open at the last draw
  let cameFrom = null; // { id, n }: the nth poster of that movie on the page behind
  const moved = (id) => {
    ui.removeAsk = null;
    closeOver();
    const panel = document.getElementById("movie-sheet");
    if (id && !shown) {
      // Remember the poster that opened it, by its place on the page (a redraw replaces
      // the element itself), then move the keyboard's cursor into the movie.
      const from = document.activeElement?.closest?.("#view [data-open]");
      cameFrom = from ? { id: from.dataset.open, n: [...document.querySelectorAll(`#view [data-open="${CSS.escape(from.dataset.open)}"]`)].indexOf(from) } : null;
    }
    if (id && panel) panel.focus({ preventScroll: true });
    if (!id && shown && cameFrom && !slot.firstElementChild) {
      document.querySelectorAll(`#view [data-open="${CSS.escape(cameFrom.id)}"]`)[cameFrom.n]?.focus({ preventScroll: true });
      cameFrom = null;
    }
    shown = id;
  };
  return () => {
    const id = ui.sheet || null;
    if (id !== shown) moved(id);
    if (!id) return;
    const page = document.getElementById("movie-sheet");
    page?.classList.toggle("scrolled", page.scrollTop > SCROLLED_AT);
    fitBox(slot.querySelector("textarea[data-draft]"));
    // With a movie open, the browser tab is named after the movie (ui/app/chrome.js leaves it
    // alone); once it closes, chrome.js puts the page's name back after the next draw.
    const m = getCtx().byId.get(id);
    const name = m ? `${m.title}${m.year ? ` (${m.year})` : ""} · MovieMarkey` : "";
    if (name && document.title !== name) document.title = name;
  };
}

export function bindSheetEvents({ ui, render, getCtx, closeNow, toast = () => {}, open = () => {}, store = null }) {
  const slot = document.querySelector("#sheet");
  if (!slot) return;
  const { showOver, closeOver } = makeOver();
  openFromLink({ ui, getCtx, open, toast, store });
  const deps = { ui, render, getCtx, closeNow, toast, showOver };
  document.addEventListener("click", (ev) => onSheetTap(ev, deps));
  document.addEventListener("input", (ev) => onReviewInput(ev, slot));
  document.addEventListener("keydown", (ev) => onSheetKey(ev, ui));
  const afterDraw = makeAfterDraw({ ui, slot, getCtx, closeOver });
  // Scrolling inside the movie: past the header, the slim title bar slides in.
  document.addEventListener("scroll", (ev) => {
    const page = ev.target;
    if (page?.id === "movie-sheet") page.classList.toggle("scrolled", page.scrollTop > SCROLLED_AT);
  }, true);
  try {
    new MutationObserver(afterDraw).observe(slot, { childList: true });
  } catch { /* very old browser: skip the extras */ }
}
