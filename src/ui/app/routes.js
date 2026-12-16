// The pages and their addresses: #home, #search, #library, #friends, #taste and the pages
// opened from them (#stats, #series/<name>, #person/<name>, #friends/<id>, ...).
import { homeView } from "../views/home.js";
import { searchView } from "../views/search.js";
import { libraryView } from "../views/library.js";
import { friendsView } from "../views/friends.js";
import { meView } from "../views/profile.js";
import { seriesView } from "../views/series.js";
import { personView } from "../views/person.js";
import { marathonView } from "../views/marathon.js"; // the marathon planner (#marathon), opened from the Series pages
import { statsView } from "../views/stats.js";
import { shareCardView } from "../views/share-card.js";
import { listView } from "../views/list.js"; // one custom list (#list/<id>), NOD-393
import { diaryView } from "../views/diary.js"; // the diary (#diary, NOD-392), opened from Library
import { openPerson } from "../person-events.js";
import { toTop } from "./chrome.js";
import { getPrefs } from "../settings/prefs.js";

// Each page's drawing. series, person, stats, marathon, share, list and diary aren't in the
// tab bar: they open from links on other screens.
export const VIEWS = {
  home: homeView, search: searchView, library: libraryView, friends: friendsView, taste: meView, series: seriesView, person: personView, marathon: marathonView,
  stats: statsView,    // #stats: opened from the Taste tab, so Taste stays lit in the tab bar (NAV_TAB)
  share: shareCardView, // #share: the share card (NOD-435), also opened from Taste
  list: listView,      // a custom list: your lists live on Taste
  diary: diaryView,    // #diary: every watch by month, rewatches too. Lives under Library
};
// Pages that light up another tab in the tab bar: Stats, Share and lists live under Taste;
// Series, Marathon and the diary under Library.
export const NAV_TAB = { stats: "taste", series: "library", marathon: "library", share: "taste", list: "taste", diary: "library" };
// Pages that were removed (Dec 2026, NOD-474): an old link to one lands on the tab it lived
// under instead of a blank Home.
//
// If you do this: delete a page without adding it here
// Then this happens: someone's saved link to it quietly drops them on Home, with no clue why.
const RETIRED = { tiers: "taste", challenges: "friends", bracket: "library", swipe: "home", game: "home" };

// The tier list maker (removed Dec 2026) kept its lists in this browser. Forget them.
export function forgetRetired() {
  try {
    localStorage.removeItem("moviemarkey:tiers");
    localStorage.removeItem("moviemarkey:daily-game");
  } catch { /* storage is blocked: nothing was kept */ }
}

// route() reads the address and opens that page. app.js runs it at start and on every hashchange.
export function makeRoute({ ui, render }) {
  let routed = false;
  return function route() {
    // The very first time, a link with no #tab opens the tab picked in Settings → Browsing.
    // replaceState swaps the address without adding a Back step.
    if (!routed && !location.hash && getPrefs().startTab !== "home") {
      try {
        history.replaceState(null, "", `#${getPrefs().startTab}`);
      } catch { /* the address can't change: Home */ }
    }
    routed = true;
    // "#person/christopher-nolan": the part after the slash says whose page (ui/person-events.js).
    // "#series/the-matrix" is the series tab (ui/series/series-events.js reads the rest).
    let [h, who = ""] = location.hash.slice(1).split("/");
    if (Object.hasOwn(RETIRED, h)) {
      [h, who] = [RETIRED[h], ""];
      try {
        history.replaceState(null, "", `#${h}`);
      } catch { /* the address can't change: the tab still opens */ }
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
    if (ui.tab !== before || (ui.tab === "person" && ui.person.slug !== personBefore) || ui.tab === "list" || (ui.tab === "friends" && who)) {
      toTop();
      document.body.classList.remove("top-away");
    }
    // "/" asks for the cursor in the search box. If you end up on any other tab, the ask
    // is dropped, so the box can't grab the cursor on some later visit to Search.
    if (ui.tab !== "search") ui.focusSearch = false;
    render();
  };
}
