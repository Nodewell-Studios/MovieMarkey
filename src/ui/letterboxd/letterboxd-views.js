// Import from Letterboxd: what each step of the screen looks like (pick, preview, saving, done).
// ui/letterboxd/letterboxd.js opens the screen, handles taps and keys, and saves; this file only draws.
import { esc, ICONS, markey, poster } from "../dom.js";
import { MAX_ENTRIES } from "../../logic/letterboxd.js";
const SHOW_MISSING = 300;            // rows drawn in the "not in MovieMarkey" list
const STRIP = 12;                   // posters in the strip above the plan
export const n = (x) => Number(x).toLocaleString("en-US");
export const s = (x, one, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

export const fresh = () => ({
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

export function pickView(lb, { blocked }) {
  const reading = lb.step === "reading";
  return shell(lb, `
    <header class="lb-head">
      <p class="lb-kicker">Import</p>
      <h2 id="lb-title">Bring your movies from Letterboxd</h2>
      <p class="lb-lede">Every film you've watched, your ratings, your reviews and your watchlist. It takes about a minute, and you check everything before it's saved.</p>
    </header>
    <ol class="lb-steps">
      <li><b>1</b><div><h3>Get your file</h3><p>On Letterboxd, open <i>Settings</i>, then <i>Data</i>, then <i>Export your data</i>. <a href="https://letterboxd.com/settings/data/" target="_blank"
        rel="noopener">Open that page</a></p></div></li>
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
      <p><b>Your file stays on this device.</b> It's opened here in your browser and never uploaded. MovieMarkey reads only your movie lists.
        Your Letterboxd profile (name, email, bio), comments and lists are never opened. What gets saved is what MovieMarkey already keeps:
        movies you've watched or Marked, your ratings and your reviews.</p>
    </div>
    <p class="meta lb-fine">MovieMarkey isn't part of Letterboxd. This only reads the file Letterboxd gives you.</p>`);
}

// The close matches, folded: each can be unticked if it's the wrong movie.
function closeSection(lb, close) {
  return close.length ? `<section class="lb-sec">
      <button class="lb-fold" data-lb="fold-close"
        aria-expanded="${lb.showClose}"><span><b>${s(close.length, "close match", "close matches")}</b> <span class="meta">Worth a look</span></span>${lb.showClose ? ICONS.left : ICONS.right}</button>
      ${lb.showClose ? `<p class="meta">The title or year was slightly different. Untick any that are the wrong movie.</p>
      <ul class="lb-close">${close.map((m) => `<li><label><input type="checkbox" data-lb-skip="${esc(m.film.key)}" data-fk="skip-${esc(m.film.key)}" ${lb.skip.has(m.film.key) ? "" : "checked"}>
          <span><span class="lb-from">${esc(m.film.name)} <span class="meta">${esc(m.film.year || "no year")} on Letterboxd</span></span>
          <span class="lb-to">${esc(m.movie.title)} <span class="meta">${esc(m.movie.year || "")} here</span></span></span></label></li>`).join("")}</ul>` : ""}
    </section>` : "";
}

// The films MovieMarkey doesn't have, folded, with a button to copy their names.
function missingSection(lb, missing, catalogSize) {
  return missing.length ? `<section class="lb-sec">
      <button class="lb-fold" data-lb="fold-missing"
        aria-expanded="${lb.showMissing}"><span><b>${n(missing.length)} not in MovieMarkey yet</b> <span class="meta">Skipped</span></span>${lb.showMissing ? ICONS.left : ICONS.right}</button>
      ${lb.showMissing ? `<p class="meta">MovieMarkey has ${n(catalogSize)} movies,
        and ${missing.length === 1 ? "this one isn't" : "these aren't"} among them (TV shows and short films mostly aren't). Skipping them changes nothing else.
        You can add a movie yourself from the Search tab.</p>
      <ul class="lb-miss">${missing.slice(0, SHOW_MISSING).map((f) => `<li>${esc(f.name)} <span class="meta">${esc(f.year || "")}${f.watched ? "" : " · watchlist"}</span></li>`).join("")}</ul>
      ${missing.length > SHOW_MISSING ? `<p class="meta">And ${n(missing.length - SHOW_MISSING)} more. Copy the list to see them all.</p>` : ""}
      <button class="btn sm" data-lb="copy-missing">Copy this list</button>` : ""}
    </section>` : "";
}

export function previewView(lb, { plan, entries, byId, catalogSize }) {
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
      <span class="lb-sw tgl"><input type="checkbox" id="lb-opt-${key}" data-lb-opt="${key}"
        data-fk="opt-${key}" ${on ? "checked" : ""} ${num && !off ? "" : "disabled"}><span class="knob"
        aria-hidden="true"></span><span class="lb-sw-t">${!num ? "None found" : on ? "Bringing these" : "Skipping these"}</span></span>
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

  const strip = plan.changed.slice(0, STRIP).map((id) => byId.get(id)).filter(Boolean);
  const stripHtml = strip.length >= 4 ? `<div class="lb-strip" inert aria-hidden="true">${strip.map((m) => {
    const e = plan.entries[m.id];
    return poster(m, { badge: e.s === "watched" ? (e.r ? `★ ${e.r}` : "✓") : "Marked" });
  }).join("")}</div>` : "";

  const closeHtml = closeSection(lb, close);
  const missing = match.missing;
  const skipped = missing.length ? `. ${s(missing.length, "film")} ${missing.length === 1 ? "isn't" : "aren't"} here yet and will be skipped.` : ".";
  const missHtml = missingSection(lb, missing, catalogSize);

  const absent = ["watched", "ratings", "reviews", "watchlist"].filter((k) => !kinds.has(k) && !(k === "watched" && kinds.has("diary")));
  const readNames = data.used.map((u) => `${esc(u.name.split("/").pop())} (${n(u.rows)})`).join(", ");
  const notChosen = absent.length ? ` Not in what you chose: ${absent.map((k) => `${k}.csv`).join(", ")}.` : "";
  const filesLine = `Read ${readNames}.${notChosen}`;

  const mine = Object.keys(entries).length;
  const foot = `<div class="lb-foot-in">
      <button class="btn pri big" data-lb="go"
        data-fk="go" ${plan.nothing ? "disabled" : ""}>${plan.nothing ? "Nothing new to import" : plan.total ? `Import ${s(plan.total, "movie")}` : `Import ${s(c.reviews, "review")}`}</button>
      <button class="btn ghost" data-lb="again">Choose a different file</button>
    </div>`;

  return shell(lb, `
    <header class="lb-head">
      <p class="lb-kicker">Check it</p>
      <h2 id="lb-title">${found === total ? `All ${s(total, "movie")} found` : `Found ${n(found)} of your ${s(total, "movie")}`}</h2>
      <div class="lb-bar" role="img" aria-label="${pct}% matched"><i style="width:${pct}%"></i></div>
      <p class="lb-lede">${pct}% matched to MovieMarkey's catalog${skipped}</p>
    </header>
    <div class="lb-tiles">
      ${tile("watched", mWatched.length, "Watched", mRated ? `${n(mRated)} with your star rating` : "No ratings in this file", lb.opts.watched)}
      ${tile("watchlist", mWant, "Watchlist", "Goes on your Marked list", lb.opts.watchlist)}
      ${tile("reviews", mReviews, mReviews === 1 ? "Review" : "Reviews", "Your friends can read them", lb.opts.reviews && lb.opts.watched, !lb.opts.watched)}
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

export function savingView(lb) {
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

export function doneView(lb) {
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
      ${r.reviews < r.reviewsWanted ? `<p class="lb-err"
        role="alert">${ICONS.alert}<span>${n(r.reviews)} of ${n(r.reviewsWanted)} reviews saved before the connection dropped.
        Your movies and ratings are all in. Import the same file again to finish the reviews; nothing gets doubled.</span></p>` : ""}
      <p class="sub">${c.ratings >= 3
        ? "Markey just learned a lot about your taste. Your picks on Home and your Taste page are already using it."
        : "Rate a few of them and Markey's picks get sharper."}</p>
      <div class="btns center">
        <button class="btn pri big" data-lb="to" data-to="library" data-fk="to-library">See my Library</button>
        <button class="btn big" data-lb="to" data-to="taste">See my Taste</button>
      </div>
      <button class="link" data-lb="undo">Undo this import</button>
    </div>`);
}

