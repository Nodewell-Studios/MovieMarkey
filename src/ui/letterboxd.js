// Import from Letterboxd: the screen. It opens over the whole page from Settings (or the
// empty Library) and walks through three steps:
//   pick     how to get your file from Letterboxd, and a place to drop it
//   preview  what was found, what will change, and switches for each kind of thing
//   done     what was added, with Undo
// The thinking (reading the file, matching titles, planning the changes) is in
// logic/letterboxd.js. This file only shows it and saves the plan when you say so.
//
// It looks after itself: its own box on the page (#lb), its own taps and keys. The rest of
// the app only has to call bindLetterboxd() once and put a button with data-lb="open" anywhere.
//
// If you do this: read the file by sending it to a server
// Then this happens: someone's whole Letterboxd account (email included) leaves their
// device. Here the file is opened by the browser and never sent anywhere; only the movies,
// ratings and reviews you approve are saved, the same as if you'd tapped them in by hand.
import { posterAsk } from "./dom.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { readExport, matchFilms, planImport, missingText, fileKind, skipByName } from "../logic/letterboxd.js";
import { readZip, canUnzip, looksLikeZip } from "../logic/unzip.js";
import { MAX_UPLOAD, n, s, fresh, pickView, previewView, savingView, doneView } from "./letterboxd-views.js";

// ---- the screen ----------------------------------------------------------------------
// `c` is everything the screen's parts share: what bindLetterboxd() was given, plus
//   lb        this import's own state (letterboxd-views.js fresh()), replaced on open and close
//   root      the screen's box on the page while it's open
//   cameFrom  what to put the cursor back on when it closes
// Always read c.lb, never a copy: closing replaces it, and a file still being read
// checks c.lb.open to know the screen was closed under it.
const moviesNow = (c) => { const ctx = c.getCtx(); return { movies: ctx.allMovies || ctx.movies || [], byId: ctx.byId }; };
const planNow = (c) => planImport({ matched: c.lb.match.matched, entries: c.store.state.me.entries, reviews: c.store.state.myReviews, options: c.lb.opts, skip: c.lb.skip });
// Saving isn't possible yet (still loading) or at all (read-only): say so instead of a drop area.
const blocked = ({ store }) => (store.state.mode === "loading" ? "Your saved movies are still loading. Give it a moment."
  : !store.state.canWrite ? "MovieMarkey can't save changes for you right now, so an import wouldn't stick." : "");

function stepView(c) {
  const { lb, store } = c;
  if (lb.step === "preview") {
    const { byId, movies } = moviesNow(c);
    return previewView(lb, { plan: planNow(c), entries: store.state.me.entries, byId, catalogSize: movies.length });
  }
  if (lb.step === "saving") return savingView(lb);
  if (lb.step === "done") return doneView(lb);
  return pickView(lb, { blocked: blocked(c) });
}

function draw(c) {
  if (!c.lb.open) return;
  if (!c.root) {
    c.root = document.createElement("div");
    c.root.id = "lb";
    c.root.className = "lb";
    document.body.append(c.root);
  }
  const { root, lb, store } = c;
  // Redrawing replaces the HTML, so remember where you'd scrolled to and what had the cursor.
  const scroll = root.querySelector(".lb-scroll")?.scrollTop || 0;
  const fk = root.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
  const stepWas = root.dataset.step;
  root.innerHTML = stepView(c);
  root.dataset.step = lb.step;
  const box = root.querySelector(".lb-scroll");
  if (stepWas === lb.step) { if (box) box.scrollTop = scroll; } // a new step starts at its top
  const back = fk && root.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
  if (back && stepWas === lb.step) back.focus({ preventScroll: true });
  else (root.querySelector("[data-fk='go']:not([disabled]), [data-fk='to-library']") || root.querySelector(".lb-x"))?.focus({ preventScroll: true });
  // The website shows real posters: ask for the ones in the preview strip that aren't known yet.
  if (lb.step === "preview") {
    const asks = [...root.querySelectorAll(".lb-strip .poster")].map((el) => posterAsk(el.dataset.open)).filter(Boolean);
    if (asks.length) store.askPosters(asks);
  }
}

// ---- opening and closing ----
// The phone's Back button should close this screen, not leave the page with it still up.
// Same trick as ui/closing.js: opening adds one spare place to the browser's Back list.
const MARK = "mmLb";
const marked = () => { try { return Boolean(window.history.state?.[MARK]); } catch { return false; } };
// then() runs once Back has landed, or after 600 ms if it never says so.
const whenBackLands = (then) => {
  let ran = false;
  const once = () => { if (ran) return; ran = true; window.removeEventListener("popstate", once); then(); };
  window.addEventListener("popstate", once);
  setTimeout(once, 600);
  return once;
};
const settled = (then) => {
  // Settings is closing and stepping off its own spare place: wait for that to land first.
  let waitingOn = false;
  try { waitingOn = Boolean(window.history.state?.mmPanel); } catch { /* no history here */ }
  if (!waitingOn) return then();
  whenBackLands(then);
};

function open(c, from) {
  const { store, ui, render } = c;
  if (c.lb.open) return;
  c.cameFrom = from || null;
  // Close Settings (or anything else that's open) underneath.
  Object.assign(ui, { settings: false, sheet: null, privacy: false, starter: null, profileEdit: null, confirmDelete: false });
  render();
  c.lb = { ...fresh(), open: true };
  document.body.classList.add("lb-on");
  draw(c);
  play("whoosh");
  c.stopStore = store.subscribe(() => { if (c.lb.open && (c.lb.step === "preview" || c.lb.step === "pick")) draw(c); });
  c.settling = true; // Settings is still stepping off its own spare Back place
  settled(() => { c.settling = false; try { if (c.lb.open && !marked()) window.history.pushState({ [MARK]: true }, ""); } catch { /* Back works the old way */ } });
}

function shut(c) {
  c.lb = fresh();
  c.stopStore?.();
  c.stopStore = null;
  c.root?.remove();
  c.root = null;
  document.body.classList.remove("lb-on");
}
// then: what to do once the spare Back place is gone (go to a tab, say).
function close(c, then) {
  if (!c.lb.open || c.lb.step === "saving") return;
  shut(c);
  const after = () => {
    if (then) then();
    else if (c.cameFrom) document.querySelector(c.cameFrom)?.focus({ preventScroll: true });
  };
  if (!marked()) return after();
  const once = whenBackLands(after);
  try { window.history.back(); } catch { once(); }
}
function onBack(c) {
  if (!c.lb.open || marked() || c.settling) return;
  // Back while saving: stay put (the save can't be stopped half way), and keep the spare place.
  if (c.lb.step === "saving") { try { window.history.pushState({ [MARK]: true }, ""); } catch { /* fine */ } return; }
  shut(c);
}

// ---- reading the file ----
const readAs = (file, how) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error || new Error("read failed"));
  if (how === "text") r.readAsText(file); else r.readAsArrayBuffer(file);
});

// Each file's text, or { error } with what to tell you.
async function readFiles(files) {
  const texts = [];
  try {
    for (const f of files) {
      if (f.size > MAX_UPLOAD) return { error: "That file is far bigger than a Letterboxd export. Check it's the right one." };
      const name = String(f.name || "");
      if (/\.zip$/i.test(name) || /zip/i.test(f.type || "")) {
        const bytes = new Uint8Array(await readAs(f, "bytes"));
        if (!looksLikeZip(bytes)) return { error: "That .zip file couldn't be opened. Download it from Letterboxd again." };
        if (!canUnzip()) return { error: "This browser can't open .zip files. Unzip it yourself, then choose the .csv files inside (watched, ratings, diary, reviews, watchlist)." };
        // Only the five movie lists are opened. Everything else in the zip is passed over by name.
        texts.push(...(await readZip(bytes, (inside) => Boolean(fileKind(inside)))));
      } else if (!skipByName(name)) {
        texts.push({ name, text: await readAs(f, "text") });
      }
    }
  } catch {
    return { error: "That file couldn't be read. Download it from Letterboxd again and try once more." };
  }
  return { texts };
}

async function take(c, fileList) {
  const files = [...(fileList || [])];
  if (!files.length || c.lb.step === "reading" || blocked(c)) return;
  Object.assign(c.lb, { step: "reading", error: "", over: false });
  draw(c);
  const fail = (msg) => { Object.assign(c.lb, { step: "pick", error: msg }); draw(c); };
  const { texts, error } = await readFiles(files);
  if (error) return fail(error);
  const data = readExport(texts);
  if (!data.counts.films) {
    return fail(texts.length
      ? "No movies in that file. A Letterboxd export has watched.csv, ratings.csv and watchlist.csv in it."
      : "That isn't a Letterboxd export. Choose the .zip Letterboxd gave you, or the .csv files from inside it.");
  }
  if (!c.lb.open) return; // closed while reading
  const match = matchFilms(data.films, moviesNow(c).movies);
  Object.assign(c.lb, { step: "preview", data, match, skip: new Set(), showClose: true, showMissing: false, error: "", opts: { watched: true, watchlist: true, reviews: true } });
  draw(c);
  play("pop");
}

// ---- saving ----
async function go(c) {
  const { store, lb } = c;
  if (lb.step !== "preview") return;
  const plan = planNow(c);
  if (plan.nothing) return;
  const before = store.state.me.entries;
  if (plan.total && !store.patchMe({ entries: plan.entries })) {
    lb.error = "Your movies couldn't be saved just now. Check your connection and try again.";
    return draw(c);
  }
  Object.assign(lb, { step: "saving", error: "", progress: { done: 0, total: plan.addReviews.length } });
  draw(c);
  let saved = [];
  if (plan.addReviews.length) {
    const out = await store.importReviews(plan.addReviews, (done, total) => {
      const bar = c.root?.querySelector("#lb-prog");
      const label = c.root?.querySelector("#lb-prog-t");
      if (bar) bar.style.width = `${Math.round((done / total) * 100)}%`;
      if (label) label.textContent = `Review ${n(Math.min(done + 1, total))} of ${n(total)}`;
    });
    saved = out.saved;
  }
  lb.result = {
    counts: plan.counts,
    total: plan.total,
    reviews: saved.length,
    reviewsWanted: plan.addReviews.length,
    undo: { before, changed: plan.changed, reviews: saved },
  };
  lb.step = "done";
  draw(c);
  play("mark");
  popcorn();
}

// Undo puts back only what this import touched. Anything else you changed stays.
async function undo(c) {
  const { store, lb, toast } = c;
  const u = lb.result?.undo;
  if (!u) return;
  const entries = { ...store.state.me.entries };
  for (const id of u.changed) {
    if (u.before[id]) entries[id] = u.before[id]; else delete entries[id];
  }
  if (u.changed.length && !store.patchMe({ entries })) return toast("That couldn't be undone just now. Try again.");
  Object.assign(lb, { step: "saving", undoing: true, progress: { done: 0, total: 0 } });
  draw(c);
  for (const id of u.reviews) await store.setReview(id, "");
  lb.undoing = false;
  lb.result = null;
  lb.step = "preview";
  draw(c);
  toast("Import undone. Your Library is back to how it was.");
}

const makeActions = (c) => ({
  close: () => close(c),
  again: () => { Object.assign(c.lb, { step: "pick", data: null, match: null, error: "" }); draw(c); },
  go: () => go(c),
  undo: () => undo(c),
  "fold-close": () => { c.lb.showClose = !c.lb.showClose; draw(c); },
  "fold-missing": () => { c.lb.showMissing = !c.lb.showMissing; draw(c); },
  "copy-missing": async () => {
    try { await navigator.clipboard.writeText(missingText(c.lb.match.missing)); c.toast(`Copied ${s(c.lb.match.missing.length, "title")}`); }
    catch { c.toast("Couldn't copy. Your browser blocked it."); }
  },
  to: (el) => { const tab = el.dataset.to === "taste" ? "taste" : "library"; close(c, () => { c.ui.lib = "watched"; if (location.hash === `#${tab}`) c.render(); else location.hash = `#${tab}`; }); },
});

function onChange(ev, c) {
  const el = ev.target;
  if (!c.root?.contains(el)) return;
  if (el.id === "lb-file") { take(c, el.files); return; }
  if (el.dataset.lbOpt && Object.hasOwn(c.lb.opts, el.dataset.lbOpt)) { c.lb.opts[el.dataset.lbOpt] = el.checked; draw(c); play("click"); }
  else if (el.dataset.lbSkip !== undefined) {
    if (el.checked) c.lb.skip.delete(el.dataset.lbSkip); else c.lb.skip.add(el.dataset.lbSkip);
    draw(c);
  }
}

// Dropping a file anywhere on the screen works. Without preventDefault the browser would
// open the dropped file itself and leave MovieMarkey.
function bindDrop(c) {
  const hasFiles = (ev) => [...(ev.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragover", (ev) => {
    if (!c.lb.open || !hasFiles(ev)) return;
    ev.preventDefault();
    if (c.lb.step === "pick" && !c.lb.over) { c.lb.over = true; c.root?.querySelector(".lb-drop")?.classList.add("over"); }
  });
  document.addEventListener("dragleave", (ev) => {
    if (!c.lb.open || ev.relatedTarget) return; // only when the drag leaves the window
    c.lb.over = false;
    c.root?.querySelector(".lb-drop")?.classList.remove("over");
  });
  document.addEventListener("drop", (ev) => {
    if (!c.lb.open || !hasFiles(ev)) return;
    ev.preventDefault();
    if (c.lb.step === "pick") take(c, ev.dataTransfer.files);
  });
}

// Keys: Esc closes, Tab stays inside, and the app's shortcuts ("/", 1 to 5, M) stay quiet
// while this is open. Listening on the way down (capture) lets this hear the key first.
function onKey(ev, c) {
  const { root } = c;
  if (!c.lb.open || !root) return;
  ev.stopPropagation();
  if (ev.key === "Escape") { ev.preventDefault(); close(c); return; }
  if (ev.key !== "Tab") return;
  const stops = [...root.querySelectorAll("a[href], button:not([disabled]), input:not([disabled])")].filter((el) => !el.closest("[inert]"));
  if (!stops.length) return;
  const at = stops.indexOf(document.activeElement);
  if (ev.shiftKey && at <= 0) { ev.preventDefault(); stops[stops.length - 1].focus(); }
  else if (!ev.shiftKey && (at < 0 || at === stops.length - 1)) { ev.preventDefault(); stops[0].focus(); }
}

export function bindLetterboxd({ store, ui, render, toast, getCtx }) {
  const c = { store, ui, render, toast, getCtx, lb: fresh(), root: null, cameFrom: null, stopStore: null, settling: false };
  window.addEventListener("popstate", () => onBack(c));
  const actions = makeActions(c);
  document.addEventListener("click", (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest("[data-lb]") : null;
    if (!el) return;
    if (el.dataset.lb === "open") {
      ev.preventDefault();
      open(c, el.id ? `#${CSS.escape(el.id)}` : ".gear");
      return;
    }
    if (!c.root?.contains(el) || el.disabled) return;
    if (Object.hasOwn(actions, el.dataset.lb)) { actions[el.dataset.lb](el); play("click"); }
  });
  document.addEventListener("change", (ev) => onChange(ev, c));
  bindDrop(c);
  window.addEventListener("keydown", (ev) => onKey(ev, c), true);
  return { open: (from) => open(c, from), close: (then) => close(c, then), isOpen: () => c.lb.open };
}
