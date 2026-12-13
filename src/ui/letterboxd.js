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
import { esc, ICONS, markey, poster, posterAsk } from "./dom.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { readExport, matchFilms, planImport, missingText, fileKind, skipByName, MAX_ENTRIES } from "../logic/letterboxd.js";
import { readZip, canUnzip, looksLikeZip } from "../logic/unzip.js";

const MAX_UPLOAD = 40 * 1024 * 1024; // a Letterboxd zip is rarely over 1 MB
const SHOW_MISSING = 300;            // rows drawn in the "not in MovieMarkey" list
const n = (x) => Number(x).toLocaleString("en-US");
const s = (x, one, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

const fresh = () => ({
  open: false,
  step: "pick",        // "pick" | "reading" | "preview" | "saving" | "done"
  error: "",
  over: false,         // a file is being dragged over the drop area
  data: null,          // what readExport found
  match: null,         // what matchFilms found
  opts: { watched: true, watchlist: true, reviews: true },
  skip: new Set(),     // close matches the person unticked (film keys)
  showClose: true,
  showMissing: false,
  undoing: false,
  progress: { done: 0, total: 0 },
  result: null,        // after saving: { counts, total, reviews, reviewsWanted, undo }
});

// ---- the views -----------------------------------------------------------------------
const shell = (lb, inner, foot = "") => `<div class="lb-bg" data-lb="close"></div>
  <section class="lb-card" role="dialog" aria-modal="true" aria-labelledby="lb-title">
    <button class="lb-x" data-lb="close" aria-label="Close" ${lb.step === "saving" ? "disabled" : ""}>${ICONS.close}</button>
    <div class="lb-scroll">${inner}</div>
    ${foot ? `<footer class="lb-foot">${foot}</footer>` : ""}
  </section>`;

function pickView(lb, { blocked }) {
  const reading = lb.step === "reading";
  return shell(lb, `
    <header class="lb-head">
      <p class="lb-kicker">Import</p>
      <h2 id="lb-title">Bring your movies from Letterboxd</h2>
      <p class="lb-lede">Every film you've watched, your ratings, your reviews and your watchlist. It takes about a minute, and you check everything before it's saved.</p>
    </header>
    <ol class="lb-steps">
      <li><b>1</b><div><h3>Get your file</h3><p>On Letterboxd, open <i>Settings</i>, then <i>Data</i>, then <i>Export your data</i>. <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Open that page</a></p></div></li>
      <li><b>2</b><div><h3>Drop it below</h3><p>It downloads as a .zip file. Leave it zipped; MovieMarkey opens it for you.</p></div></li>
      <li><b>3</b><div><h3>Check, then import</h3><p>You see exactly what will be added. Nothing is saved until you say so.</p></div></li>
    </ol>
    ${blocked ? `<p class="lb-err" role="alert">${ICONS.alert}<span>${esc(blocked)}</span></p>` : `
    <label class="lb-drop${lb.over ? " over" : ""}${reading ? " busy" : ""}" for="lb-file">
      <span class="lb-drop-ic" aria-hidden="true">${reading ? `<i class="lb-spin"></i>` : ICONS.download}</span>
      <b>${reading ? "Reading your file…" : "Drop your Letterboxd file here"}</b>
      <span class="meta">${reading ? "Matching your films to MovieMarkey's movies." : "The .zip from Letterboxd, or the .csv files from inside it"}</span>
      ${reading ? "" : `<span class="btn pri">Choose file</span>`}
      <input class="sr" type="file" id="lb-file" data-fk="file" accept=".zip,.csv,application/zip,text/csv" multiple ${reading ? "disabled" : ""}>
    </label>`}
    ${lb.error ? `<p class="lb-err" role="alert">${ICONS.alert}<span>${esc(lb.error)}</span></p>` : ""}
    <div class="lb-private">${ICONS.lock}
      <p><b>Your file stays on this device.</b> It's opened here in your browser and never uploaded. MovieMarkey reads only your movie lists. Your Letterboxd profile (name, email, bio), comments and lists are never opened. What gets saved is what MovieMarkey already keeps: movies you've watched or Marked, your ratings and your reviews.</p>
    </div>
    <p class="meta lb-fine">MovieMarkey isn't part of Letterboxd. This only reads the file Letterboxd gives you.</p>`);
}

function previewView(lb, { plan, entries, byId, catalogSize }) {
  const { data, match } = lb;
  const found = match.matched.length;
  const total = data.counts.films;
  const pct = total ? Math.round((found / total) * 100) : 0;
  const mWatched = match.matched.filter((m) => m.film.watched);
  const mRated = mWatched.filter((m) => m.film.rating).length;
  const mWant = match.matched.filter((m) => m.film.watchlist && !m.film.watched).length;
  const mReviews = mWatched.filter((m) => m.film.review).length;
  const c = plan.counts;
  const close = match.matched.filter((m) => m.how === "close");
  const kinds = new Set(data.used.map((u) => u.kind));

  const tile = (key, num, label, sub, on, off = false) => `<label class="lb-tile${on && num ? " on" : ""}" for="lb-opt-${key}">
      <span class="lb-num">${n(num)}</span>
      <span class="lb-tile-l">${label}</span>
      <span class="meta">${sub}</span>
      <span class="lb-sw"><input type="checkbox" id="lb-opt-${key}" data-lb-opt="${key}" data-fk="opt-${key}" ${on ? "checked" : ""} ${num && !off ? "" : "disabled"}><span class="knob" aria-hidden="true"></span><span class="lb-sw-t">${!num ? "None found" : on ? "Bringing these" : "Skipping these"}</span></span>
    </label>`;

  const line = (num, icon, text, cls = "") => (num ? `<li class="${cls}"><span class="lb-li-n">${icon}${n(num)}</span><span>${text}</span></li>` : "");
  const changes = [
    line(c.watched, "+", `${c.watched === 1 ? "movie" : "movies"} added to <b>Watched</b>`),
    line(c.marked, "+", `added to <b>Marked</b>, your want-to-watch list`),
    line(c.moved, "↑", `moved from Marked to <b>Watched</b>, because you've seen ${c.moved === 1 ? "it" : "them"}`),
    line(c.filled, "★", `${c.filled === 1 ? "rating" : "ratings"} filled in on ${c.filled === 1 ? "a movie" : "movies"} you'd watched here without stars`),
    line(c.reviews, "+", `${c.reviews === 1 ? "review" : "reviews"}`),
    line(c.kept, "=", `already in your Library, left exactly as ${c.kept === 1 ? "it is" : "they are"}`, "quiet"),
  ].join("");

  const strip = plan.changed.slice(0, 12).map((id) => byId.get(id)).filter(Boolean);
  const stripHtml = strip.length >= 4 ? `<div class="lb-strip" inert aria-hidden="true">${strip.map((m) => {
    const e = plan.entries[m.id];
    return poster(m, { badge: e.s === "watched" ? (e.r ? `★ ${e.r}` : "✓") : "Marked" });
  }).join("")}</div>` : "";

  const closeHtml = close.length ? `<section class="lb-sec">
      <button class="lb-fold" data-lb="fold-close" aria-expanded="${lb.showClose}"><span><b>${s(close.length, "close match", "close matches")}</b> <span class="meta">Worth a look</span></span>${lb.showClose ? ICONS.left : ICONS.right}</button>
      ${lb.showClose ? `<p class="meta">The title or year was slightly different. Untick any that are the wrong movie.</p>
      <ul class="lb-close">${close.map((m) => `<li><label><input type="checkbox" data-lb-skip="${esc(m.film.key)}" data-fk="skip-${esc(m.film.key)}" ${lb.skip.has(m.film.key) ? "" : "checked"}>
          <span><span class="lb-from">${esc(m.film.name)} <span class="meta">${esc(m.film.year || "no year")} on Letterboxd</span></span>
          <span class="lb-to">${esc(m.movie.title)} <span class="meta">${esc(m.movie.year || "")} here</span></span></span></label></li>`).join("")}</ul>` : ""}
    </section>` : "";

  const missing = match.missing;
  const missHtml = missing.length ? `<section class="lb-sec">
      <button class="lb-fold" data-lb="fold-missing" aria-expanded="${lb.showMissing}"><span><b>${n(missing.length)} not in MovieMarkey yet</b> <span class="meta">Skipped</span></span>${lb.showMissing ? ICONS.left : ICONS.right}</button>
      ${lb.showMissing ? `<p class="meta">MovieMarkey has ${n(catalogSize)} movies, and ${missing.length === 1 ? "this one isn't" : "these aren't"} among them (TV shows and short films mostly aren't). Skipping them changes nothing else. You can add a movie yourself from the Search tab.</p>
      <ul class="lb-miss">${missing.slice(0, SHOW_MISSING).map((f) => `<li>${esc(f.name)} <span class="meta">${esc(f.year || "")}${f.watched ? "" : " · watchlist"}</span></li>`).join("")}</ul>
      ${missing.length > SHOW_MISSING ? `<p class="meta">And ${n(missing.length - SHOW_MISSING)} more. Copy the list to see them all.</p>` : ""}
      <button class="btn sm" data-lb="copy-missing">Copy this list</button>` : ""}
    </section>` : "";

  const absent = ["watched", "ratings", "reviews", "watchlist"].filter((k) => !kinds.has(k) && !(k === "watched" && kinds.has("diary")));
  const filesLine = `Read ${data.used.map((u) => `${esc(u.name.split("/").pop())} (${n(u.rows)})`).join(", ")}.${absent.length ? ` Not in what you chose: ${absent.map((k) => `${k}.csv`).join(", ")}.` : ""}`;

  const mine = Object.keys(entries).length;
  const foot = `<div class="lb-foot-in">
      <button class="btn pri big" data-lb="go" data-fk="go" ${plan.nothing ? "disabled" : ""}>${plan.nothing ? "Nothing new to import" : plan.total ? `Import ${s(plan.total, "movie")}` : `Import ${s(c.reviews, "review")}`}</button>
      <button class="btn ghost" data-lb="again">Choose a different file</button>
    </div>`;

  return shell(lb, `
    <header class="lb-head">
      <p class="lb-kicker">Check it</p>
      <h2 id="lb-title">${found === total ? `All ${s(total, "movie")} found` : `Found ${n(found)} of your ${s(total, "movie")}`}</h2>
      <div class="lb-bar" role="img" aria-label="${pct}% matched"><i style="width:${pct}%"></i></div>
      <p class="lb-lede">${pct}% matched to MovieMarkey's catalog${missing.length ? `. ${s(missing.length, "film")} ${missing.length === 1 ? "isn't" : "aren't"} here yet and will be skipped.` : "."}</p>
    </header>
    <div class="lb-tiles">
      ${tile("watched", mWatched.length, "Watched", mRated ? `${n(mRated)} with your star rating` : "No ratings in this file", lb.opts.watched)}
      ${tile("watchlist", mWant, "Watchlist", "Goes on your Marked list", lb.opts.watchlist)}
      ${tile("reviews", mReviews, mReviews === 1 ? "Review" : "Reviews", "Friends can read one only after they've watched that movie", lb.opts.reviews && lb.opts.watched, !lb.opts.watched)}
    </div>
    ${stripHtml}
    <section class="lb-sec lb-plan">
      <h3>What will change</h3>
      ${plan.nothing ? `<p class="mm-none">Nothing. Everything in this file is already in your Library${mine ? "" : ", or switched off above"}.</p>` : `<ul class="lb-changes">${changes}</ul>`}
      ${c.cut ? `<p class="lb-err">${ICONS.alert}<span>A Library holds ${n(MAX_ENTRIES)} movies. ${s(c.cut, "film")} won't fit and will be left out.</span></p>` : ""}
      <p class="meta">${ICONS.check} What you've already done in MovieMarkey always wins. The import only fills gaps, and you can undo it right after.</p>
    </section>
    ${closeHtml}
    ${missHtml}
    <p class="meta lb-fine">${filesLine}</p>
    ${lb.error ? `<p class="lb-err" role="alert">${ICONS.alert}<span>${esc(lb.error)}</span></p>` : ""}`, foot);
}

function savingView(lb) {
  const { done, total } = lb.progress;
  return shell(lb, `
    <div class="lb-center" role="status">
      ${markey("think", 88)}
      <h2 id="lb-title">${lb.undoing ? "Putting things back…" : "Saving your movies…"}</h2>
      <p class="sub" id="lb-prog-t">${total ? `Review ${n(Math.min(done + 1, total))} of ${n(total)}` : "One moment."}</p>
      <div class="lb-bar big"><i id="lb-prog" style="width:${total ? Math.round((done / total) * 100) : 100}%"></i></div>
      <p class="meta">Keep this page open until it finishes.</p>
    </div>`);
}

function doneView(lb) {
  const r = lb.result;
  const c = r.counts;
  const bits = [
    c.watched + c.moved ? `${s(c.watched + c.moved, "movie")} in Watched` : "",
    c.ratings ? `${s(c.ratings, "rating")}` : "",
    c.marked ? `${n(c.marked)} on your Marked list` : "",
    r.reviews ? `${s(r.reviews, "review")}` : "",
  ].filter(Boolean);
  return shell(lb, `
    <div class="lb-center">
      ${markey("wow", 104)}
      <p class="lb-kicker">Done</p>
      <h2 id="lb-title">${r.total ? `${s(r.total, "movie")} brought over` : `${s(r.reviews, "review")} brought over`}</h2>
      <p class="lb-lede">${bits.join(" · ")}</p>
      ${r.reviews < r.reviewsWanted ? `<p class="lb-err" role="alert">${ICONS.alert}<span>${n(r.reviews)} of ${n(r.reviewsWanted)} reviews saved before the connection dropped. Your movies and ratings are all in. Import the same file again to finish the reviews; nothing gets doubled.</span></p>` : ""}
      <p class="sub">${c.ratings >= 3 ? "Markey just learned a lot about your taste. Your picks on Home and your Taste page are already using it." : "Rate a few of them and Markey's picks get sharper."}</p>
      <div class="btns center">
        <button class="btn pri big" data-lb="to" data-to="library" data-fk="to-library">See my Library</button>
        <button class="btn big" data-lb="to" data-to="taste">See my Taste</button>
      </div>
      <button class="link" data-lb="undo">Undo this import</button>
    </div>`);
}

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
    const go = () => { if (ran) return; ran = true; window.removeEventListener("popstate", go); then(); };
    window.addEventListener("popstate", go);
    setTimeout(go, 600);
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
    const go = () => { if (ran) return; ran = true; window.removeEventListener("popstate", go); after(); };
    window.addEventListener("popstate", go);
    setTimeout(go, 600);
    try { window.history.back(); } catch { go(); }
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
