// Swipe mode's hands (NOD-429): opening and closing it, drags, keys, buttons, saving and
// Undo. ui/views/swipe.js draws the screen; logic/swipe.js picks the movies.
//
// Swipe mode lives at the address #swipe. Home is drawn underneath and swipe mode covers
// it, so the phone's Back button (or the browser's) closes it like any other page.
//
// It draws itself into its own box (#swipe) and is NOT part of app.js's redraw.
//
// If you do this: make swipe mode a normal tab that app.js redraws on every change
// Then this happens: every saved swipe redraws the page mid-drag, the card you're holding
// is replaced under your finger, and the fly-away animation never finishes.
import { swipeView } from "./views/swipe.js";
import { ACTIONS, buildDeck, swipeDirection, stampStrength, tally, tallyText, decidedElsewhere } from "../logic/swipe.js";
import { posterAsk, posterUrl, RATING_WORDS } from "./dom.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { motionOff } from "./prefs.js";
import { center } from "./effects.js";
import { isTyping } from "./shortcuts.js";
import { panelOpen } from "./closing.js";
import { tabStops, nextStop } from "./panel-focus.js";

const HASH = "#swipe";
const FLY_MS = 240;
const SAID = { want: "Marked", hide: "Not interested in", skip: "Skipped", watched: "Watched" };

export function bindSwipe({ store, ui, render, toast, getCtx }) {
  const root = document.createElement("div");
  root.id = "swipe";
  root.className = "swipe";
  root.hidden = true;
  root.tabIndex = -1;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Swipe mode");
  document.body.append(root);

  const skipped = new Set();   // skipped this visit: nothing saved, gone when the page closes
  const askedDetails = new Set();
  let cameFromApp = false;     // opened by a link inside the app (so Back is the way out)
  let busy = false;            // a card is flying away
  let writing = false;         // one of our own saves is happening right now
  let drag = null;             // the drag in progress
  let swallowClick = false;    // the click that follows a drag isn't a tap
  let lastSig = "";
  let scrollWas = 0;           // how far down the page was when swipe mode opened

  const s = () => ui.swipe;
  const current = () => s()?.deck?.[s().at] || null;
  const topEl = () => root.querySelector(".sw-card.top");
  const overMe = () => panelOpen(ui) || Boolean(document.querySelector(".sheet-over")); // a movie page (or Settings) is open on top

  // ---- the deck -------------------------------------------------------------
  function build() {
    const ctx = getCtx();
    const places = new Map(ctx.allMovies.map((m, i) => [m.id, i]));
    return buildDeck({
      ranked: ctx.tonight.picks,
      place: (id) => places.get(id) ?? places.size,
      deck: s().kind,
      genre: s().genre,
      skipped,
      hidden: ctx.state.me.hidden,
      personal: ctx.taste.ratedCount >= 3 || Boolean(ctx.starter?.love?.length),
    });
  }
  function ensureDeck() {
    if (s() && !s().deck && store.state.mode !== "loading") { s().deck = build(); s().at = 0; }
  }

  // ---- drawing --------------------------------------------------------------
  // What's on screen, as text: if it hasn't changed, a redraw is skipped. (Posters arriving
  // for other parts of the page would otherwise redraw the card for no reason.)
  function signature(ctx) {
    const st = s();
    const top = (st.deck || []).slice(st.at, st.at + 3).map((c) => `${c.movie.id}:${posterUrl(c.movie.id, "w92")}`).join(",");
    const cur = current();
    return [ctx.state.mode, st.kind, st.genre, st.at, st.rating, st.history.length, st.round, st.deck?.length, top,
      cur ? Boolean(ctx.state.details?.get?.(cur.movie.id)) : ""].join("|");
  }
  function draw({ force = false, focus = "" } = {}) {
    if (!s()) return;
    const ctx = getCtx();
    const sig = signature(ctx);
    if (!force && sig === lastSig) return;
    lastSig = sig;
    const active = document.activeElement;
    const keep = focus || (root.contains(active) ? (active.id ? `#${active.id}` : active.dataset.sw ? `[data-sw="${active.dataset.sw}"]${active.dataset.deck ? `[data-deck="${active.dataset.deck}"]` : ""}` : "") : "");
    const hadFocus = root.contains(active) || active === document.body || active === root;
    root.innerHTML = swipeView(ctx, s());
    if (hadFocus && !overMe()) {
      const el = keep && root.querySelector(`${keep}:not([disabled])`);
      (el || root).focus({ preventScroll: true });
    }
    // Posters for the cards just drawn (v2; v1 has drawn posters), and the top card's overview.
    const asks = (s().deck || []).slice(s().at, s().at + 3).map((c) => posterAsk(c.movie.id)).filter(Boolean);
    if (asks.length) store.askPosters?.(asks);
    const cur = current();
    if (cur && store.state.platform === "web" && !askedDetails.has(cur.movie.id)) {
      askedDetails.add(cur.movie.id);
      store.getDetails?.(cur.movie.id).then((d) => { if (d && !drag && !busy) draw(); }).catch(() => {});
    }
  }
  function say(text) {
    setTimeout(() => { const live = root.querySelector("#sw-live"); if (live) live.textContent = text; }, 30);
  }

  // ---- opening and closing --------------------------------------------------
  const behind = () => [document.querySelector("header.top"), document.getElementById("view"), document.getElementById("totop")].filter(Boolean);
  function openNow() {
    if (ui.swipe || ui.signIn) return;
    ui.swipe = { deck: null, at: 0, kind: "mix", genre: "", history: [], rating: null, round: 0 };
    ensureDeck();
    root.hidden = false;
    // Pin the page behind where it is; closeNow() scrolls back to the same spot.
    scrollWas = window.scrollY || 0;
    document.body.style.top = `-${scrollWas}px`;
    document.body.classList.add("swiping");
    for (const el of behind()) el.setAttribute("inert", "");
    lastSig = "";
    draw({ force: true });
    root.focus({ preventScroll: true });
    if (!motionOff()) { root.classList.remove("in"); void root.offsetWidth; root.classList.add("in"); }
    play("whoosh");
  }
  function closeNow() {
    const st = s();
    if (!st) return;
    ui.swipe = null;
    drag = null;
    busy = false;
    root.hidden = true;
    root.innerHTML = "";
    document.body.classList.remove("swiping");
    document.body.style.top = "";
    try { window.scrollTo(0, scrollWas); } catch { /* nothing to scroll */ }
    for (const el of behind()) el.removeAttribute("inert");
    const text = tallyText(tally(st.history));
    if (text) toast(`Swipe mode: ${text}`);
    render();
    setTimeout(() => { if (!ui.swipe && !overMe()) document.getElementById("sw-entry")?.focus({ preventScroll: true }); }, 60);
  }
  // The ✕, Esc and Done. Stepping back keeps the browser's Back list tidy.
  function leave() {
    closeNow();
    if (location.hash !== HASH) return;
    if (cameFromApp) window.history.back();
    else { try { window.history.replaceState(null, "", "#home"); } catch { location.hash = "#home"; } }
  }
  const sync = (fromApp) => {
    if (location.hash === HASH) { if (fromApp) cameFromApp = true; openNow(); } else closeNow();
  };
  window.addEventListener("hashchange", () => sync(true));

  // ---- deciding -------------------------------------------------------------
  // Saves happen a beat AFTER the next card is showing, so the screen never waits on them.
  function apply(action, rating = null) {
    const st = s();
    const card = current();
    if (!st || !card) return;
    const id = card.movie.id;
    const entry = { id, action, rating, card };
    st.history.push(entry);
    st.at += 1;
    st.rating = null;
    if (action === "skip") skipped.add(id);
    if (action === "want") play("mark");
    else if (action === "watched" && rating === 5) { play("chime"); popcorn(); }
    else if (action === "watched") play("star");
    else play("click");
    draw({ force: true, focus: st.at >= st.deck.length ? "#sw-again" : "" });
    say(`${SAID[action]} ${card.movie.title}${rating ? `, ${rating} stars` : ""}. ${current() ? `Next: ${current().movie.title}` : "Round done."}`);
    if (action === "skip") return;
    setTimeout(() => {
      writing = true;
      let ok;
      try {
        ok = action === "want" ? store.setStatus(id, "want")
          : action === "hide" ? store.patchMe({ hidden: { ...store.state.me.hidden, [id]: Date.now() } })
          : rating ? store.setRating(id, rating) : store.setStatus(id, "watched");
      } finally { writing = false; }
      if (ok !== false || !ui.swipe) return;
      // It couldn't be saved (still loading, or read-only): put the card back.
      const i = st.history.indexOf(entry);
      if (i >= 0) st.history.splice(i, 1);
      putBack(entry);
      toast(store.state.mode === "loading" ? "Still loading, try again in a second" : "This page is read-only for you");
      draw({ force: true });
    }, 0);
  }
  // A decided card goes back on top of the deck.
  function putBack(entry) {
    const st = s();
    if (st.deck[st.at - 1]?.movie.id === entry.id) st.at -= 1;
    else { st.at = Math.min(st.at, st.deck.length); st.deck.splice(st.at, 0, entry.card); } // a new round started since
  }

  function undo() {
    const st = s();
    if (!st || busy) return;
    if (st.rating) { st.rating = null; draw({ force: true, focus: '[data-sw="up"]' }); return; }
    const entry = st.history.pop();
    if (!entry) return;
    writing = true;
    let ok = true;
    try {
      if (entry.action === "skip") skipped.delete(entry.id);
      else if (entry.action === "hide") {
        const hidden = { ...store.state.me.hidden };
        delete hidden[entry.id];
        ok = store.patchMe({ hidden });
      } else ok = store.setStatus(entry.id, null);
    } finally { writing = false; }
    if (ok === false) { st.history.push(entry); toast("That couldn't be undone. Try again."); return; }
    putBack(entry);
    play("whoosh");
    draw({ force: true, focus: '[data-sw="undo"]' });
    say(`Undone. ${entry.card.movie.title} is back.`);
    const el = topEl();
    if (el && !motionOff()) el.classList.add("back");
  }

  // The card flies off the way it was sent, then `then` runs.
  function fly(dir, then, from = { dx: 0, dy: 0 }) {
    const card = topEl();
    if (!card || motionOff()) { then(); return; }
    busy = true;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const to = { right: [W * 0.75 + 200, from.dy + 60, 22], left: [-(W * 0.75 + 200), from.dy + 60, -22], up: [from.dx, -H, 0], down: [from.dx, H, 0] }[dir];
    card.classList.remove("drag", "spring");
    card.classList.add("fly");
    showStamps({ [dir]: 1 });
    root.querySelector("#sw-stack")?.classList.add("advance");
    void card.offsetWidth;
    card.style.transform = `translate(${to[0]}px, ${to[1]}px) rotate(${to[2]}deg)`;
    setTimeout(() => { busy = false; if (ui.swipe) then(); }, FLY_MS);
  }
  function showStamps(strength) {
    const card = topEl();
    if (!card) return;
    for (const dir of ["right", "left", "up", "down"]) {
      const el = card.querySelector(`.sw-stamp.${dir}`);
      if (el) el.style.opacity = String(strength[dir] || 0);
    }
  }

  // A direction was chosen, by drag, key or button.
  function decide(dir, from) {
    const st = s();
    if (!st || busy || !current() || !ACTIONS[dir]) return;
    if (st.rating) return; // the stars panel is up: answer it first
    if (dir === "up") {
      // Seen it: ask for the stars before anything is saved.
      st.rating = current().movie.id;
      play("click");
      draw({ force: true, focus: "#sw-rate" });
      say(`You've seen ${current().movie.title}. How many stars? Press 1 to 5.`);
      return;
    }
    fly(dir, () => apply(ACTIONS[dir]), from);
  }
  function rate(r) {
    const st = s();
    if (!st?.rating || busy) return;
    fly("up", () => apply("watched", r));
  }

  function newDeck() {
    const st = s();
    st.deck = build();
    st.at = 0;
    st.rating = null;
    draw({ force: true });
  }

  // ---- taps -----------------------------------------------------------------
  root.addEventListener("click", (ev) => {
    if (swallowClick) { ev.preventDefault(); ev.stopPropagation(); return; }
    const t = ev.target.closest("[data-sw]");
    const st = s();
    if (!t || !st) return;
    const what = t.dataset.sw;
    if (what === "close") leave();
    else if (what === "undo") undo();
    else if (ACTIONS[what]) decide(what);
    else if (what === "rate") rate(Number(t.dataset.r));
    else if (what === "rate-none") rate(null);
    else if (what === "rate-cancel") { st.rating = null; play("click"); draw({ force: true, focus: '[data-sw="up"]' }); }
    else if (what === "deck") { st.kind = t.dataset.deck; play("click"); newDeck(); }
    else if (what === "genre-clear") { st.genre = ""; newDeck(); }
    else if (what === "again") { st.round += 1; play("whoosh"); newDeck(); }
  }, true);
  root.addEventListener("change", (ev) => {
    if (ev.target.id === "sw-genre" && s()) { s().genre = ev.target.value; newDeck(); }
  });
  root.addEventListener("dragstart", (ev) => ev.preventDefault());

  // The stars light up under the pointer (or the keyboard's cursor) before you choose.
  const preview = (r) => {
    const box = root.querySelector("#sw-stars");
    if (!box) return;
    box.querySelectorAll(".star").forEach((el, i) => {
      el.classList.toggle("full", r >= i + 1);
      el.classList.toggle("half", r === i + 0.5);
    });
    const word = root.querySelector("#sw-rate-word");
    if (word) word.textContent = r ? `${r} / 5 · ${RATING_WORDS[r]}` : "Tap a star, or press 1 to 5";
  };
  for (const type of ["pointerover", "focusin"]) {
    root.addEventListener(type, (ev) => { const b = ev.target.closest?.('[data-sw="rate"]'); if (b) preview(Number(b.dataset.r)); });
  }
  root.addEventListener("pointerout", (ev) => { if (ev.target.closest?.("#sw-stars") && !ev.relatedTarget?.closest?.("#sw-stars")) preview(0); });

  // ---- dragging -------------------------------------------------------------
  root.addEventListener("pointerdown", (ev) => {
    const card = ev.target.closest?.(".sw-card.top");
    if (!card || busy || s()?.rating || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    const r = card.getBoundingClientRect();
    drag = { card, id: ev.pointerId, x: ev.clientX, y: ev.clientY, w: r.width || 320, h: r.height || 480, on: false, dx: 0, dy: 0, trail: [{ t: ev.timeStamp, x: ev.clientX, y: ev.clientY }] };
  });
  root.addEventListener("pointermove", (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag.dx = ev.clientX - drag.x;
    drag.dy = ev.clientY - drag.y;
    if (!drag.on) {
      if (Math.hypot(drag.dx, drag.dy) < 6) return;
      drag.on = true;
      drag.card.classList.remove("spring", "back");
      drag.card.classList.add("drag");
      try { drag.card.setPointerCapture(drag.id); } catch { /* the pointer is already gone */ }
    }
    drag.trail.push({ t: ev.timeStamp, x: ev.clientX, y: ev.clientY });
    if (drag.trail.length > 5) drag.trail.shift();
    const turn = Math.max(-14, Math.min(14, drag.dx / 18));
    drag.card.style.transform = `translate(${drag.dx}px, ${drag.dy}px) rotate(${turn}deg)`;
    const strength = stampStrength(drag);
    showStamps(strength);
    // The card underneath grows toward full size as the top one leaves.
    root.querySelector("#sw-stack")?.style.setProperty("--p", String(Math.max(strength.right, strength.left, strength.up, strength.down)));
  });
  const endDrag = (ev, cancelled) => {
    if (!drag || (ev && ev.pointerId !== drag.id)) return;
    const d = drag;
    drag = null;
    if (!d.on) return;
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 60);
    const a = d.trail[0];
    const b = d.trail[d.trail.length - 1];
    const dt = Math.max(1, b.t - a.t);
    const dir = cancelled ? "" : swipeDirection({ dx: d.dx, dy: d.dy, vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt, w: d.w, h: d.h });
    root.querySelector("#sw-stack")?.style.removeProperty("--p");
    if (dir && dir !== "up") { decide(dir, { dx: d.dx, dy: d.dy }); return; }
    // Not far enough (or up, which asks for stars first): spring back to the middle.
    d.card.classList.remove("drag");
    d.card.classList.add("spring");
    d.card.style.transform = "";
    showStamps({});
    if (dir === "up") decide("up");
  };
  root.addEventListener("pointerup", (ev) => endDrag(ev, false));
  root.addEventListener("pointercancel", (ev) => endDrag(ev, true));

  // ---- keys -----------------------------------------------------------------
  // Listens first (capture), so with a movie page open on top its keys are left alone, and
  // the number keys never switch tabs behind swipe mode.
  const ARROWS = { ArrowRight: "right", ArrowLeft: "left", ArrowUp: "up", ArrowDown: "down" };
  document.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    const st = s();
    if (!st) {
      // "S" opens swipe mode from any tab (not the tier list, where S sends a movie to row S).
      if (key === "s" && ui.tab !== "tiers" && !ev.repeat && !isTyping(ev.target) && !ui.signIn && !overMe()) { ev.preventDefault(); location.hash = HASH; }
      return;
    }
    if (overMe()) return;
    const done = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (key === "Tab") {
      const to = nextStop(tabStops(root), document.activeElement, ev.shiftKey);
      if (to) { done(); to.focus(); }
      return;
    }
    if (key === "Escape") {
      done();
      if (st.rating) { st.rating = null; draw({ force: true, focus: '[data-sw="up"]' }); } else leave();
      return;
    }
    if (isTyping(ev.target)) return; // the genre menu keeps its own arrow keys
    if (/^[0-9]$/.test(key)) {
      done(); // never a tab switch while swiping
      if (st.rating && !ev.repeat && key >= "1" && key <= "5") rate(Number(key));
      return;
    }
    if (ev.repeat) { if (ARROWS[key]) done(); return; } // holding a key down doesn't race through the deck
    if (ARROWS[key]) { done(); decide(ARROWS[key]); }
    else if (key === "z" || key === "u" || key === "Backspace") { done(); undo(); }
    else if (key === "i" || (key === "Enter" && !ev.target.closest?.("button, a, select"))) {
      const p = topEl()?.querySelector(".poster");
      if (p && !st.rating) { done(); p.click(); }
    }
  }, true);

  // ---- when saved data changes ------------------------------------------------
  // Posters arriving, the first load finishing, or the top card being Marked or rated on its
  // own movie page (tap the poster): then it counts as decided and the deck moves on.
  store.subscribe(() => {
    const st = s();
    if (!st || writing) return;
    if (!st.deck) { ensureDeck(); draw(); return; }
    const me = store.state.me;
    let moved = false;
    for (let card = current(); card; card = current()) {
      const d = decidedElsewhere(card.movie.id, me.entries, me.hidden);
      if (!d) break;
      st.history.push({ ...d, card });
      st.at += 1;
      st.rating = null;
      moved = true;
    }
    const at = st.at;
    st.deck = st.deck.filter((c, i) => i < at || !decidedElsewhere(c.movie.id, me.entries, me.hidden));
    if (drag?.on || busy) return;
    draw({ force: moved });
  });

  if (location.hash === HASH) openNow();
  return { open: openNow, close: leave };
}
