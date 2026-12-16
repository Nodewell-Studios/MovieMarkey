// Everything about the screen that isn't saved data: which tab, what's typed, which panel is
// open. app.js makes one at start-up; every screen reads it and taps change it.
import { EMPTY_FILTERS } from "../../logic/filter.js";
import { getPrefs } from "../settings/prefs.js";

export function newUi() {
  return {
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
    profileEdit: null, // your taste page being customized (ui/settings/profile-edit.js)
    badgeCase: null, // the badge case open over a Taste page: { who: "" for you, or a friend id }
    achFilter: "all", // achievements shown: all / earned / locked
    achOpen: new Set(), // achievement groups opened on the Taste page
    exportText: "",
    drafts: {},
    add: { loading: false, manual: false, error: "", errors: [], dupe: null, genres: [], draft: null },
    recTo: null, recSent: {}, friendsAll: null, // a movie's Friends section: the open Recommend box, who you recommended it to this visit, "View all"
    signIn: false,      // Not signed in, so show the sign-in screen
    signingIn: false,
    signInError: "",
  };
}
