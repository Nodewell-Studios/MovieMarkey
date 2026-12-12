// The group picker: opening it, every tap and key inside it, and closing it.
// It draws into its own box (#gp) on top of the page, so the Friends tab underneath is left
// exactly as it was. Nothing here is saved: who you picked is kept in `st` below and is gone
// when you close it. Drawing is ui/views/group-pick.js; the math is logic/group-pick.js.
//
// Keys while it's open:  → or N  not this one, next pick     ←  the pick before
//                        Esc     close
//
// If you do this: let taps inside the picker reach the page's own tap handler (ui/events.js)
// Then this happens: tapping a face or a chip could also act on the Friends tab hidden
// underneath. Only the things marked data-gp-pass are let through: posters and the buttons
// that open a movie on top.
import { memberOf, groupPicks, likedGenres, MAX_FRIENDS } from "../logic/group-pick.js";
import { defaultNightTime } from "../logic/nights.js";
import { groupPickView, groupPickSays } from "./views/group-pick.js";
import { panelOpen } from "./closing.js";
import { tabStops, nextStop } from "./panel-focus.js";
import { play } from "./sound.js";

const MARK = "mmGp"; // the spare Back-button place for the open picker (see ui/closing.js)

export function bindGroupPick({ store, ui, render, getCtx }) {
  const root = document.createElement("div");
  root.id = "gp";
  root.className = "gp";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "gp-title");
  root.tabIndex = -1;
  root.innerHTML = `<p class="sr" id="gp-live" aria-live="polite"></p><div class="gp-body"></div>`;
  document.body.append(root);
  const body = root.querySelector(".gp-body");
  const live = root.querySelector("#gp-live");

  let st = null;        // null while closed
  let ctx = null;       // the page's worked-out data, refreshed when saved data changes
  let cameFrom = null;
  let gpMe = null;      // your own photo, asked for once (the page itself never needs it)
  const marked = () => { try { return Boolean(window.history.state?.[MARK]); } catch { return false; } };
  const covered = () => panelOpen(ui); // a movie is open on top of the picker

  // ---- working it out, as little as possible ----
  // One friend's guesses take a moment (every movie in the catalog), so they're kept until
  // that friend's saved movies change.
  const kept = new Map();   // person id -> { entries, movies, member }
  let allowed = null;       // { ctx, movies }: the catalog without your excluded movies
  let memo = null;          // { key, ctx, data }
  const moviesFor = () => {
    if (allowed?.ctx !== ctx) allowed = { ctx, movies: ctx.allMovies.filter((m) => !ctx.isExcluded(m)) };
    return allowed.movies;
  };
  function data() {
    const key = [st.who.join(","), st.time, st.genre, st.source].join("|");
    if (memo && memo.key === key && memo.ctx === ctx) return memo.data;
    const movies = moviesFor();
    const meId = ctx.state.meId;
    // You: the very guesses For You already made, so your stars match the rest of the site.
    const me = memberOf({ id: meId, entries: ctx.state.me.entries, movies, starter: ctx.starter, ranked: [...ctx.tonight.picks, ...ctx.tonight.marked] });
    const likes = new Map([[meId, likedGenres(ctx.taste)]]);
    const members = [me];
    for (const id of st.who) {
      const f = ctx.friends.find((x) => x.id === id);
      if (!f) continue;
      let k = kept.get(id);
      if (!k || k.entries !== f.entries || k.movies !== movies) {
        k = { entries: f.entries, movies, member: memberOf({ id, entries: f.entries, movies }) };
        kept.set(id, k);
      }
      members.push(k.member);
      likes.set(id, likedGenres(f.taste));
    }
    const result = groupPicks({ members, movies, likes, time: st.time, genre: st.genre, source: st.source });
    const shared = groupPicks({ members, movies, likes, source: "shared", limit: 12 }).picks;
    memo = { key, ctx, data: { result, shared, common: result.common } };
    return memo.data;
  }

  // Which control has the cursor, so it can be found again after the HTML is replaced.
  const KEYS = ["data-gp", "data-gp-who", "data-gp-time", "data-gp-genre", "data-gp-source", "data-gp-at"];
  function focusKey() {
    const el = document.activeElement;
    if (!el || !body.contains(el)) return null;
    for (const k of KEYS) if (el.hasAttribute(k)) return `[${k}="${CSS.escape(el.getAttribute(k))}"]`;
    return el.id ? `#${CSS.escape(el.id)}` : null;
  }

  function paint({ say = false } = {}) {
    if (!st) return;
    // A friend who was picked may be gone (unfriended in another tab).
    st.who = st.who.filter((id) => ctx.friends.some((f) => f.id === id));
    if (!st.who.length) st.stage = "who";
    const key = focusKey();
    const had = root.contains(document.activeElement);
    const d = st.stage === "picks" ? data() : null;
    const view = { ...ctx, gpMe };
    body.innerHTML = groupPickView(view, st, d);
    st.fx = false; // the slide-in plays once, not on every redraw
    if (!covered()) {
      const again = key && body.querySelector(key);
      if (again && !again.disabled) again.focus({ preventScroll: true });
      else if (had || !root.contains(document.activeElement)) root.focus({ preventScroll: true });
    }
    if (say) live.textContent = groupPickSays(view, st, d);
    // The website only: a movie whose real poster hasn't been looked up yet. The page's own
    // draw does the looking up (app.js watchPosters), so ask for one.
    if (store.state.platform === "web" && body.querySelector(".poster:not(.img)[data-open]")) render();
  }

  function open(from) {
    if (st) return;
    cameFrom = from?.id ? `#${CSS.escape(from.id)}` : '[data-gp="open"]';
    ctx = getCtx();
    st = { stage: "who", who: [], time: "any", genre: "", source: "all", skip: 0, fx: false };
    const withId = from?.dataset?.gpWith;
    // From a friend's page, or with only one friend: there's nobody to choose, go straight to the picks.
    if (withId && ctx.friends.some((f) => f.id === withId)) Object.assign(st, { who: [withId], stage: "picks", fx: true });
    else if (ctx.friends.length === 1) Object.assign(st, { who: [ctx.friends[0].id], stage: "picks", fx: true });
    root.hidden = false;
    root.scrollTop = 0;
    document.body.classList.add("gp-lock");
    try { if (!marked()) window.history.pushState({ [MARK]: true }, ""); } catch { /* Back works the old way */ }
    play("whoosh");
    paint({ say: true });
    root.focus({ preventScroll: true });
    if (!gpMe) {
      gpMe = {};
      store.names([ctx.state.meId]).then((ps) => { gpMe = ps?.[ctx.state.meId] || {}; paint(); }).catch(() => {});
    }
  }

  //   viaBack  the Back button already stepped off the spare place
  function close({ viaBack = false } = {}) {
    if (!st) return;
    st = null;
    memo = null;
    root.hidden = true;
    body.innerHTML = "";
    live.textContent = "";
    document.body.classList.remove("gp-lock");
    document.querySelector(cameFrom)?.focus?.({ preventScroll: true });
    if (!viaBack && marked()) { try { window.history.back(); } catch { /* nothing to step off */ } }
  }

  const step = (by) => {
    if (st?.stage !== "picks") return;
    const n = data().result.picks.length;
    if (n < 2) return;
    st.skip = (((st.skip + by) % n) + n) % n;
    st.fx = true;
    play("click");
    paint({ say: true });
    root.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  const actions = {
    close: () => close(),
    go: () => { if (!st.who.length) return; Object.assign(st, { stage: "picks", skip: 0, fx: true }); root.scrollTop = 0; play("chime"); paint({ say: true }); },
    who: () => { st.stage = "who"; root.scrollTop = 0; play("click"); paint(); },
    next: () => step(1),
  };

  // ---- taps ----
  document.addEventListener("click", (ev) => {
    const opener = ev.target.closest?.('[data-gp="open"]');
    if (opener && !root.contains(opener)) { open(opener); return; }
    // "See it on Friends" inside a movie that's open on top: the picker gets out of the way too.
    if (st && ev.target.closest?.("[data-night-go]")) close();
  });
  root.addEventListener("click", (ev) => {
    if (!st) return;
    const plan = ev.target.closest("[data-gp-plan]");
    if (plan) {
      // The movie opens on top with the night planner out and this group already ticked
      // (ui/nights.js keeps a planner that's already there for the same movie).
      ui.night = { id: plan.dataset.gpPlan, when: defaultNightTime(), note: "", invite: [...st.who], saving: false, error: "" };
      return;
    }
    if (ev.target.closest("[data-gp-pass]")) return; // opens a movie on top: the page handles it
    ev.stopPropagation();
    const t = ev.target.closest("[data-gp],[data-gp-who],[data-gp-time],[data-gp-genre],[data-gp-source],[data-gp-at]");
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.gpWho) {
      const set = new Set(st.who);
      if (set.has(d.gpWho)) set.delete(d.gpWho);
      else if (set.size < MAX_FRIENDS) set.add(d.gpWho);
      st.who = [...set];
      play("click");
      return paint({ say: true });
    }
    const filter = d.gpTime !== undefined ? { time: d.gpTime } : d.gpGenre !== undefined ? { genre: d.gpGenre } : d.gpSource !== undefined ? { source: d.gpSource } : null;
    if (filter) { Object.assign(st, filter, { skip: 0, fx: true }); play("click"); return paint({ say: true }); }
    if (d.gpAt !== undefined) {
      st.skip = Number(d.gpAt) || 0;
      st.fx = true;
      play("click");
      paint({ say: true });
      root.scrollTo?.({ top: 0, behavior: "smooth" });
      return root.querySelector('[data-gp="next"]')?.focus({ preventScroll: true });
    }
    actions[d.gp]?.();
  });

  // ---- keys: heard before the page's own shortcuts, which stay quiet while this is open ----
  window.addEventListener("keydown", (ev) => {
    if (!st || covered()) return;
    if (ev.key === "Tab") {
      const to = nextStop(tabStops(root), document.activeElement, ev.shiftKey);
      if (to) { ev.preventDefault(); to.focus(); }
      ev.stopImmediatePropagation();
      return;
    }
    ev.stopImmediatePropagation();
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (key === "Escape") { ev.preventDefault(); close(); return; }
    if (st.stage !== "picks") return;
    if (key === "n" || key === "ArrowRight") { ev.preventDefault(); step(1); }
    if (key === "ArrowLeft") { ev.preventDefault(); step(-1); }
  }, true);

  // ---- the Back button, and anything that changes the tab underneath ----
  window.addEventListener("popstate", () => {
    if (st && !marked() && !covered()) close({ viaBack: true });
    // Landed on the picker's spare place with the picker closed: keep going back.
    else if (!st && marked()) { try { window.history.back(); } catch { /* stay */ } }
  });
  window.addEventListener("hashchange", () => { if (st) close({ viaBack: !marked() }); });

  // Saved data changed (a real poster arrived, a friend rated something): draw again.
  store.subscribe(() => {
    if (!st) return;
    ctx = getCtx();
    paint();
  });
}
