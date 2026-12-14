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
export function bindLetterboxd({ store, ui, render, toast, getCtx }) {
  let lb = fresh();
  let root = null;
  let cameFrom = null;
  let stopStore = null;
  let settling = false; // Settings is still stepping off its own spare Back place

  const moviesNow = () => { const ctx = getCtx(); return { movies: ctx.allMovies || ctx.movies || [], byId: ctx.byId }; };
  const planNow = () => planImport({ matched: lb.match.matched, entries: store.state.me.entries, reviews: store.state.myReviews, options: lb.opts, skip: lb.skip });
  // Saving isn't possible yet (still loading) or at all (read-only): say so instead of a drop area.
  const blocked = () => (store.state.mode === "loading" ? "Your saved movies are still loading. Give it a moment."
    : !store.state.canWrite ? "MovieMarkey can't save changes for you right now, so an import wouldn't stick." : "");

  function draw() {
    if (!lb.open) return;
    if (!root) {
      root = document.createElement("div");
      root.id = "lb";
      root.className = "lb";
      document.body.append(root);
    }
    // Redrawing replaces the HTML, so remember where you'd scrolled to and what had the cursor.
    const scroll = root.querySelector(".lb-scroll")?.scrollTop || 0;
    const fk = root.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const stepWas = root.dataset.step;
    let html;
    if (lb.step === "preview") {
      const { byId, movies } = moviesNow();
      html = previewView(lb, { plan: planNow(), entries: store.state.me.entries, byId, catalogSize: movies.length });
    } else if (lb.step === "saving") html = savingView(lb);
    else if (lb.step === "done") html = doneView(lb);
    else html = pickView(lb, { blocked: blocked() });
    root.innerHTML = html;
    root.dataset.step = lb.step;
    const box = root.querySelector(".lb-scroll");
    if (stepWas === lb.step) { if (box) box.scrollTop = scroll; } // a new step starts at its top
    const back = fk && root.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (back && stepWas === lb.step) back.focus({ preventScroll: true });
    else (root.querySelector("[data-fk='go']:not([disabled]), [data-fk='to-library']") || root.querySelector(".lb-x"))?.focus({ preventScroll: true });
    // The website shows real posters: ask for the ones in the preview strip that aren't known yet.
    if (lb.step === "preview" && store.state.platform === "web") {
      const asks = [...root.querySelectorAll(".lb-strip .poster")].map((el) => posterAsk(el.dataset.open)).filter(Boolean);
      if (asks.length) store.askPosters(asks);
    }
  }

  // ---- opening and closing ----
  // The phone's Back button should close this screen, not leave the page with it still up.
  // Same trick as ui/closing.js: opening adds one spare place to the browser's Back list.
  const MARK = "mmLb";
  const marked = () => { try { return Boolean(window.history.state?.[MARK]); } catch { return false; } };
  const settled = (then) => {
    // Settings is closing and stepping off its own spare place: wait for that to land first.
    let waitingOn = false;
    try { waitingOn = Boolean(window.history.state?.mmPanel); } catch { /* no history here */ }
    if (!waitingOn) return then();
    let ran = false;
    const once = () => { if (ran) return; ran = true; window.removeEventListener("popstate", once); then(); };
    window.addEventListener("popstate", once);
    setTimeout(once, 600);
  };

  function open(from) {
    if (lb.open) return;
    cameFrom = from || null;
    // Close Settings (or anything else that's open) underneath.
    Object.assign(ui, { settings: false, sheet: null, privacy: false, starter: null, profileEdit: null, confirmDelete: false });
    render();
    lb = { ...fresh(), open: true };
    document.body.classList.add("lb-on");
    draw();
    play("whoosh");
    stopStore = store.subscribe(() => { if (lb.open && (lb.step === "preview" || lb.step === "pick")) draw(); });
    settling = true;
    settled(() => { settling = false; try { if (lb.open && !marked()) window.history.pushState({ [MARK]: true }, ""); } catch { /* Back works the old way */ } });
  }

  function shut() {
    lb = fresh();
    stopStore?.();
    stopStore = null;
    root?.remove();
    root = null;
    document.body.classList.remove("lb-on");
  }
  // then: what to do once the spare Back place is gone (go to a tab, say).
  function close(then) {
    if (!lb.open || lb.step === "saving") return;
    shut();
    const after = () => {
      if (then) then();
      else if (cameFrom) document.querySelector(cameFrom)?.focus({ preventScroll: true });
    };
    if (!marked()) return after();
    let ran = false;
    const once = () => { if (ran) return; ran = true; window.removeEventListener("popstate", once); after(); };
    window.addEventListener("popstate", once);
    setTimeout(once, 600);
    try { window.history.back(); } catch { once(); }
  }
  window.addEventListener("popstate", () => {
    if (!lb.open || marked() || settling) return;
    // Back while saving: stay put (the save can't be stopped half way), and keep the spare place.
    if (lb.step === "saving") { try { window.history.pushState({ [MARK]: true }, ""); } catch { /* fine */ } return; }
    shut();
  });

  // ---- reading the file ----
  const readAs = (file, how) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error("read failed"));
    if (how === "text") r.readAsText(file); else r.readAsArrayBuffer(file);
  });

  async function take(fileList) {
    const files = [...(fileList || [])];
    if (!files.length || lb.step === "reading" || blocked()) return;
    Object.assign(lb, { step: "reading", error: "", over: false });
    draw();
    const fail = (msg) => { Object.assign(lb, { step: "pick", error: msg }); draw(); };
    const texts = [];
    try {
      for (const f of files) {
        if (f.size > MAX_UPLOAD) return fail("That file is far bigger than a Letterboxd export. Check it's the right one.");
        const name = String(f.name || "");
        if (/\.zip$/i.test(name) || /zip/i.test(f.type || "")) {
          const bytes = new Uint8Array(await readAs(f, "bytes"));
          if (!looksLikeZip(bytes)) return fail("That .zip file couldn't be opened. Download it from Letterboxd again.");
          if (!canUnzip()) return fail("This browser can't open .zip files. Unzip it yourself, then choose the .csv files inside (watched, ratings, diary, reviews, watchlist).");
          // Only the five movie lists are opened. Everything else in the zip is passed over by name.
          texts.push(...(await readZip(bytes, (inside) => Boolean(fileKind(inside)))));
        } else if (!skipByName(name)) {
          texts.push({ name, text: await readAs(f, "text") });
        }
      }
    } catch {
      return fail("That file couldn't be read. Download it from Letterboxd again and try once more.");
    }
    const data = readExport(texts);
    if (!data.counts.films) {
      return fail(texts.length
        ? "No movies in that file. A Letterboxd export has watched.csv, ratings.csv and watchlist.csv in it."
        : "That isn't a Letterboxd export. Choose the .zip Letterboxd gave you, or the .csv files from inside it.");
    }
    if (!lb.open) return; // closed while reading
    const match = matchFilms(data.films, moviesNow().movies);
    Object.assign(lb, { step: "preview", data, match, skip: new Set(), showClose: true, showMissing: false, error: "", opts: { watched: true, watchlist: true, reviews: true } });
    draw();
    play("pop");
  }

  // ---- saving ----
  async function go() {
    if (lb.step !== "preview") return;
    const plan = planNow();
    if (plan.nothing) return;
    const before = store.state.me.entries;
    if (plan.total && !store.patchMe({ entries: plan.entries })) {
      lb.error = "Your movies couldn't be saved just now. Check your connection and try again.";
      return draw();
    }
    Object.assign(lb, { step: "saving", error: "", progress: { done: 0, total: plan.addReviews.length } });
    draw();
    let saved = [];
    if (plan.addReviews.length) {
      const out = await store.importReviews(plan.addReviews, (done, total) => {
        const bar = root?.querySelector("#lb-prog");
        const label = root?.querySelector("#lb-prog-t");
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
    draw();
    play("mark");
    popcorn();
  }

  // Undo puts back only what this import touched. Anything else you changed stays.
  async function undo() {
    const u = lb.result?.undo;
    if (!u) return;
    const entries = { ...store.state.me.entries };
    for (const id of u.changed) {
      if (u.before[id]) entries[id] = u.before[id]; else delete entries[id];
    }
    if (u.changed.length && !store.patchMe({ entries })) return toast("That couldn't be undone just now. Try again.");
    Object.assign(lb, { step: "saving", undoing: true, progress: { done: 0, total: 0 } });
    draw();
    for (const id of u.reviews) await store.setReview(id, "");
    lb.undoing = false;
    lb.result = null;
    lb.step = "preview";
    draw();
    toast("Import undone. Your Library is back to how it was.");
  }

  const actions = {
    close: () => close(),
    again: () => { Object.assign(lb, { step: "pick", data: null, match: null, error: "" }); draw(); },
    go,
    undo,
    "fold-close": () => { lb.showClose = !lb.showClose; draw(); },
    "fold-missing": () => { lb.showMissing = !lb.showMissing; draw(); },
    "copy-missing": async () => {
      try { await navigator.clipboard.writeText(missingText(lb.match.missing)); toast(`Copied ${s(lb.match.missing.length, "title")}`); }
      catch { toast("Couldn't copy. Your browser blocked it."); }
    },
    to: (el) => { const tab = el.dataset.to === "taste" ? "taste" : "library"; close(() => { ui.lib = "watched"; if (location.hash === `#${tab}`) render(); else location.hash = `#${tab}`; }); },
  };

  document.addEventListener("click", (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest("[data-lb]") : null;
    if (!el) return;
    if (el.dataset.lb === "open") {
      ev.preventDefault();
      open(el.id ? `#${CSS.escape(el.id)}` : ".gear");
      return;
    }
    if (!root?.contains(el) || el.disabled) return;
    if (Object.hasOwn(actions, el.dataset.lb)) { actions[el.dataset.lb](el); play("click"); }
  });

  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (!root?.contains(el)) return;
    if (el.id === "lb-file") { take(el.files); return; }
    if (el.dataset.lbOpt && Object.hasOwn(lb.opts, el.dataset.lbOpt)) { lb.opts[el.dataset.lbOpt] = el.checked; draw(); play("click"); }
    else if (el.dataset.lbSkip !== undefined) {
      if (el.checked) lb.skip.delete(el.dataset.lbSkip); else lb.skip.add(el.dataset.lbSkip);
      draw();
    }
  });

  // Dropping a file anywhere on the screen works. Without preventDefault the browser would
  // open the dropped file itself and leave MovieMarkey.
  const hasFiles = (ev) => [...(ev.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragover", (ev) => {
    if (!lb.open || !hasFiles(ev)) return;
    ev.preventDefault();
    if (lb.step === "pick" && !lb.over) { lb.over = true; root?.querySelector(".lb-drop")?.classList.add("over"); }
  });
  document.addEventListener("dragleave", (ev) => {
    if (!lb.open || ev.relatedTarget) return; // only when the drag leaves the window
    lb.over = false;
    root?.querySelector(".lb-drop")?.classList.remove("over");
  });
  document.addEventListener("drop", (ev) => {
    if (!lb.open || !hasFiles(ev)) return;
    ev.preventDefault();
    if (lb.step === "pick") take(ev.dataTransfer.files);
  });

  // Keys: Esc closes, Tab stays inside, and the app's shortcuts ("/", 1 to 5, M) stay quiet
  // while this is open. Listening on the way down (capture) lets this hear the key first.
  window.addEventListener("keydown", (ev) => {
    if (!lb.open || !root) return;
    ev.stopPropagation();
    if (ev.key === "Escape") { ev.preventDefault(); close(); return; }
    if (ev.key !== "Tab") return;
    const stops = [...root.querySelectorAll("a[href], button:not([disabled]), input:not([disabled])")].filter((el) => !el.closest("[inert]"));
    if (!stops.length) return;
    const at = stops.indexOf(document.activeElement);
    if (ev.shiftKey && at <= 0) { ev.preventDefault(); stops[stops.length - 1].focus(); }
    else if (!ev.shiftKey && (at < 0 || at === stops.length - 1)) { ev.preventDefault(); stops[0].focus(); }
  }, true);

  return { open, close, isOpen: () => lb.open };
}
