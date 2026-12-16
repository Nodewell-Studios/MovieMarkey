// The Diary's taps and typing (the page is ui/views/diary.js, the rules logic/diary.js).
//   "Change day" / "Watched again"  open the form under that line (tap again to close it)
//   the form                        Save / Log rewatch, Cancel, Remove this rewatch, Esc to close
//   the find box and year menu      narrow the list; "Show more months" draws 12 more
// Every change goes through store.diaryEdit(), which says in plain words what went wrong.
import { diaryWatches, dayOf, dayWords } from "../logic/diary.js";
import { MONTHS_PAGE } from "./views/diary.js";

// "Remove this rewatch" in the form: the cursor goes back to the movie's newest line.
function removeRewatch(s, { store, render, toast, find, after }) {
  const e = s.edit;
  if (!e?.id) return;
  const w = find(e.key);
  const wrong = store.diaryEdit("remove", { movieId: e.movieId, id: e.id });
  if (wrong) {
    e.error = wrong;
    render();
    return;
  }
  toast(`Rewatch of ${w?.movie.title || "that movie"} removed`);
  s.edit = null;
  render();
  after(() => (document.querySelector(`[data-dy="again"][data-dy-key^="${CSS.escape(e.movieId)}:"]`) || document.querySelector(".dy-title"))?.focus?.());
}

export function bindDiary({ store, ui, render, toast, getCtx }) {
  const onDiary = () => ui.tab === "diary";
  const d = () => (ui.diary ||= { year: "", q: "", shown: MONTHS_PAGE, edit: null });
  // Runs after the next draw (render() draws on the next animation frame, in order).
  // After the redraw just asked for is all on the page: its draw ("mm-drawn"), then the last
  // of its pieces ("mm-landed": the Diary goes on the page over a few frames, ui/app/tab-parts.js).
  //
  // If you do this: wait two frames instead (it used to)
  // Then this happens: on a slow phone the frames pass before the draw does, and the cursor
  // is put in a box that isn't on the page yet, so it lands nowhere.
  const once = (name, fn) => document.addEventListener(name, fn, { once: true });
  const after = (fn) => once("mm-drawn", () => once("mm-landed", () => fn()));
  const focus = (sel) => after(() => document.querySelector(sel)?.focus());
  const find = (key) => {
    const ctx = getCtx();
    return diaryWatches(ctx.state.me.entries, ctx.state.me.diary, ctx.byId).find((w) => w.key === key);
  };

  function close(backTo) {
    const was = d().edit;
    d().edit = null;
    render();
    if (backTo !== false && was) focus(`[data-dy="${was.kind}"][data-dy-key="${CSS.escape(backTo || was.key)}"]`);
  }

  function open(kind, key) {
    const w = find(key);
    if (!w) return;
    const cur = d().edit;
    // The same button again closes it.
    if (cur && cur.key === key && cur.kind === kind) {
      close();
      return;
    }
    const today = dayOf(Date.now());
    d().edit = { key, kind, movieId: w.movieId, id: w.id, day: kind === "again" ? today : w.day || today, r: kind === "again" ? null : w.r, error: "" };
    render();
    focus("#dy-day");
  }

  function save(form) {
    const e = d().edit;
    if (!e) return;
    const day = form.querySelector("#dy-day")?.value || "";
    e.day = day;
    const w = find(e.key);
    let wrong;
    if (e.kind === "again") {
      wrong = store.diaryEdit("again", { movieId: e.movieId, day, r: e.r || null });
    } else {
      wrong = w && w.day === day ? "" : store.diaryEdit("day", { movieId: e.movieId, id: e.id, day });
      // Stars only show for a movie watched more than once (otherwise they're your rating, set on the movie).
      if (!wrong && w && w.of > 1 && (e.r || null) !== (w.r || null)) wrong = store.diaryEdit("stars", { movieId: e.movieId, id: e.id, r: e.r || null });
    }
    if (wrong) {
      e.error = wrong;
      render();
      focus("#dy-day");
      return;
    }
    const title = w?.movie.title || "That movie";
    toast(e.kind === "again" ? `Rewatch of ${title} logged for ${dayWords(day)}` : `Saved: ${title}, ${dayWords(day)}`);
    // The line may have moved to another month. Put the cursor back on it (or on the
    // movie's newest line, after a rewatch), so a keyboard user isn't thrown to the top.
    const back = e.kind === "again" ? null : e.key;
    d().edit = null;
    render();
    after(() => {
      const el = back ? document.querySelector(`[data-dy="day"][data-dy-key="${CSS.escape(back)}"]`)
        : document.querySelector(`[data-dy="again"][data-dy-key^="${CSS.escape(e.movieId)}:"]`);
      (el || document.querySelector(".dy-title"))?.focus?.();
    });
  }

  document.addEventListener("click", (ev) => {
    if (!onDiary()) return;
    const t = ev.target.closest("[data-dy],[data-dy-r]");
    if (!t) return;
    const s = d();
    if (t.dataset.dyR !== undefined) {
      if (!s.edit) return;
      const r = Number(t.dataset.dyR);
      s.edit.r = r > 0 ? r : null;
      s.edit.day = document.getElementById("dy-day")?.value ?? s.edit.day; // keep a day typed but not saved yet
      render();
      focus(r > 0 ? `[data-dy-r="${r}"]` : "[data-dy-r='0.5']");
      return;
    }
    const what = t.dataset.dy;
    if (what === "day" || what === "again") open(what, t.dataset.dyKey);
    else if (what === "cancel") close();
    else if (what === "remove") removeRewatch(s, { store, render, toast, find, after });
    else if (what === "more") {
      s.shown = (s.shown || MONTHS_PAGE) + MONTHS_PAGE;
      render();
    } else if (what === "clear") {
      s.q = "";
      s.year = "";
      s.shown = MONTHS_PAGE;
      render();
      focus("#dy-q");
    }
  });

  document.addEventListener("submit", (ev) => {
    const form = ev.target.closest?.("[data-dy-form]");
    if (!form || !onDiary()) return;
    ev.preventDefault();
    save(form);
  });

  document.addEventListener("input", (ev) => {
    if (!onDiary()) return;
    const s = d();
    if (ev.target.id === "dy-q") {
      s.q = ev.target.value;
      s.shown = MONTHS_PAGE;
      render();
    }
    else if (ev.target.id === "dy-day" && s.edit) s.edit.day = ev.target.value;
  });
  document.addEventListener("change", (ev) => {
    if (!onDiary() || ev.target.id !== "dy-year") return;
    d().year = ev.target.value;
    d().shown = MONTHS_PAGE;
    render();
  });

  // Esc closes the form (but a movie opened on top of the diary closes first).
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !onDiary() || !d().edit || ui.sheet || ui.settings || ui.privacy) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    close();
  }, true);
}
