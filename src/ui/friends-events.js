// Taps and keys on the Friends tab that only change how it is shown (nothing is saved):
// Feed or Friends, the order of your friends, the kind of news in the Feed, the order of a friend's movies,
// "Show more" on a friend's page, and Esc to go back to all friends.
// Adding, accepting and removing friends live in ui/events.js.
import { isTyping } from "./shortcuts.js";
import { panelOpen } from "./closing.js";

const THEIR_PAGE = 60; // a friend's movies shown before "Show more"

export function bindFriendsEvents({ ui, render }) {
  // A friend's picture or name inside a button (whoTap in ui/dom.js) opens their profile.
  // Caught in the capture phase so the button around it (open the movie) never sees the tap.
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-who]");
    if (!t) return;
    ev.preventDefault();
    ev.stopPropagation();
    window.location.hash = `#friends/${encodeURIComponent(t.dataset.who)}`;
  }, true);

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-fr-view],[data-fr-sort],[data-fr-feed],[data-fr-msort],[data-fr-more],[data-friend],[data-ftab]");
    if (!t) return;
    const d = t.dataset;
    if (d.frView !== undefined) {
      ui.friendsView = d.frView === "list" ? "list" : "feed";
      if (ui.friendsView === "feed") ui.peopleQ = ""; // a search keeps you on Friends, so let it go
    } else if (d.frSort !== undefined) ui.friendSort = d.frSort;
    else if (d.frFeed !== undefined) {
      ui.feedKind = d.frFeed;
      ui.feedAll = false;
    }
    else if (d.frMsort !== undefined) {
      ui.theirSort = d.frMsort;
      ui.theirShown = THEIR_PAGE;
    }
    else if (d.frMore !== undefined) ui.theirShown = (ui.theirShown || THEIR_PAGE) + THEIR_PAGE;
    else {
      // another friend, or another list: start short again (ui/events.js redraws)
      ui.theirShown = THEIR_PAGE;
      ui.theirSort = "recent";
      return;
    }
    render();
  });

  // Esc on a friend's page goes back to all your friends. With a panel open (a movie,
  // Settings), Esc closes that instead (ui/events.js).
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || ui.tab !== "friends" || !ui.friend || panelOpen(ui) || isTyping(ev.target)) return;
    ui.friend = null;
    ui.unfriend = null;
    render();
  });
}
