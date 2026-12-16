// The Diary (#diary, opened from Library): every time you watched a movie, month by month,
// newest first, with rewatches as their own lines. The rules are logic/diary.js, the taps
// ui/diary-events.js, the look styles/diary.css (every class starts with .dy-).
//
// What you're looking at lives in ui.diary:
//   year   "" for every year, or "2026"
//   q      the find box
//   shown  how many months are drawn ("Show more months" adds 12)
//   edit   the open form: { key, kind: "day" | "again", movieId, id, day, r, error }
//
// If you do this: draw every month at once
// Then this happens: someone with 2,000 watches waits for 2,000 rows before the page opens.
// So it draws 12 months at a time, and the find box and year menu narrow it down.
import { esc, poster, starText, ICONS, emptyState } from "../dom.js";
import { diaryWatches, byMonth, diaryTotals, dayWords, weekday, ordinal, dayOf } from "../../logic/diary.js";

export const MONTHS_PAGE = 12;
const num = (n) => Number(n).toLocaleString("en-US");
const plural = (n, word, many = `${word}s`) => `${num(n)} ${n === 1 ? word : many}`;
const watches = (n) => plural(n, "watch", "watches");

// The same list for the same data: typing in the find box shouldn't redo the sorting.
let memo = null;
function watchesFor(ctx) {
  const { entries, diary } = ctx.state.me;
  if (memo && memo.entries === entries && memo.diary === diary && memo.byId === ctx.byId) return memo.list;
  const list = diaryWatches(entries, diary, ctx.byId);
  memo = { entries, diary, byId: ctx.byId, list };
  return list;
}

const diaryIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M11 8h5M11 12h5"/></svg>`;
// The way in, on the Library tab.
export const diaryLink = (cls = "btn") => `<a class="${cls} dy-link" href="#diary">${diaryIcon}<span>Diary</span></a>`;

// Stars you tap, for the form. Their own data-dy-r, so a tap here never changes your
// rating straight away (the main star buttons, data-rate, save the moment you tap).
function starPick(r, label) {
  let html = `<div class="stars dy-stars-in" role="group" aria-label="${esc(label)}">`;
  for (let i = 1; i <= 5; i++) {
    const fill = r >= i ? "full" : r >= i - 0.5 ? "half" : "";
    html += `<span class="star ${fill}">★
      <button type="button" data-dy-r="${i - 0.5}" aria-label="${i - 0.5} stars" aria-pressed="${r === i - 0.5}"></button>
      <button type="button" data-dy-r="${i}" aria-label="${i} ${i === 1 ? "star" : "stars"}" aria-pressed="${r === i}"></button>
    </span>`;
  }
  return `${html}${r ? `<button type="button" class="link dy-nostars" data-dy-r="0">No stars</button>` : ""}</div>`;
}

// The form under a line: change its day (and stars, once a movie has rewatches), or log a rewatch.
function editForm(ctx, w, edit) {
  const again = edit.kind === "again";
  const today = dayOf(Date.now());
  const many = w.of > 1;
  const title = esc(w.movie.title);
  const heading = again ? `Log a rewatch of ${title}` : w.first ? `When did you first watch ${title}?` : `Your ${ordinal(w.n)} watch of ${title}`;
  const starsNote = again
    ? "Stars for this watch. They become your rating for the movie, and your earlier watches keep theirs."
    : many ? "Stars for this watch only. Your newest watch's stars are your rating." : "";
  return `<li class="dy-edit" id="dy-edit">
    <form class="dy-form" data-dy-form aria-labelledby="dy-edit-h" novalidate>
      <h3 id="dy-edit-h" class="dy-edit-h">${heading}</h3>
      <div class="dy-fields">
        <label class="dy-field" for="dy-day"><span>Day you watched it</span>
          <input id="dy-day" type="date" required max="${today}" min="1888-01-01" value="${esc(edit.day || "")}" aria-describedby="dy-err"></label>
        ${again || many ? `<div class="dy-field"><span id="dy-stars-l">Stars</span>${starPick(edit.r || 0, again ? "Stars for this rewatch" : "Stars for this watch")}
          <p class="meta dy-hint">${starsNote}</p></div>` : ""}
      </div>
      <p class="dy-err" id="dy-err" role="alert">${edit.error ? esc(edit.error) : ""}</p>
      <div class="btns dy-form-btns">
        <button class="btn pri" type="submit">${again ? "Log rewatch" : "Save"}</button>
        <button class="btn ghost" type="button" data-dy="cancel">Cancel</button>
        ${!again && !w.first ? `<button class="btn ghost dy-remove" type="button" data-dy="remove">Remove this rewatch</button>` : ""}
      </div>
    </form>
  </li>`;
}

// One line: the day, the poster, the title, which watch it was, the stars, and its buttons.
function row(ctx, w, { showDay, edit, offline }) {
  const m = w.movie;
  const reviewed = w.first && ctx.state.myReviews[m.id];
  const open = edit?.key === w.key;
  const when = w.day ? dayWords(w.day) : "No day yet";
  const what = w.first ? (w.of > 1 ? "First watch" : "Watched") : `${ordinal(w.n)} watch`;
  const label = `${m.title}, ${what.toLowerCase()}, ${when}${w.r ? `, ${w.r} stars` : ""}`;
  const dis = offline ? " disabled" : "";
  const dayAsk = `${w.day ? "Change day" : "Set day"}: ${what === "Watched" ? "when you watched" : `your ${esc(what.toLowerCase())} of`} ${esc(m.title)}`;
  const meta = [m.year, m.director && m.director !== "Unknown" ? m.director : ""].filter(Boolean).map(esc).join(" · ");
  return `<li class="dy-row${w.first ? "" : " re"}${open ? " editing" : ""}" aria-label="${esc(label)}">
    <div class="dy-day${showDay ? "" : " same"}" aria-hidden="true">${w.day ? `<b>${Number(w.day.slice(8))}</b><span>${weekday(w.day)}</span>` : "<b>?</b>"}</div>
    ${poster(m, { size: "sm" })}
    <div class="dy-main">
      <b class="dy-t">${esc(m.title)}</b>
      <span class="meta dy-meta">${meta}</span>
      <span class="dy-tags">
        ${w.first ? (w.of > 1 ? `<span class="dy-tag">First watch</span>` : "") : `<span class="dy-tag re">${REWATCH}${ordinal(w.n)} watch</span>`}
        ${reviewed ? `<span class="dy-tag pen">${ICONS.pen}Reviewed</span>` : ""}
      </span>
    </div>
    <div class="dy-r">${w.r ? `<span class="dy-gold" aria-hidden="true">${starText(w.r)}</span><span class="sr">${w.r} stars</span>` : `<span class="meta">No stars</span>`}</div>
    <div class="dy-acts">
      <button class="btn sm ghost" data-dy="day" data-dy-key="${esc(w.key)}" aria-expanded="${open && edit.kind === "day"}"${dis}
        aria-label="${dayAsk}">${ICONS.pen}<span>${w.day ? "Change day" : "Set day"}</span></button>
      ${w.n === w.of ? `<button class="btn sm ghost" data-dy="again" data-dy-key="${esc(w.key)}" aria-expanded="${open && edit.kind === "again"}"${dis}
        aria-label="Watched again: log a rewatch of ${esc(m.title)}">${REWATCH}<span>Watched again</span></button>` : ""}
    </div>
  </li>${open ? editForm(ctx, w, edit) : ""}`;
}
const REWATCH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/></svg>`;

function rows(ctx, list, opts) {
  let lastDay = null;
  return list.map((w) => {
    const showDay = w.day !== lastDay;
    lastDay = w.day;
    return row(ctx, w, { ...opts, showDay });
  }).join("");
}

function loading() {
  return `<section class="sec dy" aria-busy="true"><h1 class="dy-title">Diary</h1>
    <p class="sr" role="status">Loading your diary…</p>
    <div class="dy-skel" aria-hidden="true">${"<i></i>".repeat(5)}</div></section>`;
}

export function diaryView(ctx) {
  const { state, ui } = ctx;
  if (state.mode === "loading") return loading();
  const d = (ui.diary ||= { year: "", q: "", shown: MONTHS_PAGE, edit: null });
  const offline = state.mode === "offline";
  const all = watchesFor(ctx);
  const totals = diaryTotals(all);
  const year = totals.years.includes(d.year) ? d.year : "";
  const q = (d.q || "").trim().toLowerCase();
  const list = all.filter((w) => (!year || w.day.startsWith(year)) && (!q || w.movie.title.toLowerCase().includes(q) || (w.movie.director || "").toLowerCase().includes(q)));
  const { months, undated } = byMonth(list);
  const shown = Math.max(MONTHS_PAGE, d.shown || MONTHS_PAGE);
  const page = months.slice(0, shown);
  const left = months.length - page.length;
  const narrowed = Boolean(year || q);

  const back = `<a class="st-back dy-back" href="#library">‹ Library</a>`;
  if (!all.length) {
    return `<section class="sec dy">${back}<h1 class="dy-title">Diary</h1>
      ${emptyState({ cls: "dy-empty", title: "Your diary fills itself", text: "Mark a movie <b>Watched</b> and it lands here, on the day you watched it. Seen one twice? Log the rewatch here too.",
        actions: `<a class="btn pri" href="#search">Find a movie</a><button class="btn" data-lb="open">Import from Letterboxd</button>` })}</section>`;
  }

  const tile = (value, label) => `<div class="dy-tile"><b>${num(value)}</b><span>${label}</span></div>`;
  const opts = { edit: d.edit, offline };
  return `<section class="sec dy">
    ${back}
    <header class="dy-head">
      <div><h1 class="dy-title">Diary</h1>
      <p class="meta dy-sub">Every movie you've watched, on the day you watched it. Rewatches too.</p></div>
      <div class="dy-tiles">
        ${tile(totals.watches, totals.watches === 1 ? "watch" : "watches")}
        ${tile(totals.rewatches, totals.rewatches === 1 ? "rewatch" : "rewatches")}
        ${tile(totals.thisYear, `in ${totals.year}`)}
      </div>
    </header>
    ${offline ? `<p class="dy-off" role="status">You're offline. Your diary is here to read, and changes can be made once you're back online.</p>` : ""}
    <div class="dy-tools">
      <label class="search small dy-find" for="dy-q"><span class="sr">Find a movie in your diary</span>
        <input id="dy-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Find in your diary: title or director" value="${esc(d.q || "")}"></label>
      ${totals.years.length > 1 ? `<label class="sr" for="dy-year">Show one year</label>
        <select id="dy-year"><option value="">Every year</option>${totals.years.map((y) => `<option value="${y}" ${y === year ? "selected" : ""}>${y}</option>`).join("")}</select>` : ""}
    </div>
    <p class="meta dy-count" role="status">${narrowed
      ? `${watches(list.length)} of ${num(all.length)}${list.length ? ` <button class="link" data-dy="clear">Clear</button>` : ""}`
      : `${plural(totals.movies, "movie")}, ${watches(totals.watches)}`}</p>
    ${!list.length ? emptyState({ cls: "dy-empty", title: q ? "No match" : `Nothing logged in ${esc(year)}`,
      text: q ? `Nothing in your diary matches <em>“${esc(d.q.trim())}”</em>${year ? ` in ${year}` : ""}.` : "",
      actions: `<button class="btn pri" data-dy="clear">Show every watch</button>` }) : ""}
    ${page.map((m) => `<section class="dy-month" aria-labelledby="dy-m-${m.key}">
      <h2 class="dy-mh" id="dy-m-${m.key}">${m.month} <span>${m.year}</span></h2>
      <p class="meta dy-mn">${plural(m.items.length, "movie")}${m.rewatches ? ` · ${plural(m.rewatches, "rewatch", "rewatches")}` : ""}</p>
      <ol class="dy-list">${rows(ctx, m.items, opts)}</ol>
    </section>`).join("")}
    ${left > 0 ? `<div class="btns center"><button class="btn"
      data-dy="more">Show ${Math.min(MONTHS_PAGE, left)} more month${Math.min(MONTHS_PAGE, left) === 1 ? "" : "s"} (${left} left)</button></div>` : ""}
    ${undated.length && (!left || narrowed) ? `<section class="dy-month" aria-labelledby="dy-m-none">
      <h2 class="dy-mh" id="dy-m-none">No day yet</h2>
      <p class="meta dy-mn">Watched, but the day wasn't saved. Set it and the movie moves to its month.</p>
      <ol class="dy-list">${rows(ctx, undated, opts)}</ol>
    </section>` : ""}
  </section>`;
}

// The Diary as a part (ui/app/parts.js): the page is one element, so it's one part. The app writes it
// in a step of its own, then puts it on the page a few pieces per frame, top first (NOD-517).
//
// If you do this: take it out of the `parts` list in ui/app/app.js
// Then this happens: the page still works, but it's built in one go again: a freeze of a
// quarter to a third of a second on an old iPhone when it opens.
export const diaryParts = (ctx) => [{ key: "page", html: diaryView(ctx) }];
