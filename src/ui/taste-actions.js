// The data-action taps for a new person's first steps and for your taste page: the welcome,
// the quick start, the taste starter, hiding a movie, the taste page's editor and badges.
// ui/actions.js puts them in with every other action (makeActions).
import { wordProblem } from "../logic/words.js";
import { LIMITS } from "../logic/limits.js";

// Not interested in one more: past LIMITS.notInterested the oldest goes, so the record stays
// the size logic/validate.js reads back (it keeps the newest), and `full` says so.
function notInterested(before, id, now = Date.now()) {
  const hidden = { ...before, [id]: now };
  const ids = Object.keys(hidden);
  const full = ids.length > LIMITS.notInterested.max;
  if (full) delete hidden[ids.reduce((a, b) => (hidden[b] < hidden[a] ? b : a))];
  return { hidden, full };
}

// The first visit and the quick start, the taste starter, hiding a movie.
export function startActions({ store, ui, render, did, close }) {
  return {
    "welcome-done": () => did(store.patchMe({ welcomed: true })),
    // ---- the quick start (one-tap ratings for new people) ----
    "blank-ask": () => {
      ui.blankAsk = true;
      render();
    },
    "blank-no": () => {
      ui.blankAsk = false;
      render();
    },
    "blank-yes": () => {
      ui.blankAsk = false;
      ui.quick = false;
      if (did(store.patchMe({ blankCanvas: true, welcomed: true }), "Blank canvas. Your Library starts empty.")) window.scrollTo(0, 0);
      render();
    },
    "quick-more": () => {
      ui.quickShown += 12;
      render();
    },
    "quick-done": () => {
      ui.quick = false;
      window.scrollTo(0, 0);
      render();
    },
    "friend-tip-done": () => did(store.patchMe({ friendTipDone: true })),
    "starter-open": () => {
      const cur = store.state.me.starter || {};
      Object.assign(ui, { starter: { love: [...(cur.love || [])], skip: [...(cur.skip || [])], era: cur.era || "any" }, sheet: null, settings: false });
      render();
    },
    "starter-save": () => {
      if (did(store.patchMe({ starter: ui.starter, welcomed: true }), "Markey's got a head start!")) {
        ui.starter = null;
        render();
      }
    },
    hide: (d) => {
      const { hidden, full } = notInterested(store.state.me.hidden, d.id);
      if (did(store.patchMe({ hidden }), full ? LIMITS.notInterested.says : "Got it. Fewer like that.")) {
        if (ui.sheet === d.id && !d.stay) close(); // the movie's own thumbs-down keeps it open (lit)
        else if (d.stay) render();
      }
    },
    unhide: (d) => {
      const hidden = { ...store.state.me.hidden };
      delete hidden[d.id];
      did(store.patchMe({ hidden }), "It can show up again");
    },
  };
}

// Your taste page: its editor (tagline, bio, favourite four, sections) and badges.
export function profileActions({ store, ui, render, toast, did, cancelClose }) {
  return {
    "profile-edit": () => {
      const p = store.state.me.profile;
      cancelClose();
      Object.assign(ui, {
        profileEdit: { tagline: p.tagline, bio: p.bio, favs: [...p.favs], hide: [...p.hide], accent: p.accent, favQuery: "" },
        sheet: null, starter: null, settings: false, privacy: false, badgeCase: null, justOpened: true,
      });
      render();
    },
    "pe-accent": (d) => {
      if (ui.profileEdit) {
        ui.profileEdit.accent = d.id;
        render();
      }
    },
    "pe-fav-add": (d) => {
      const p = ui.profileEdit;
      if (p && p.favs.length < 4 && !p.favs.includes(d.id)) {
        p.favs = [...p.favs, d.id];
        p.favQuery = "";
        render();
      }
    },
    // Favourite four: move one a place earlier (the order is the order on your page).
    "pe-fav-up": (d) => {
      const p = ui.profileEdit;
      const i = p ? p.favs.indexOf(d.id) : -1;
      if (i > 0) {
        const favs = [...p.favs];
        [favs[i - 1], favs[i]] = [favs[i], favs[i - 1]];
        p.favs = favs;
        render();
      }
    },
    "pe-fav-remove": (d) => {
      if (ui.profileEdit) {
        ui.profileEdit.favs = ui.profileEdit.favs.filter((x) => x !== d.id);
        render();
      }
    },
    "pe-section": (d) => {
      const p = ui.profileEdit;
      if (!p) return;
      p.hide = p.hide.includes(d.id) ? p.hide.filter((x) => x !== d.id) : [...p.hide, d.id];
      render();
    },
    "pe-save": () => {
      const p = ui.profileEdit;
      if (!p) return;
      const bad = wordProblem(p.tagline, true) || wordProblem(p.bio); // the tagline is a title, so it's stricter
      if (bad) {
        toast(bad);
        return;
      }
      const profile = { ...store.state.me.profile, tagline: p.tagline, bio: p.bio, favs: p.favs, hide: p.hide, accent: p.accent };
      if (did(store.patchMe({ profile }), "Your taste page is updated")) {
        ui.profileEdit = null;
        render();
      }
    },
    // Badges: open the badge case (yours, or a friend's when the button carries their id).
    "badge-case": (d) => {
      cancelClose();
      const earnedAny = Object.keys(store.state.me.badges || {}).length > 0;
      Object.assign(ui, {
        badgeCase: { who: d.id || "" }, achFilter: !d.id && earnedAny ? "earned" : "all",
        sheet: null, starter: null, settings: false, privacy: false, profileEdit: null, justOpened: true,
      });
      render();
    },
    // Equip or take off one of your earned badges (up to LIMITS.badges, saved as profile.showcase).
    "badge-equip": (d) => {
      const profile = store.state.me.profile;
      const on = profile.showcase.includes(d.id);
      if (!on && !(d.id in (store.state.me.badges || {}))) return;
      if (!on && profile.showcase.length >= LIMITS.badges.max) {
        toast(LIMITS.badges.says);
        return;
      }
      const showcase = on ? profile.showcase.filter((x) => x !== d.id) : [...profile.showcase, d.id];
      did(store.patchMe({ profile: { ...profile, showcase } }), on ? "Badge taken off" : "Badge equipped");
    },
    "ach-filter": (d) => {
      ui.achFilter = d.id;
      render();
    },
    "ach-group": (d) => {
      const openNow = new Set(ui.achOpen);
      if (openNow.has(d.id)) openNow.delete(d.id);
      else openNow.add(d.id);
      ui.achOpen = openNow;
      render();
    },
  };
}
