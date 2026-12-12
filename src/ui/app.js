// START HERE. The app: what's on screen (ui), drawing the current tab, and the
// hash routes (#home, #search, #library, #friends, #taste).
//   Saved data      -> store/store.js
//   Derived data    -> ui/derive.js
//   Taps and forms  -> ui/events.js
//   Markey (AI)     -> ui/markey-actions.js
//   Each tab        -> ui/views/
import { createStore } from "../store/store.js";
import { chooseAdapter } from "../store/connect.js";
import { buildCtx } from "./derive.js";
import { bindEvents } from "./events.js";
import { createMarkeyActions } from "./markey-actions.js";
import { aiAvailable } from "../ai/claude.js";
import { EMPTY_FILTERS } from "../logic/filter.js";
import { prepareSearch } from "../logic/catalog.js";
import { homeView } from "./views/home.js";
import { searchView } from "./views/search.js";
import { libraryView } from "./views/library.js";
import { bindLibrary } from "./library-events.js";
import { friendsView } from "./views/friends.js";
import { meView } from "./views/profile.js";
import { sheetView } from "./sheet.js";
import { privacyView } from "./privacy.js";
import { starterView } from "./starter.js";
import { profileEditView } from "./profile-edit.js";
import { checkAchievements } from "./achievement-sync.js";
import { settingsView } from "./settings.js";
import { applyMotion, motionOff } from "./prefs.js";
import { signInView } from "./signin.js";
import { usePosters, posterAsk, markey as markeyArt } from "./dom.js";
import { bindRails, updateRails } from "./rails.js";
import { bindBillboard } from "./billboard.js";
import { bindHome } from "./home-events.js";
import { bindRecentSearches } from "./recent-searches.js";
import { bindSearchEvents } from "./search-events.js";
import { syncBack, panelOpen } from "./closing.js";
import { bindNights } from "./nights.js";
import { waitingOnMe } from "../logic/nights.js";
import { bindChrome, pageTitle, toTop, toastTime } from "./chrome.js";
import { bindFriendsEvents } from "./friends-events.js";
import { bindGroupPick } from "./group-pick-events.js"; // the group picker: its own full-screen stage

const VIEWS = { home: homeView, search: searchView, library: libraryView, friends: friendsView, taste: meView };
const store = createStore(chooseAdapter);

// Everything about the screen that isn't saved data.
const ui = {
  tab: "home",
  q: "",
  filters: { ...EMPTY_FILTERS },
  filtersOpen: false,
  searchSort: "newest",
  searchMore: null,     // Search's "Show more": { key, shown } (views/search.js)
  browseAll: false,     // Search's "More genres"
  peopleQ: "",          // Friends: the find-people box
  peopleAll: false,     // Friends: show everyone, not just the first few
  friendQr: null,       // Friends: your friend link as a QR code, { link, at } while it's open
  night: null,          // the movie night being planned: { id (movie), when, note, invite, saving, error } (ui/nights.js)
  nightCancel: null,    // Friends: the movie night whose "Cancel it?" question is showing
  nightDrafts: {},      // Friends: half-typed chat lines, by night
  inviteHidden: false,  // Friends: "Not now" on the "<name> invited you" card
  lib: "watched",
  sorts: { watched: "recent", want: "recent" }, // Library: each list keeps its own order (logic/library.js)
  libQ: "",             // Library: the find box
  libFilter: "all",     // Library: the quick filter (All, Loved, Reviewed... / Great match, Under 2 hours...)
  libGenre: "",         // Library: the genre menu ("" = all genres)
  ciSkip: {},           // Library: "Not yet" on a "Did you watch it?" check-in, until the page closes
  tonight: null,        // Library's "Pick for tonight": { time, skip } while open (ui/tonight.js)
  libMore: null,        // Library's "Show more": { key, shown } (views/library.js)
  friend: null,
  friendTab: "all",
  feedAll: false,
  unfriend: null,       // a friend's page: the id you're being asked "Remove them?" about
  sheet: null,
  privacy: false,
  settings: false,      // the settings sidebar
  confirmDelete: false,
  excludeMiss: "",
  justOpened: false,    // play the open animation once
  sheetOrigin: null,    // where the tapped poster was, so the sheet grows from it
  pop: null,            // { id, r }: stars to pop after a rating
  flip: null,           // movie id whose Mark it button just flipped
  focusSearch: false,   // "/" was pressed: put the cursor in the search box on the next draw
  billboard: { at: 0, id: null }, // Home's billboard: which of the top picks is showing (ui/billboard.js)
  starter: null, // the taste starter being edited: { love, skip, era }
  quick: false,    // rating from the quick start right now: it stays up until 8 ratings or "Show my picks"
  recsPage: 0,     // Home: which batch "Top picks for you" shows (the Shuffle button, ui/home-events.js)
  bbPaused: false, // Home: the billboard's pause button is pressed (ui/billboard.js)
  quickShown: 12,  // quick-start posters on screen ("Show more movies" adds 12)
  profileEdit: null, // your taste page being customized (ui/profile-edit.js)
  achFilter: "all", // achievements shown: all / earned / locked
  achOpen: new Set(), // achievement groups opened on the Taste page
  exportText: "",
  drafts: {},
  aiReady: false, // can Markey's AI be used here? (set once at start)
  ai: { loading: false, error: "" },
  add: { loading: false, preview: null, manual: false, error: "", errors: [], dupe: null, genres: [], draft: null },
  detailsLoading: null,
  detailsError: "",
  summaryLoading: false,
  summaryError: "",
  send: { sending: false, sentFor: null },
  signIn: false,      // v2: not signed in, so show the sign-in screen
  signingIn: false,
  signInError: "",
  importText: "",     // v2: Import from v1
  importPreview: null,
  importError: "",
};

// ---- friends' names: looked up from sign-in each time, never saved --------
const profiles = new Map();
const asking = new Set();
function lookUpNames(ids) {
  const missing = ids.filter((id) => !profiles.has(id) && !asking.has(id));
  if (!missing.length) return;
  missing.forEach((id) => asking.add(id));
  store.names(missing)
    .then((ps) => { for (const id of missing) profiles.set(id, ps?.[id] || {}); render(); })
    .catch(() => {})
    .finally(() => missing.forEach((id) => asking.delete(id)));
}

// ---- drawing ------------------------------------------------------------
const $ = (s) => document.querySelector(s);
const getCtx = () => buildCtx({ store, ui, profiles });
let queued = false;
let postersAsked = false;
if (__V2__) usePosters(store.state.posters); // v1 keeps its drawn posters
let lastViewKey = null;
let searchReady = false;
function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; draw(); });
}

// Redrawing replaces HTML, so keep the text box you're typing in, and scroll spots.
function replaceKeeping(container, html) {
  const active = document.activeElement;
  const focusId = container.contains(active) ? active.id : null;
  const sel = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  const scrolls = [...container.querySelectorAll(".row[id], .scroll[id], .sheet")].map((el) => [el.id, el.scrollLeft, el.scrollTop]);
  container.innerHTML = html;
  for (const [id, left, top] of scrolls) {
    const el = id ? document.getElementById(id) : container.querySelector(".sheet");
    if (el) { el.scrollLeft = left; el.scrollTop = top; }
  }
  const el = focusId && document.getElementById(focusId);
  if (el) {
    el.focus({ preventScroll: true });
    if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ }
  }
}

function draw() {
  if (document.title !== pageTitle(ui)) document.title = pageTitle(ui); // the browser tab's name follows the tab you're on
  if (ui.signIn) {
    document.body.classList.add("signed-out");
    replaceKeeping($("#view"), signInView(ui));
    return;
  }
  const ctx = getCtx();
  if (ctx.state.mode === "shared" && !postersAsked) { postersAsked = true; store.loadPosters(); }
  const { state } = ctx;
  // Names for friends, and for anyone in a movie night with me (a host's other guests
  // might not be my friends).
  const inNights = state.nights.flatMap((n) => [n.host, ...n.invites.map((i) => i.person)]);
  lookUpNames([...new Set([...state.people.keys(), ...inNights])].filter((id) => id !== state.meId));
  ui.ai.picks = state.me.picks?.items || [];

  $("#mode").textContent = state.mode === "local" ? "Saved on this device only" : state.mode === "loading" ? "Loading…" : "";
  $("#note").hidden = !state.note;
  $("#note-text").textContent = state.note;
  $("#note-reload").hidden = !/reload/i.test(state.note); // when the fix is "reload", the button is right there
  for (const a of document.querySelectorAll("nav [data-tab]")) a.setAttribute("aria-current", a.dataset.tab === ui.tab ? "page" : "false");
  const badge = $("#inbox-badge");
  badge.hidden = !ctx.inbox.length;
  badge.textContent = String(ctx.inbox.length);
  badge.setAttribute("aria-label", `${ctx.inbox.length} new in your inbox`); // read out as more than a bare number
  const fbadge = $("#friends-badge");
  // Friend requests plus movie night invites you haven't answered.
  const nightsWaiting = waitingOnMe(state.nights, state.meId);
  const waiting = ctx.rel.incoming.length + nightsWaiting;
  fbadge.hidden = !waiting;
  fbadge.textContent = String(waiting);
  fbadge.setAttribute("aria-label", [
    ctx.rel.incoming.length ? `${ctx.rel.incoming.length} friend request${ctx.rel.incoming.length === 1 ? "" : "s"}` : "",
    nightsWaiting ? `${nightsWaiting} movie night invite${nightsWaiting === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(", "));

  let main;
  try { main = VIEWS[ui.tab](ctx); } catch (e) {
    console.error(e);
    main = `<section class="sec oops">${markeyArt("sleepy", 88)}<h2>This tab tripped over something</h2>
      <p class="sub">Your movies are safe. Reloading usually fixes it.</p>
      <div class="btns"><button class="btn pri" data-reload>Reload</button>${ui.tab === "home" ? "" : `<a class="btn" href="#home">Go to Home</a>`}</div></section>`;
  }
  const view = $("#view");
  view.dataset.tab = ui.tab; // the page width and layout follow the tab (base.css)
  replaceKeeping(view, main);
  if (ui.focusSearch && ui.tab === "search") {
    ui.focusSearch = false;
    const q = $("#q");
    if (q) { q.focus(); q.select(); } // select: typing replaces the old search
  }
  updateRails();
  // Slide the page in when the tab (or the friend you're looking at) changes.
  const key = `${ui.tab}:${ui.friend || ""}`;
  if (key !== lastViewKey && lastViewKey !== null && !motionOff()) {
    view.classList.remove("enter");
    void view.offsetWidth;
    view.classList.add("enter");
  }
  lastViewKey = key;
  // Search: get its text ready while the page is idle, so the first letter typed is quick.
  if (ui.tab === "search" && !searchReady) {
    searchReady = true;
    (window.requestIdleCallback || setTimeout)(() => prepareSearch(ctx.movies));
  }

  let sheet = "";
  try {
    sheet = ui.settings ? settingsView(ctx) : ui.privacy ? privacyView(ui, ctx.state.platform === "web") : ui.starter ? starterView(ui.starter) : ui.profileEdit ? profileEditView(ctx, ui.profileEdit) : ui.sheet ? sheetView(ctx, ui.sheet) : "";
  } catch (e) { console.error(e); ui.sheet = null; ui.settings = false; }
  const slot = $("#sheet");
  if (!ui.justOpened) slot.classList.remove("in"); // the open animation plays once, not on every redraw
  replaceKeeping(slot, sheet);
  document.body.classList.toggle("no-scroll", Boolean(sheet)); // not "locked": that name is the 🔒 review line's style
  if (ui.justOpened && sheet) {
    const panel = slot.querySelector(".sheet, .side");
    if (panel && ui.sheetOrigin && ui.sheet) panel.style.transformOrigin = `${ui.sheetOrigin.x}% ${ui.sheetOrigin.y}%`;
    slot.classList.remove("in");
    void slot.offsetWidth;
    slot.classList.add("in");
  }
  ui.justOpened = false;
  syncBack(() => panelOpen(ui)); // the phone's Back button closes an open panel (ui/closing.js)
  if (store.state.platform === "web") watchPosters();
  checkAchievements({ store, ctx, toast });
  // One-shot effects: shown in this draw only.
  ui.pop = null;
  ui.flip = null;
}

// ---- posters (v2): only the ones you can see ------------------------------
// A poster is looked up only once it's on screen (or about to scroll on), so opening the
// page asks for a screenful, not every movie. Once looked up it's saved for everyone.
//
// If you do this: ask for every poster drawn, instead of the visible ones
// Then this happens: Search and Library draw hundreds of cards, and the first visit asks
// TMDB for all of them at once, which is slow for that person.
let posterSeen = null;
let posterBatch = [];
let posterTimer = null;
function watchPosters() {
  if (!("IntersectionObserver" in window)) return;
  posterSeen?.disconnect();
  posterSeen = new IntersectionObserver((hits) => {
    for (const h of hits) {
      if (!h.isIntersecting) continue;
      posterSeen.unobserve(h.target);
      const ask = posterAsk(h.target.dataset.open);
      if (ask) posterBatch.push(ask);
    }
    clearTimeout(posterTimer);
    posterTimer = setTimeout(() => { const b = posterBatch; posterBatch = []; if (b.length) store.askPosters(b); }, 150);
  }, { rootMargin: "200px" }); // horizontal rows scroll too, and margin covers both ways
  for (const el of document.querySelectorAll(".poster:not(.img)[data-open]")) {
    if (posterAsk(el.dataset.open)) posterSeen.observe(el);
  }
}

// ---- routing ------------------------------------------------------------
function route() {
  const h = location.hash.slice(1);
  const before = ui.tab;
  ui.tab = Object.hasOwn(VIEWS, h) ? h : "home";
  // A new tab starts at its top.
  //
  // If you do this: leave this out
  // Then this happens: scroll halfway down Home, tap Library, and Library opens halfway
  // down too, because the page never moved.
  if (ui.tab !== before) { toTop(); document.body.classList.remove("top-away"); }
  // "/" asks for the cursor in the search box. If you end up on any other tab, the ask
  // is dropped, so the box can't grab the cursor on some later visit to Search.
  if (ui.tab !== "search") ui.focusSearch = false;
  render();
}

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, toastTime(text)); // longer messages stay up longer
}

applyMotion();
const markey = createMarkeyActions({ store, ui, render });
bindLibrary({ ui, render }); // before bindEvents: its Esc must see an open movie before that closes
bindEvents({ store, ui, render, toast, markey, getCtx });
bindRails();
bindBillboard(ui);
bindHome({ store, ui, render, toast });
bindRecentSearches({ ui, render });
bindNights({ store, ui, render, toast, getCtx });
bindSearchEvents({ ui, render, getCtx });
bindChrome({ ui, toast });
bindFriendsEvents({ ui, render });
bindGroupPick({ store, ui, render, getCtx });
window.addEventListener("hashchange", route);
// Search draws differently on a phone-sized screen (ui/dom.js isPhone), so redraw when the
// screen crosses that width: turning a tablet, or dragging a window narrower.
try { window.matchMedia("(max-width:759px)").addEventListener("change", () => render()); } catch { /* no matchMedia here */ }
store.subscribe(render);
route();
aiAvailable().then((ok) => { ui.aiReady = ok; render(); }).catch(() => {});
store.start().catch((e) => {
  if (e?.code === "not_signed_in") { ui.signIn = true; render(); return; }
  console.error(e);
  store.state.note = "MovieMarkey couldn't start. Reload the page.";
  render();
});
