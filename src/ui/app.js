// START HERE. The app: what's on screen (ui), drawing the current tab, and the
// hash routes (#home, #search, #library, #friends, #taste).
//   Saved data      -> store/store.js
//   Derived data    -> ui/derive.js
//   Taps and forms  -> ui/events.js
//   Markey (AI)     -> ui/markey-actions.js
//   Each tab        -> ui/views/
import { createStore } from "../store/store.js";
import { chooseAdapter } from "../store/connect.js";
import { auth } from "../store/auth.js";
import { buildCtx } from "./derive.js";
import { takePaintFirst } from "./snappy.js";
import { bindEvents } from "./events.js";
import { createMarkeyActions } from "./markey-actions.js";
import { aiAvailable } from "../ai/claude.js";
import { EMPTY_FILTERS } from "../logic/filter.js";
import { prepareSearch } from "../logic/catalog.js";
import { loadCatalog, BUILT_IN_POSTERS } from "../data/movies.js";
import { homeView } from "./views/home.js";
import { searchView, warmSearch } from "./views/search.js";
import { libraryView } from "./views/library.js";
import { bindLibrary } from "./library-events.js";
import { friendsView } from "./views/friends.js";
import { meView } from "./views/profile.js";
import { sheetView, sheetLater, sheetFull } from "./sheet.js";
import { privacyView } from "./privacy.js";
import { starterView } from "./starter.js";
import { profileEditView } from "./profile-edit.js";
import { bindMyProfile } from "./my-profile.js";
import { badgeCaseView } from "./views/achievements.js";
import { checkAchievements } from "./achievement-sync.js";
import { settingsView } from "./settings.js";
import { applyMotion, applyTheme, motionOff, getPrefs } from "./prefs.js";
import { signInView, signInAction } from "./signin.js";
import { usePosters, posterAsk, oopsPage, esc } from "./dom.js";
import { bindRails, updateRails, markRow } from "./rails.js";
import { startOver, watchLaterRows, bindLaterRows, bindLaterKeys } from "./later-rows.js";
import { bindBillboard } from "./billboard.js";
import { bindHome } from "./home-events.js";
import { bindRecentSearches } from "./recent-searches.js";
import { bindSearchEvents } from "./search-events.js";
import { syncBack, panelOpen } from "./closing.js";
import { bindNights } from "./nights.js";
import { bindChrome, pageTitle, toTop, toastTime } from "./chrome.js";
import { bindFriendsEvents } from "./friends-events.js";
import { bindBell } from "./bell.js";
import { personView } from "./views/person.js";
import { bindPerson, openPerson } from "./person-events.js";
import { seriesView } from "./views/series.js";
import { bindSeries } from "./series-events.js";
import { marathonView } from "./views/marathon.js"; // the marathon planner (#marathon), opened from the Series pages
import { bindMarathon } from "./marathon-events.js";
import { bindLetterboxd } from "./letterboxd.js";
import { bindContact } from "./contact.js"; // "Contact us" form (NOD-468)
import { bindFeedback } from "./feedback.js"; // "How's MovieMarkey treating you?" (NOD-458)
import { bindHoverPreview } from "./hover-preview.js";
import { registerOffline } from "../store/offline.js";
import { statsView } from "./views/stats.js";
import { bindStats } from "./stats-events.js";
import { shareCardView } from "./views/share-card.js";
import { bindShareCard } from "./share-card-events.js";
import { listView } from "./views/list.js"; // one custom list (#list/<id>), NOD-393
import { bindLists } from "./lists.js";
import { bindReactions } from "./reactions.js"; // 🍿😂😱 on friends' updates
import { diaryView } from "./views/diary.js"; // the diary (#diary, NOD-392), opened from Library
import { bindDiary } from "./diary-events.js";
import { bindPublicProfile } from "./public-profile.js"; // Settings → Privacy → Public profile link (NOD-443)
import { bindSignIn } from "./signin-events.js"; // email + password and the 2FA code at sign-in (NOD-459)
import { bindTwoStep } from "./two-step.js"; // Settings → Account → 2FA
import { bindTutorial } from "./tutorial.js"; // Markey's tutorial: brand-new accounts start here (NOD-457)
import { withInfo, bindInfo } from "./info.js"; // ⓘ icons instead of grey subtitle lines
import { glassSelects, bindGlassSelect } from "./glass-select.js"; // glass dropdowns instead of the browser's own list
import { bindTips } from "./tips.js"; // starter tips: one per main tab, the first time you open it

// series, person, stats, marathon and share aren't in the tab bar: they open from links on other screens.
const VIEWS = { home: homeView, search: searchView, library: libraryView, friends: friendsView, taste: meView, series: seriesView, person: personView, marathon: marathonView };
VIEWS.stats = statsView; // #stats: opened from the Taste tab, so Taste stays lit in the tab bar (NAV_TAB)
// Pages that light up another tab in the tab bar: Stats lives under Taste, Series and Marathon under Library.
const NAV_TAB = { stats: "taste", series: "library", marathon: "library" };
VIEWS.share = shareCardView; // #share: the share card (NOD-435), also opened from Taste
NAV_TAB.share = "taste";
VIEWS.list = listView; // a custom list: your lists live on Taste
NAV_TAB.list = "taste";
VIEWS.diary = diaryView; // #diary: every watch by month, rewatches too. Lives under Library
NAV_TAB.diary = "library";
// Pages that were removed (Dec 2026, NOD-474): an old link to one lands on the tab it lived
// under instead of a blank Home.
//
// If you do this: delete a page without adding it here
// Then this happens: someone's saved link to it quietly drops them on Home, with no clue why.
const RETIRED = { tiers: "taste", challenges: "friends", bracket: "library", swipe: "home", game: "home" };

// The tier list maker (removed Dec 2026) kept its lists in this browser. Forget them.
try { localStorage.removeItem("moviemarkey:tiers"); localStorage.removeItem("moviemarkey:daily-game"); } catch { /* storage is blocked: nothing was kept */ }

const store = createStore(chooseAdapter);

// The built-in movies. On the website they download next to the page (data/movies-v2.js);
// nothing after sign-in is drawn until they're here, so no screen ever shows an empty catalog.
// If you do this: draw the tabs before the movies arrive
// Then this happens: Home flashes empty rows, and anything worked out from them is wrong.
let catalogReady = false;
let catalogFailed = false;
let catalogAsked = false;
function getMovies() {
  catalogAsked = true;
  if (catalogFailed) $("#note").hidden = true; // trying again: the old "couldn't load" note goes
  catalogFailed = false;
  // Only a failed download counts as failed: a drawing problem afterwards is not the movies' fault.
  loadCatalog().then(() => { catalogReady = true; }, () => {
    catalogFailed = true;
    // Try again when the internet comes back (the "online" handler below reloads offline copies).
    window.addEventListener("online", getMovies, { once: true });
  }).then(render);
}
// The tabs aren't drawn yet, so the note is put up here directly.
function moviesNote() {
  $("#note-text").textContent = "MovieMarkey couldn't load its movies. Check your internet, then reload.";
  $("#note-reload").hidden = false;
  $("#note").hidden = false;
}
// Asked for right away when someone is signed in (the page's head already started it);
// a new visitor on the sign-in screen only downloads them after signing in (draw below).
if (!__V2__ || window.mmMovies) getMovies();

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
  peopleFound: null,    // Friends: people found by name in the database, { q, people } (NOD-465)
  blockAsk: null,       // Friends: whose "Block them?" question is showing
  peopleAll: false,     // Friends: show everyone, not just the first few
  friendQr: null,       // Friends: your friend link as a QR code, { link, at } while it's open
  night: null,          // the movie night being planned: { id (movie), when, note, invite, saving, error } (ui/nights.js)
  nightCancel: null,    // Friends: the movie night whose "Cancel it?" question is showing
  nightDrafts: {},      // Friends: half-typed chat lines, by night
  inviteHidden: false,  // Friends: "Not now" on the "<name> invited you" card
  lib: "watched",
  sorts: { watched: "recent", want: "recent", ...getPrefs().sorts }, // Library: each list keeps its own order (logic/library.js)
  libQ: "",             // Library: the find box
  libFilter: "all",     // Library: the quick filter (All, Loved, Reviewed... / Great match, Under 2 hours...)
  libGenre: "",         // Library: the genre menu ("" = all genres)
  ciSkip: {},           // Library: "Not yet" on a "Did you watch it?" check-in, until the page closes
  tonight: null,        // Library's "Pick for tonight": { time, skip } while open (ui/tonight.js)
  libMore: null,        // Library's "Show more": { key, shown } (views/library.js)
  friend: null,
  friendTab: "all",
  feedAll: false,
  friendsView: "feed",  // Friends: "feed" (you and your friends, newest first) or "list" (your friends)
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
  badgeCase: null, // the badge case open over a Taste page: { who: "" for you, or a friend id }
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
  recTo: null, recSent: {}, friendsAll: null, // a movie's Friends section: the open Recommend box, who you recommended it to this visit, "View all"
  signIn: false,      // v2: not signed in, so show the sign-in screen
  signingIn: false,
  signInError: "",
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
let warmTimer = null;
function render() {
  if (queued) return;
  queued = true;
  // After a tap that lit its button (ui/snappy.js), the screen shows that first, then redraws.
  const run = () => { queued = false; draw(); };
  requestAnimationFrame(() => { if (takePaintFirst()) setTimeout(run, 0); else run(); });
}

// Redrawing replaces HTML, so keep the text box you're typing in, and scroll spots.
// Where the keyboard's cursor is, written down so it can be found again after a redraw
// (a redraw replaces every element). A button with no id is found by what it does: its
// data-... attributes, and which one of those it is on the page.
// If you do this: only remember buttons that have an id
// Then this happens: someone using the keyboard presses a chip or a sort button, the page
// redraws, and their cursor is thrown back to the very top of the page every time.
function focusMark(container, el) {
  if (!el || el === container || !container.contains(el) || el.id) return null;
  const attrs = [...el.attributes].filter((a) => a.name.startsWith("data-") || a.name === "href" || a.name === "name")
    .map((a) => `[${a.name}="${a.value.replace(/["\\]/g, "\\$&")}"]`).join("");
  if (!attrs) return null;
  const sel = el.tagName.toLowerCase() + attrs;
  try { return { sel, n: [...container.querySelectorAll(sel)].indexOf(el) }; } catch { return null; }
}

function replaceKeeping(container, html) {
  const active = document.activeElement;
  const focusId = container.contains(active) ? active.id : null;
  const mark = focusMark(container, active);
  const sel = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  const scrolls = [...container.querySelectorAll(".row[id], .scroll[id], .side[id], .sheet")].map((el) => [el.id, el.scrollLeft, el.scrollTop]);
  container.innerHTML = html;
  for (const [id, left, top] of scrolls) {
    const el = id ? document.getElementById(id) : container.querySelector(".sheet");
    if (el) { el.scrollLeft = left; el.scrollTop = top; }
  }
  const el = focusId && document.getElementById(focusId);
  if (el) {
    el.focus({ preventScroll: true });
    if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ }
  } else if (mark && mark.n >= 0) {
    try { container.querySelectorAll(mark.sel)[mark.n]?.focus({ preventScroll: true }); } catch { /* an odd attribute: skip */ }
  }
}

// Draws the tab itself (Home, Library, ...) into #view. See draw() for when it's skipped.
let lastMain = null;     // the tab's HTML last put on the page
let lastFirst = null;    // and the first element it made, so we know nothing else replaced it
let viewBehind = false;  // the tab missed a redraw while a panel covered it
let viewCatchUp = false; // this draw is the catch-up: draw the tab even with a panel open
let catchUpTimer = null;
let lastSheet = null;    // the same for the panel (#sheet)
let lastSheetFirst = null;
const CATCH_UP_AFTER = 1500; // ms with no taps before the hidden tab catches up
function catchUpSoon() {
  clearTimeout(catchUpTimer);
  catchUpTimer = setTimeout(() => (window.requestIdleCallback || setTimeout)(() => {
    if (!viewBehind) return;
    viewCatchUp = true;
    render();
  }), CATCH_UP_AFTER);
}
// The same drawing as what's on the page? A poster's picture arriving adds "ploaded" to the
// HTML (ui/dom.js), but the page already has that class on the element, so it doesn't count.
//
// If you do this: compare the HTML as it is
// Then this happens: every poster that finishes loading makes the next redraw rebuild all of
// Home (~5,000 elements), which froze an old iPhone for over half a second after opening a movie.
const unloaded = (html) => html.replaceAll(" ploaded", "");
function sameDrawing(html, last) {
  if (html === last) return true;
  if (last == null || html.length - last.length > 8 * 2000 || last.length - html.length > 8 * 2000) return false;
  return unloaded(html) === unloaded(last);
}

// Home's lower rows are built as you scroll near them (ui/later-rows.js). Each one put in
// is written into the saved drawing too, so the next redraw doesn't count it as a change.
bindLaterRows({
  onFill(wait, full, row) {
    if (lastMain?.includes(wait)) lastMain = lastMain.replace(wait, () => full);
    markRow(row);
  },
});

function drawView(ctx, key) {
  if (key !== lastViewKey) startOver(); // a fresh visit to a tab: Home's lower rows wait again
  let main;
  try { main = VIEWS[ui.tab](ctx); } catch (e) {
    console.error(e);
    main = oopsPage({ title: "This tab tripped over something", text: "Your movies are safe. Reloading usually fixes it.",
      actions: `<button class="btn pri" data-reload>Reload</button>${ui.tab === "home" ? "" : `<a class="btn" href="#home">Go to Home</a>`}` });
  }
  const view = $("#view");
  view.dataset.tab = ui.tab; // the page width and layout follow the tab (base.css)
  if (!sameDrawing(main, lastMain) || view.firstElementChild !== lastFirst) replaceKeeping(view, glassSelects(withInfo(main)));
  // Every page gets one main heading. Screen reader users jump by heading, and "heading
  // level 1" is how they find where the page starts. Tabs whose own headings start smaller
  // get an invisible one with the tab's name (.sr = for screen readers only).
  if (!view.querySelector("h1")) {
    const name = pageTitle(ui).replace(/^\(\d+\) /, "").replace(/ · MovieMarkey$/, "") || "MovieMarkey";
    view.insertAdjacentHTML("afterbegin", `<h1 class="sr">${esc(name)}</h1>`);
  }
  lastMain = main;
  lastFirst = view.firstElementChild;
  viewBehind = false;
  if (ui.focusSearch && ui.tab === "search") {
    ui.focusSearch = false;
    const q = $("#q");
    if (q) { q.focus(); q.select(); } // select: typing replaces the old search
  }
  updateRails();
  watchLaterRows(view);
  // Slide the page in when the tab (or the friend you're looking at) changes.
  if (key !== lastViewKey && lastViewKey !== null && !motionOff()) {
    view.classList.remove("enter");
    void view.offsetWidth;
    view.classList.add("enter");
  }
  lastViewKey = key;
  // Search: get its text ready while the page is idle, so the first letter typed is quick.
  // On any other tab: once things have been quiet for 2 seconds, get Search ready ahead of the tap.
  // If you do this: work it out only when Search is tapped
  // Then this happens: the tap waits for ~10,000 movies to be sorted into rows (a third of a
  // second on an old iPhone) before anything shows.
  if (ui.tab !== "search") {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      if (ui.tab === "search" || ui.signIn || !catalogReady) return;
      const c = getCtx();
      warmSearch(c);
      if (!searchReady) { searchReady = true; setTimeout(() => prepareSearch(c.movies), 0); }
    }, 2000);
  }
  if (ui.tab === "search" && !searchReady) {
    searchReady = true;
    (window.requestIdleCallback || setTimeout)(() => prepareSearch(ctx.movies));
  }
}

function draw() {
  if (document.title !== pageTitle(ui)) document.title = pageTitle(ui); // the browser tab's name follows the tab you're on
  if (ui.signIn) {
    document.body.classList.add("signed-out");
    lastMain = null; // the sign-in screen took over #view: the tab is drawn afresh after
    const act = $("#view .si-act"); // already showing: swap only the button, so the poster wall keeps drifting
    if (act) replaceKeeping(act, signInAction(ui)); // keeps your cursor in the email box
    else replaceKeeping($("#view"), signInView(ui));
    syncTips(null); // no tips on the sign-in screen
    drawn();
    return;
  }
  if (!catalogReady) { if (!catalogAsked) getMovies(); else if (catalogFailed) moviesNote(); return; } // the loading picture stays until the movies arrive (getMovies above)
  // Your saved movies are still on their way: keep the loading picture instead of working
  // out a whole Home for an empty account, only to throw it away a moment later.
  if (store.state.mode === "loading" && !store.state.note) { $("#mode").textContent = "Loading…"; return; }
  const ctx = getCtx();
  if ((ctx.state.mode === "shared" || ctx.state.mode === "offline") && !postersAsked) { postersAsked = true; store.loadPosters(BUILT_IN_POSTERS); }
  const { state } = ctx;
  // Names for friends, and for anyone in a movie night with me (a host's other guests
  // might not be my friends).
  const inNights = state.nights.flatMap((n) => [n.host, ...n.invites.map((i) => i.person)]);
  // You too: your own name and picture head the Friends tab (NOD-461).
  lookUpNames([...new Set([state.meId, ...state.people.keys(), ...inNights])].filter(Boolean));
  ui.ai.picks = state.me.picks?.items || [];

  $("#mode").textContent = state.mode === "local" ? "Saved on this device only" : state.mode === "offline" ? "Offline copy" : state.mode === "loading" ? "Loading…" : "";
  $("#note").hidden = !state.note;
  $("#note-text").textContent = state.note;
  $("#note-reload").hidden = !/reload/i.test(state.note); // when the fix is "reload", the button is right there
  for (const a of document.querySelectorAll("nav [data-tab]")) a.setAttribute("aria-current", a.dataset.tab === (NAV_TAB[ui.tab] || ui.tab) ? "page" : "false");
  // The bell (ui/bell.js) is the only "something's waiting" number: Home and Friends used to
  // have their own red numbers, which counted the same friend request twice.

  // The tab under an open movie page is hidden behind it, so while that page is up only the
  // page is redrawn. The tab catches up once you stop tapping, or when the
  // panel closes. And a tab whose HTML came out the same as last time isn't put back at all.
  //
  // If you do this: redraw the whole tab under the movie page on every tap
  // Then this happens: tapping Mark it rebuilds all of Home (a few thousand elements) before
  // the button can light up, which took over a second on a mid-range phone.
  const key = `${ui.tab}:${ui.friend || ""}:${ui.tab === "person" ? ui.person?.slug : ui.tab === "series" ? ui.series || "" : ui.tab === "list" ? ui.list : ""}`;
  const covered = Boolean(ui.sheet) && !ui.settings && key === lastViewKey && !viewCatchUp; // a movie's page; Settings changes show beside it
  if (covered) viewBehind = true;
  else drawView(ctx, key);
  viewCatchUp = false;
  if (covered) catchUpSoon();
  else clearTimeout(catchUpTimer);

  let sheet = "";
  try {
    sheet = ui.settings ? settingsView(ctx) : ui.privacy ? privacyView(ui, ctx.state.platform === "web") : ui.starter ? starterView(ui.starter) : ui.profileEdit ? profileEditView(ctx, ui.profileEdit) : ui.badgeCase ? badgeCaseView(ctx, ui.badgeCase) : ui.sheet ? sheetView(ctx, ui.sheet) : "";
  } catch (e) { console.error(e); ui.sheet = null; ui.settings = false; }
  const slot = $("#sheet");
  if (!ui.justOpened) slot.classList.remove("in"); // the open animation plays once, not on every redraw
  if (!sameDrawing(sheet, lastSheet) || slot.firstElementChild !== lastSheetFirst) replaceKeeping(slot, glassSelects(withInfo(sheet, "s"))); // the panel's grey lines fold into ⓘ too
  lastSheet = sheet;
  lastSheetFirst = slot.firstElementChild;
  // A movie page shows first, its bottom rows a moment later (ui/sheet.js).
  const laterId = sheetLater();
  if (laterId) setTimeout(() => requestAnimationFrame(() => { sheetFull(laterId); if (ui.sheet === laterId) render(); }), 30);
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
  syncTutorial(ctx); // opens Markey's tutorial for a brand-new account, or a replay from Settings
  syncTips(ctx); // after the tutorial: a tip waits until it's finished (ui/tips.js)
  // One-shot effects: shown in this draw only.
  ui.pop = null;
  ui.flip = null;
  drawn();
}

// Tells the bell (ui/bell.js) and the browser tab's name (ui/chrome.js) that a redraw happened.
//
// If you do this: leave this out
// Then this happens: they only hear about redraws that replaced #view, and a redraw that
// changed nothing there (draw() skips those) leaves the bell's number and the tab name stale.
const drawn = () => document.dispatchEvent(new CustomEvent("mm-drawn"));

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
let routed = false;
function route() {
  // The very first time, a link with no #tab opens the tab picked in Settings → Browsing.
  // replaceState swaps the address without adding a Back step.
  if (!routed && !location.hash && getPrefs().startTab !== "home") {
    try { history.replaceState(null, "", `#${getPrefs().startTab}`); } catch { /* the address can't change: Home */ }
  }
  routed = true;
  // "#person/christopher-nolan": the part after the slash says whose page (ui/person-events.js).
  // "#series/the-matrix" is the series tab (ui/series-events.js reads the rest).
  let [h, who = ""] = location.hash.slice(1).split("/");
  if (Object.hasOwn(RETIRED, h)) {
    [h, who] = [RETIRED[h], ""];
    try { history.replaceState(null, "", `#${h}`); } catch { /* the address can't change: the tab still opens */ }
  }
  const before = ui.tab;
  const personBefore = ui.person?.slug;
  ui.tab = Object.hasOwn(VIEWS, h) ? h : "home";
  ui.routed = (ui.routed || 0) + 1; // how many pages deep you are: the person page's Back uses it
  if (ui.tab === "person") openPerson(ui, who);
  // "#friends/<id>" opens that friend's profile, so any name or picture can link to it
  // (whoLink in ui/dom.js). Plain "#friends" is the list.
  if (ui.tab === "friends") {
    const id = decodeURIComponent(who);
    if ((ui.friend || "") !== id) Object.assign(ui, { friend: id || null, friendTab: "all", unfriend: null, theirShown: 0, theirSort: "recent" });
    if (id) ui.sheet = null; // tapped a name on a movie's page: the page closes, the profile shows
  }
  // A new tab starts at its top.
  //
  // If you do this: leave this out
  // Then this happens: scroll halfway down Home, tap Library, and Library opens halfway
  // down too, because the page never moved.
  if (ui.tab !== before || (ui.tab === "person" && ui.person.slug !== personBefore) || ui.tab === "list" || (ui.tab === "friends" && who)) { toTop(); document.body.classList.remove("top-away"); }
  // "/" asks for the cursor in the search box. If you end up on any other tab, the ask
  // is dropped, so the box can't grab the cursor on some later visit to Search.
  if (ui.tab !== "search") ui.focusSearch = false;
  render();
}

let toastTimer;
// The gold pill is for eyes. A screen reader hears the same words from #say, a box that is
// always on the page but invisible.
// If you do this: put role="status" back on #toast and drop #say
// Then this happens: #toast is hidden between messages, and screen readers often skip a
// message that arrives in a box at the same moment the box appears. "Saved" goes unheard.
let sayTimer;
// kind "win": a first moment (your first Watched, rating, Mark or friend). Same toast, with a
// gold edge and one quick pop, so it reads as a reward and not as a plain "saved" note.
function toast(text, kind = "") {
  const t = $("#toast");
  t.textContent = text;
  t.className = kind === "win" ? "toast-win" : "";
  t.hidden = false;
  const say = $("#say");
  if (say) {
    say.textContent = ""; // emptied first, so the same message twice in a row is read twice
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { say.textContent = text; }, 60);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, toastTime(text)); // longer messages stay up longer
}

applyMotion();
applyTheme();
const markey = createMarkeyActions({ store, ui, render });
bindLibrary({ ui, render }); // before bindEvents: its Esc must see an open movie before that closes
bindEvents({ store, ui, render, toast, markey, getCtx });
bindRails();
bindLaterKeys(document); // Tab never skips a Home row that is about to be built (ui/later-rows.js)
bindBillboard(ui);
bindHome({ store, ui, render, toast });
bindRecentSearches({ ui, render });
bindNights({ store, ui, render, toast, getCtx });
bindSearchEvents({ ui, render, getCtx });
bindChrome({ ui, toast });
bindFriendsEvents({ ui, render });
bindBell({ store, ui, render, getCtx, toast }); // the notification bell in the header (ui/bell.js)
store.setTitles((id) => getCtx().byId.get(id)?.title); // movie names for friends' phone pop-ups (ui/push.js)
bindPerson({ store, ui, render, toast, getCtx });
bindSeries({ store, ui, render, toast, getCtx }); // before the hashchange line below: it reads which series the address names
bindLists({ store, ui, render, toast }); // the same, for which list the address names (ui/lists.js)
bindMarathon({ ui, render, toast, getCtx }); // the same, for the marathon planner
bindLetterboxd({ store, ui, render, toast, getCtx }); // Import from Letterboxd: its own full screen (ui/letterboxd.js)
bindHoverPreview({ store, ui, getCtx }); // point at a poster on a computer: it grows into a preview card
bindStats({ ui, render });
bindShareCard({ ui, render, toast, getCtx });
bindReactions({ store, toast });
bindDiary({ store, ui, render, toast, getCtx });
bindPublicProfile({ store, ui, render, toast, getCtx });
bindSignIn({ ui, render });
bindTwoStep({ store, ui, render, toast });
const syncTutorial = bindTutorial({ store, ui, render });
const syncTips = bindTips({ ui });
bindInfo();
bindGlassSelect();
bindMyProfile({ store, ui, render, toast, profiles }); // your display name and picture (ui/my-profile.js)
bindContact({ store, ui, render });
bindFeedback({ store, ui, render }); // asks for feedback once someone has really used the site
window.addEventListener("hashchange", route);
// Search draws differently on a phone-sized screen (ui/dom.js isPhone), so redraw when the
// screen crosses that width: turning a tablet, or dragging a window narrower.
try { window.matchMedia("(max-width:759px)").addEventListener("change", () => render()); } catch { /* no matchMedia here */ }
store.subscribe(render);
route();
aiAvailable().then((ok) => { ui.aiReady = ok; render(); }).catch(() => {});
// Offline mode (store/offline.js): opened from the copy on this device? When the internet
// comes back, load the page again so it connects for real and sends the offline marks.
window.addEventListener("online", () => { if (store.state.mode === "offline") setTimeout(() => location.reload(), 800); else store.retrySave(); });
registerOffline(__V2__);
store.start().then(() => {
  // Signed in again to delete your account (ui/settings-events.js "delete-sign-in", NOD-487):
  // open Settings at "Delete your account?" so the next tap finishes it.
  try {
    if (!auth.takeDeleteAgain()) return;
    Object.assign(ui, { settings: true, setSection: "account", confirmDelete: true, deleteAgain: "back" });
    render();
    // Scroll down to the delete box.
    requestAnimationFrame(() => document.querySelector("#settings-panel .set-danger")?.scrollIntoView({ block: "center" }));
  } catch (e) { console.error(e); } // the app is already running: a hiccup here mustn't stop it
}, (e) => {
  if (e?.code === "not_signed_in") { ui.signIn = true; render(); return; }
  // Signed in, but 2FA's code or a new password (after a reset link) comes first (ui/signin-events.js).
  if (e?.code === "needs_code" || e?.code === "new_password") { ui.signIn = true; ui.authStep = e.code === "needs_code" ? "code" : "new-password"; render(); return; }
  console.error(e);
  store.state.note = "MovieMarkey couldn't start. Reload the page.";
  render();
});
