// Taps on buttons that carry a data-* word other than data-action: open a movie, mark it,
// rate it, Search's filters, a friend's page, the quick start. events.js tries them in order.
import { lightUp } from "./snappy.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { celebrated, center } from "./effects.js";
import { scrollRail } from "./rails.js";
import { QUICK_RATINGS, QUICK_START_GOAL } from "../data/movies.js";
import { showPick } from "./billboard.js";

const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// Each tap is (dataset, button, click) => nothing. A tap that returns false wasn't for it,
// so events.js tries the next one.
//
// If you do this: write a tap as `(d) => showPick(...)`
// Then this happens: whatever showPick returns becomes the answer, and a false makes the
// same click run a second tap too. Give every tap a { } body.
export function makeTaps(deps) {
  return {
    ...placeTaps(deps),
    ...markTaps(deps),
    ...filterTaps(deps),
    ...friendTaps(deps),
    ...starterTaps(deps),
  };
}

// Every data-* word a tap reads, plus data-action, for closest().
export const tapSelector = (taps) => [...Object.keys(taps), "action"].map((k) => `[data-${k}]`).join(",");

function placeTaps({ open }) {
  return {
    scroll: (d) => { scrollRail(d.row, Number(d.scroll) || 1); },
    bb: (d) => { showPick(Number(d.bb)); }, // a dot on Home's billboard
    open: (d, t, ev) => {
      ev.preventDefault();
      open(d.open, t);
    },
  };
}

function markTaps({ store, ui, render, toast, did, setStatus }) {
  const ratedCount = () => Object.values(store.state.me.entries).filter((e) => e.s === "watched" && e.r).length;
  return {
    status: (d, t) => {
      // Tapping a lit button un-does it: Marked unmarks at once; Watched asks first, because
      // it also wipes the rating and review (the box is in ui/movie-page/sheet.js).
      const now = store.state.me.entries[d.id]?.s;
      if (d.status && d.status === now) {
        if (d.status === "watched") {
          ui.removeAsk = d.id;
          render();
        } else setStatus(d.id, "");
        return;
      }
      setStatus(d.id, d.status, undefined, t);
    },
    // One tap on the quick start: Loved it / Liked it / Not for me, saved as 5, 4 or 2 stars.
    // Tapping the lit button again takes the movie back off your Watched list.
    quick: (d, t) => {
      const r = QUICK_RATINGS[d.quick];
      if (!r) return;
      const before = ratedCount();
      const cur = store.state.me.entries[d.id];
      const undo = cur?.s === "watched" && cur.r === r;
      if (!did(undo ? store.setStatus(d.id, null) : store.setRating(d.id, r))) return;
      if (!undo) lightUp(t);
      ui.quick = true;
      const now = ratedCount();
      if (before === 2 && now === 3) {
        play("chime");
        popcorn(center(t));
        toast("Your picks are ready! Keep going to sharpen them.");
      }
      else if (before < QUICK_START_GOAL && now === QUICK_START_GOAL) {
        play("chime");
        popcorn(center(t));
        toast("Markey's got your taste!");
        window.scrollTo(0, 0);
      }
      else play(undo ? "whoosh" : "star");
    },
    rate: (d, t) => {
      const r = Number(d.rate);
      const before = ratedCount();
      const next = store.state.me.entries[d.id]?.r === r ? null : r;
      if (!did(store.setRating(d.id, next))) return;
      if (next) lightUp(t);
      ui.pop = next ? { id: d.id, r: next } : null;
      // Big moments get popcorn: a 5-star rating, and your 3rd rating (onboarding done).
      if (next === 5) {
        play("chime");
        popcorn(center(t));
      }
      else if (before === 2 && ratedCount() === 3) {
        play("chime");
        popcorn(center(t));
        toast("Your picks are ready!");
      }
      else play("star");
    },
    lib: (d) => {
      ui.lib = d.lib === "want" ? "want" : "watched";
      if (ui.tab !== "library") location.hash = "#library";
      render();
    },
  };
}

// Search's filters.
function filterTaps({ ui, render }) {
  const set = (change) => {
    ui.filters = { ...ui.filters, ...change };
    render();
  };
  return {
    fgenre: (d, t) => {
      if (t.classList.contains("more")) window.scrollTo(0, 0); // "See all" under a browse row
      set({ genres: toggle(ui.filters.genres, d.fgenre) });
    },
    // "See all" on a person's row in Search: swap the typed name for that person as a filter.
    fperson: (d) => {
      ui.q = "";
      const { people } = ui.filters;
      if (!people.includes(d.fperson)) ui.filters = { ...ui.filters, people: [...people, d.fperson] };
      window.scrollTo(0, 0);
      render();
    },
    gmode: (d) => { set({ genreMode: d.gmode === "all" ? "all" : "any" }); },
    fdecade: (d) => { set({ decades: toggle(ui.filters.decades, d.fdecade) }); },
    fstatus: (d) => { set({ status: d.fstatus }); },
    fremove: (d) => {
      const key = { genre: "genres", person: "people", decade: "decades" }[d.fremove];
      set(key ? { [key]: ui.filters[key].filter((x) => x !== d.v) } : { status: "all" });
    },
  };
}

function friendTaps({ ui, render, getCtx }) {
  return {
    friend: (d) => {
      ui.friend = d.friend || null;
      ui.friendTab = "all";
      ui.unfriend = null;
      // The address follows, so Back returns to the list and the link can be reopened.
      // pushState/replaceState change it without a hashchange, so app.js's route() doesn't run twice.
      try {
        if (ui.friend) history.pushState(null, "", `#friends/${encodeURIComponent(ui.friend)}`);
        else if (location.hash.startsWith("#friends/")) history.replaceState(null, "", "#friends");
      } catch { /* the address can't change here (some previews): the page still works */ }
      render();
      window.scrollTo(0, 0);
      play("click");
      // A 90%+ taste match gets popcorn, once per friend.
      const pal = ui.friend && getCtx().friends.find((x) => x.id === ui.friend);
      if (pal && pal.match.score >= 90 && !celebrated(`match:${pal.id}`)) setTimeout(() => popcorn(), 250);
    },
    ftab: (d) => {
      ui.friendTab = d.ftab;
      render();
    },
  };
}

// The genre picker that starts For You. Only while it's open.
function starterTaps({ ui, render }) {
  return {
    sgenre: (d) => {
      if (!ui.starter) return false;
      // Tap cycles: nothing -> love -> skip -> nothing
      const g = d.sgenre;
      const { love, skip } = ui.starter;
      if (love.includes(g)) ui.starter = { ...ui.starter, love: love.filter((x) => x !== g), skip: [...skip, g] };
      else if (skip.includes(g)) ui.starter = { ...ui.starter, skip: skip.filter((x) => x !== g) };
      else ui.starter = { ...ui.starter, love: [...love, g] };
      render();
    },
    era: (d) => {
      if (!ui.starter) return false;
      ui.starter = { ...ui.starter, era: d.era };
      render();
    },
  };
}
