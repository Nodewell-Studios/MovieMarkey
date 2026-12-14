// START HERE. The app: drawing the current tab and the panel over it, and wiring up every
// screen's taps at start-up.
//   Saved data      -> store/store.js
//   Screen state    -> ui/ui-state.js
//   Pages and links -> ui/routes.js
//   Derived data    -> ui/derive.js
//   Taps and forms  -> ui/events.js
//   Each tab        -> ui/views/
import { createStore } from "../store/store.js";
import { chooseAdapter } from "../store/connect.js";
import { auth } from "../store/auth.js";
import { buildCtx, thinkSteps, thinkNeeded } from "./derive.js";
import { takePaintFirst } from "./snappy.js";
import { loadCatalog, BUILT_IN_POSTERS } from "../data/movies.js";
import { homeParts } from "./views/home.js";
import { sameDrawing } from "./parts.js";
import { createPosterWatcher } from "./near-posters.js";
import { createTabParts, mainHeading, slideIn } from "./tab-parts.js"; // Home goes on the page a part at a time (NOD-516)
import { thinkFirst } from "./in-steps.js";
import { createSearchWarmer } from "./search-warm.js";
import { replaceKeeping } from "./keeping.js";
import { searchParts } from "./views/search.js";
import { libraryParts } from "./views/library.js";
import { friendsParts } from "./views/friends.js";
import { meParts } from "./views/profile.js";
import { sheetView, sheetLater } from "./sheet.js";
import { createSheetFiller } from "./sheet-later.js"; // a movie page's bottom rows go in a moment after it shows
import { privacyView } from "./privacy.js";
import { starterView } from "./starter.js";
import { profileEditView } from "./profile-edit.js";
import { badgeCaseView } from "./views/achievements.js";
import { checkAchievements } from "./achievement-sync.js";
import { settingsView } from "./settings.js";
import { applyMotion, applyTheme, motionOff } from "./prefs.js";
import { signInView, signInAction } from "./signin.js";
import { usePosters, oopsPage } from "./dom.js";
import { updateRails, markRow } from "./rails.js";
import { startOver, watchLaterRows, bindLaterRows, canWait } from "./later-rows.js";
import { syncBack, panelOpen } from "./closing.js";
import { pageTitle } from "./chrome.js";
import { seriesParts } from "./views/series.js";
import { registerOffline } from "../store/offline.js";
import { statsParts } from "./views/stats.js";
import { diaryParts } from "./views/diary.js"; // the diary (#diary, NOD-392), opened from Library
import { withInfo } from "./info.js";
import { glassSelects } from "./glass-select.js";
import { newUi } from "./ui-state.js";
import { VIEWS, NAV_TAB, makeRoute, forgetRetired } from "./routes.js";
import { toast } from "./toast.js";
import { bindScreens } from "./bind-screens.js";

forgetRetired();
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
if (window.mmMovies) getMovies();

// Everything about the screen that isn't saved data (ui/ui-state.js).
const ui = newUi();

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
const warmSearchSoon = createSearchWarmer({ ui, getCtx, ready: () => catalogReady && !ui.signIn });
let queued = false;
let postersAsked = false;
usePosters(store.state.posters);
let lastViewKey = null;
let asks = 0; // how many times a redraw has been asked for
function render() {
  asks += 1;
  if (queued) return;
  queued = true;
  // Data can land between the thinking and the frame it waited for: then the fresh thinking is
  // done in steps too, not inside the draw (at most 3 rounds, so it can't hold the draw back for ever).
  let rounds = 3;
  const run = () => {
    if (rounds-- > 0 && shouldThink()) { think(frame); return; }
    queued = false;
    draw();
  };
  // After a tap that lit its button (ui/snappy.js), the screen shows that first, then redraws.
  const frame = () => requestAnimationFrame(() => { if (takePaintFirst()) setTimeout(run, 0); else run(); });
  think(frame);
}

// Think first, then draw (ui/in-steps.js).
const thinkArgs = { store, ui, profiles };
const drawsTabs = () => !ui.signIn && catalogReady && !(store.state.mode === "loading" && !store.state.note); // draw() shows the sign-in or loading screen otherwise
// tabParts.stale(): a tab drawn in parts has its HTML written in a step of its own, ahead of the draw, on a tap or a typed letter too.
const shouldThink = () => { try { return canWait() && drawsTabs() && (postersWaiting() || thinkNeeded(thinkArgs) || tabParts.stale()); } catch (e) { console.error(e); return false; } }; // a slip here must never stop the redraws
const think = (then) => (shouldThink()
  ? thinkFirst({ steps: [takeBuiltInPosters, ...thinkSteps(thinkArgs), () => tabParts.ahead()], rev: () => store.state.rev, go: drawsTabs, then })
  : then());
// The built-in movies' posters came inside the movie file: the store takes them once, before the first draw.
const postersWaiting = () => !postersAsked && (store.state.mode === "shared" || store.state.mode === "offline");
function takeBuiltInPosters() {
  if (!postersWaiting()) return 0;
  postersAsked = true;
  store.loadPosters(BUILT_IN_POSTERS);
  return 1;
}

// Draws the tab itself (Home, Library, ...) into #view. See draw() for when it's skipped.
let lastMain = null;     // the tab's HTML last put on the page
let lastFirst = null;    // and the first element it made, so we know nothing else replaced it
let viewBehind = false;  // the tab missed a redraw while a panel covered it
let viewCatchUp = false; // this draw is the catch-up: draw the tab even with a panel open
let catchUpTimer = null;
let lastSheet = null, lastSheetFirst = null; // the same two for the panel (#sheet)
const CATCH_UP_AFTER = 1500; // ms with no taps before the hidden tab catches up
function catchUpSoon() {
  clearTimeout(catchUpTimer);
  catchUpTimer = setTimeout(() => (window.requestIdleCallback || setTimeout)(() => {
    if (!viewBehind) return;
    viewCatchUp = true;
    render();
  }), CATCH_UP_AFTER);
}
// Home's lower rows are built as you scroll near them (ui/later-rows.js). Each one put in
// is written into the saved drawing too, so the next redraw doesn't count it as a change.
bindLaterRows({
  onFill(wait, full, row) {
    if (lastMain?.includes(wait)) lastMain = lastMain.replace(wait, () => full);
    tabParts.patch(wait, full);
    markRow(row);
    watchPosters.more(row);
  },
});

// Home and Search are drawn a part at a time (ui/tab-parts.js); the other tabs have their whole HTML swapped at once.
// Which screen the tab shows: a different key means a fresh visit.
const viewKey = () => `${ui.tab}:${ui.friend || ""}:${ui.tab === "person" ? ui.person?.slug : ui.tab === "series" ? ui.series || "" : ui.tab === "list" ? ui.list : ""}`;
// A panel (a movie's page) covers the tab, so the tab isn't redrawn for now; Settings changes show beside it.
const tabCovered = (key) => Boolean(ui.sheet) && !ui.settings && key === lastViewKey && !viewCatchUp;
const tabName = () => pageTitle(ui).replace(/^\(\d+\) /, "").replace(/ · MovieMarkey$/, "") || "MovieMarkey";
const tabParts = createTabParts({
  parts: { home: homeParts, search: searchParts, library: libraryParts, series: seriesParts, stats: statsParts, diary: diaryParts, taste: meParts, friends: friendsParts }, ui, getCtx, viewKey,
  asks: () => asks,
  skip: (key) => tabCovered(key),
  fresh: (key) => { if (key !== lastViewKey) startOver(); }, // a fresh visit: Home's lower rows wait again
  dress: (html, key) => glassSelects(withInfo(html, `v-${key}-`), `${key}-`),
  // A later frame put more parts on the page: wire up what a draw wires up.
  wired: (view) => { updateRails(); watchLaterRows(view); watchPosters(); mainHeading(view, tabName()); },
  broke: () => { lastMain = null; render(); },
});

function drawView(ctx, key) {
  const partsOf = tabParts.of(ui.tab);
  let main = null;
  let list = partsOf ? tabParts.take(ctx, key) : null;
  if (!list && key !== lastViewKey) startOver(); // a fresh visit to a tab: Home's lower rows wait again
  try { if (partsOf) list ??= partsOf(ctx); if (!list) main = VIEWS[ui.tab](ctx); } catch (e) {
    console.error(e);
    list = null;
    main = oopsPage({ title: "This tab tripped over something", text: "Your movies are safe. Reloading usually fixes it.",
      actions: `<button class="btn pri" data-reload>Reload</button>${ui.tab === "home" ? "" : `<a class="btn" href="#home">Go to Home</a>`}` });
  }
  const view = $("#view");
  view.dataset.tab = ui.tab; // the page width and layout follow the tab (base.css)
  // A tab in parts: only the pieces that changed are swapped, a few per frame (ui/parts.js).
  if (list && !tabParts.draw(view, list)) { main = list.map((p) => p.html).join(""); list = null; }
  if (list) lastMain = lastFirst = null; // the plain way starts afresh when another tab is drawn
  else {
    tabParts.stop();
    if (!sameDrawing(main, lastMain) || view.firstElementChild !== lastFirst) replaceKeeping(view, glassSelects(withInfo(main)));
  }
  mainHeading(view, tabName());
  if (!list) {
    lastMain = main;
    lastFirst = view.firstElementChild;
  }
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
    slideIn(view);
  }
  lastViewKey = key;
  warmSearchSoon(ctx);
}

function drawSignIn() {
  document.body.classList.add("signed-out");
  lastMain = null; // the sign-in screen took over #view: the tab is drawn afresh after
  tabParts.stop();
  const act = $("#view .si-act"); // already showing: swap only the button, so the poster wall keeps drifting
  if (act) replaceKeeping(act, signInAction(ui)); // keeps your cursor in the email box
  else replaceKeeping($("#view"), signInView(ui));
  syncTips(null); // no tips on the sign-in screen
  drawn();
}

// The bar's words (Offline copy, Loading…), the problem note, and which tab is lit.
function drawChrome(state) {
  $("#mode").textContent = state.mode === "offline" ? "Offline copy" : state.mode === "loading" ? "Loading…" : "";
  $("#note").hidden = !state.note;
  $("#note-text").textContent = state.note;
  $("#note-reload").hidden = !/reload/i.test(state.note); // when the fix is "reload", the button is right there
  for (const a of document.querySelectorAll("nav [data-tab]")) a.setAttribute("aria-current", a.dataset.tab === (NAV_TAB[ui.tab] || ui.tab) ? "page" : "false");
}

// The open panel's HTML: Settings, the privacy page, the taste starter, your profile, the
// badge case or a movie page (at most one is open). "" when none is.
function panelHtml(ctx) {
  try {
    if (ui.settings) return settingsView(ctx);
    if (ui.privacy) return privacyView(ui);
    if (ui.starter) return starterView(ui.starter);
    if (ui.profileEdit) return profileEditView(ctx, ui.profileEdit);
    if (ui.badgeCase) return badgeCaseView(ctx, ui.badgeCase);
    return ui.sheet ? sheetView(ctx, ui.sheet) : "";
  } catch (e) { console.error(e); ui.sheet = null; ui.settings = false; return ""; }
}

function draw() {
  if (document.title !== pageTitle(ui)) document.title = pageTitle(ui); // the browser tab's name follows the tab you're on
  if (ui.signIn) { drawSignIn(); return; }
  if (!catalogReady) { if (!catalogAsked) getMovies(); else if (catalogFailed) moviesNote(); return; } // the loading picture stays until the movies arrive (getMovies above)
  // Your saved movies are still on their way: keep the loading picture instead of working
  // out a whole Home for an empty account, only to throw it away a moment later.
  if (store.state.mode === "loading" && !store.state.note) { $("#mode").textContent = "Loading…"; return; }
  const ctx = getCtx();
  takeBuiltInPosters(); // usually done already, in the think-first steps above
  const { state } = ctx;
  // Names for friends, and for anyone in a movie night with me (a host's other guests
  // might not be my friends).
  const inNights = state.nights.flatMap((n) => [n.host, ...n.invites.map((i) => i.person)]);
  // You too: your own name and picture head the Friends tab (NOD-461).
  lookUpNames([...new Set([state.meId, ...state.people.keys(), ...inNights])].filter(Boolean));

  drawChrome(state);
  // The bell (ui/bell.js) is the only "something's waiting" number: Home and Friends used to
  // have their own red numbers, which counted the same friend request twice.

  // The tab under an open movie page is hidden behind it, so while that page is up only the
  // page is redrawn. The tab catches up once you stop tapping, or when the
  // panel closes. And a tab whose HTML came out the same as last time isn't put back at all.
  //
  // If you do this: redraw the whole tab under the movie page on every tap
  // Then this happens: tapping Mark it rebuilds all of Home (a few thousand elements) before
  // the button can light up, which took over a second on a mid-range phone.
  const key = viewKey();
  const covered = tabCovered(key);
  if (covered) viewBehind = true;
  else drawView(ctx, key);
  viewCatchUp = false;
  if (covered) catchUpSoon();
  else clearTimeout(catchUpTimer);

  const sheet = panelHtml(ctx);
  const slot = $("#sheet");
  if (!ui.justOpened) slot.classList.remove("in"); // the open animation plays once, not on every redraw
  if (!sameDrawing(sheet, lastSheet) || slot.firstElementChild !== lastSheetFirst) replaceKeeping(slot, glassSelects(withInfo(sheet, "s"))); // the panel's grey lines fold into ⓘ too
  lastSheet = sheet;
  const samePanel = slot.firstElementChild === lastSheetFirst;
  lastSheetFirst = slot.firstElementChild;
  fillSheetLater(sheetLater()); // a movie page shows first, its bottom rows a moment later (ui/sheet-later.js)
  document.body.classList.toggle("no-scroll", Boolean(sheet)); // not "locked": that name is the 🔒 review line's style
  if (ui.justOpened && sheet) {
    const panel = slot.querySelector(".sheet, .side");
    if (panel && ui.sheetOrigin && ui.sheet) panel.style.transformOrigin = `${ui.sheetOrigin.x}% ${ui.sheetOrigin.y}%`;
    if (samePanel) { slot.classList.remove("in"); void slot.offsetWidth; } // only a panel that was already there needs measuring to slide again: a new one slides by itself
    slot.classList.add("in");
  }
  ui.justOpened = false;
  syncBack(() => panelOpen(ui)); // the phone's Back button closes an open panel (ui/closing.js)
  watchPosters();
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
const drawn = () => { document.dispatchEvent(new CustomEvent("mm-drawn")); tabParts.landed(); }; // "mm-landed": the whole tab is on the page (ui/tab-parts.js)

// ---- posters (v2): only the ones you can see (ui/near-posters.js) ----------
const watchPosters = createPosterWatcher({ ask: (batch) => store.askPosters(batch) });
const fillSheetLater = createSheetFiller({ ui, getCtx, slot: () => $("#sheet"), drawing: () => lastSheet, put: (html) => { lastSheet = html; }, redraw: () => render(),
  dress: (html) => withInfo(html, "sl"), wired: (rows) => { updateRails(); rows.forEach((row) => watchPosters.more(row)); } });

const route = makeRoute({ ui, render });

applyMotion();
applyTheme();
// Every screen's own taps and forms (ui/bind-screens.js).
const { syncTutorial, syncTips } = bindScreens({ store, ui, render, toast, getCtx, profiles });
window.addEventListener("hashchange", route);
// Search draws differently on a phone-sized screen (ui/dom.js isPhone), so redraw when the
// screen crosses that width: turning a tablet, or dragging a window narrower.
try { window.matchMedia("(max-width:759px)").addEventListener("change", () => render()); } catch { /* no matchMedia here */ }
store.subscribe(render);
route();
// Offline mode (store/offline.js): opened from the copy on this device? When the internet
// comes back, load the page again so it connects for real and sends the offline marks.
window.addEventListener("online", () => { if (store.state.mode === "offline") setTimeout(() => location.reload(), 800); else store.retrySave(); });
registerOffline();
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
