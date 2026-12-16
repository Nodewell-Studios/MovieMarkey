// The marathon planner's own clicks and typing (NOD-431). Its buttons carry
// data-marathon="..." and its boxes data-marathon-field="...", which no other file looks
// for. Opening a movie uses the usual data-open (ui/events.js), so it isn't handled twice.
// No keyboard shortcuts here on purpose: a shortcut on document fires on every tab.
import { DEFAULT_BREAK, defaultStart, marathonMovies, planMarathon, planText, nightNote } from "../logic/marathon.js";
import { fromLocalInput, toLocalInput } from "../logic/friends/nights.js";
import { marathonChoice } from "./views/marathon.js";
import { motionOff } from "./settings/prefs.js";

// "#marathon/series/the-matrix" -> { kind: "series", id: "the-matrix" }; anything else -> null.
export function marathonFromHash(hash) {
  const [tab, kind, ...rest] = String(hash || "").replace(/^#/, "").split("/");
  if (tab !== "marathon" || !["series", "director", "marked"].includes(kind)) return null;
  let id = rest.join("/");
  try {
    id = decodeURIComponent(id);
  } catch { /* keep it as typed */ }
  return { kind, id };
}

export function bindMarathon({ ui, render, toast, getCtx }) {
  ui.marathon = { kind: "series", id: "", order: "release", start: defaultStart(), breakMins: DEFAULT_BREAK, skip: {} };
  const fromAddress = () => {
    const want = marathonFromHash(location.hash);
    if (want && (want.kind !== ui.marathon.kind || want.id !== ui.marathon.id)) Object.assign(ui.marathon, want, { skip: {}, order: "release" });
  };
  fromAddress();
  // Bound before app.js's own hashchange handler, so its draw already shows the right plan.
  window.addEventListener("hashchange", fromAddress);

  const plan = () => {
    const ctx = getCtx();
    const m = marathonChoice(ctx);
    const src = marathonMovies({ kind: m.kind, id: m.id, order: m.order, byId: ctx.byId, movies: ctx.allMovies, entries: ctx.state.me.entries });
    return src ? { src, plan: planMarathon({ movies: src.movies, start: m.start, breakMins: m.breakMins, skip: m.skip }), ctx } : null;
  };

  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest?.("[data-marathon]");
    if (!t) return;
    const m = ui.marathon;
    const d = t.dataset;
    if (d.marathon === "kind") {
      if (m.kind !== d.v) Object.assign(m, { kind: d.v, id: "", order: "release", skip: {} });
      render();
    }
    else if (d.marathon === "break") {
      m.breakMins = Number(d.v) || 0;
      render();
    }
    else if (d.marathon === "skip") {
      m.skip = { ...m.skip, [d.id]: true };
      render();
    }
    else if (d.marathon === "unskip-one") {
      const s = { ...m.skip };
      delete s[d.id];
      m.skip = s;
      render();
    }
    else if (d.marathon === "unskip") {
      m.skip = {};
      render();
    }
    else if (d.marathon === "skip-seen") {
      const p = plan();
      const entries = p?.ctx.state.me.entries || {};
      for (const x of p?.src.movies || []) if (entries[x.id]?.s === "watched") m.skip = { ...m.skip, [x.id]: true };
      render();
    } else if (d.marathon === "copy") {
      const p = plan();
      if (!p?.plan.count) return;
      try {
        await navigator.clipboard.writeText(planText(p.src.title, p.plan));
        toast("Schedule copied. Paste it anywhere.");
      }
      catch { toast("Your browser didn't let me copy it"); }
    } else if (d.marathon === "night") {
      // The button also has data-open, so ui/events.js opens the first movie; this fills in
      // its movie night planner with the marathon's start time and the schedule as the note.
      const p = plan();
      if (!p?.plan.count) return;
      const first = p.plan.slots[0];
      ui.night = { id: first.movie.id, when: toLocalInput(first.start), note: nightNote(p.src.title, p.plan), invite: [], saving: false, error: "" };
      render();
      setTimeout(() => document.getElementById("night-form")?.scrollIntoView?.({ block: "center", behavior: motionOff() ? "auto" : "smooth" }), 260);
    }
  });

  // The pickers and the start box.
  document.addEventListener("change", (ev) => {
    const key = ev.target.dataset?.marathonField;
    if (!key) return;
    const m = ui.marathon;
    if (key === "start") {
      const at = fromLocalInput(ev.target.value);
      if (Number.isFinite(at)) m.start = at;
    } else if (key === "id") Object.assign(m, { id: ev.target.value, order: "release", skip: {} });
    else if (key === "order") m.order = ev.target.value === "story" ? "story" : "release";
    render();
  });
}
