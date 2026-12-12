// The marathon planner's own clicks and typing (NOD-431). Its buttons carry data-mt="...",
// which ui/events.js doesn't look for, so the two files never both act on one click.
// Opening a movie uses data-open like everywhere else (handled by events.js).
//
// Every choice is written into the page's address (logic/marathon.js writeHash), then the
// page redraws from the address. One source of truth: what you see is what the link says.
//
// If you do this: change the address with `location.hash = ...` on every tap
// Then this happens: each tap adds a step to the Back button, and leaving the planner
// takes twenty presses. history.replaceState swaps the address in place instead.
import { readHash, writeHash, defaultStart, defaultOut, fromStamp, planText, planIcs, nightNote, toStamp, slugOf, GAPS, PACES } from "../logic/marathon.js";
import { currentPlan, IDEAS_PAGE } from "./views/marathon.js";
import { CATALOG } from "../data/movies.js";

const fame = new Map(CATALOG.map((m, i) => [m.id, i]));

export function bindMarathon({ ui, render, toast, getCtx }) {
  const read = () => {
    const before = ui.marathon;
    ui.marathon = readHash(location.hash);
    // A plan with no start time in its address starts "soon". That moment is fixed once,
    // when the plan opens, so the times on screen don't creep forward as the page redraws.
    const opened = ui.marathon?.kind && (before?.kind !== ui.marathon.kind || before?.id !== ui.marathon.id);
    if (opened || !ui.marathonStart) ui.marathonStart = defaultStart(Date.now());
    return before;
  };
  read();
  ui.mtQ = "";
  ui.mtSize = "all";
  ui.mtShown = {};

  // Bound before app.js's own hashchange handler, so the draw that follows already knows
  // which plan the address names.
  window.addEventListener("hashchange", () => {
    const before = read();
    const now = ui.marathon;
    // The list and each plan are different pages: each opens at its top.
    if (now && (before?.kind !== now.kind || before?.id !== now.id)) window.scrollTo(0, 0);
  });

  // Swap the address for the plan with these choices, and redraw.
  function go(opts) {
    const at = ui.marathon;
    if (!at?.kind) return;
    const hash = writeHash(at.kind, at.id, opts);
    try { window.history.replaceState(window.history.state, "", hash); } catch { location.hash = hash; }
    ui.marathon = readHash(hash);
    render();
  }
  const set = (change) => go({ ...ui.marathon.opts, ...change });

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-mt]");
    if (!t) return;
    const d = t.dataset;
    // The list
    if (d.mt === "size") { ui.mtSize = d.v; ui.mtShown = {}; render(); return; }
    if (d.mt === "more") { ui.mtShown = { ...ui.mtShown, [d.v]: Math.max(IDEAS_PAGE, ui.mtShown?.[d.v] || 0) + IDEAS_PAGE * 2 }; render(); return; }
    if (d.mt === "clear") { ui.mtQ = ""; ui.mtSize = "all"; render(); return; }
    // One plan
    const cur = currentPlan(getCtx());
    if (!cur) return;
    if (d.mt === "set") {
      if (d.k === "gap" && GAPS.includes(Number(d.v))) set({ gap: Number(d.v) });
      else if (d.k === "per" && PACES.includes(Number(d.v))) set({ per: Number(d.v) });
      else if (d.k === "food") set({ food: d.v === "1" });
      else if (d.k === "order") set({ order: d.v });
    } else if (d.mt === "start" || (d.mt === "fix" && d.k === "start")) {
      if (Number.isFinite(Number(d.v))) set({ start: Number(d.v) });
    } else if (d.mt === "fix" && d.k === "per") {
      set({ per: Number(d.v) });
    } else if (d.mt === "toggle") {
      // Leave a movie out, or put it back. The first change writes the whole "left out"
      // list into the address, so the plan stops following your Watched list from then on.
      const out = new Set(cur.out);
      if (out.has(d.id)) out.delete(d.id); else out.add(d.id);
      set({ out: cur.source.ids.filter((id) => out.has(id)) });
    } else if (d.mt === "which") {
      set({ out: d.v === "new" ? cur.seen : [] });
    } else if (d.mt === "reset") {
      ui.marathonStart = defaultStart(Date.now());
      go({});
    } else if (d.mt === "copy") {
      copy(planText(cur.plan, cur.source.name));
    } else if (d.mt === "ics") {
      calendar(cur);
    } else if (d.mt === "night") {
      night(cur);
    }
  });

  // The start box. "change" fires once you've picked, not on every arrow press.
  document.addEventListener("change", (ev) => {
    if (ev.target.id !== "mt-start") return;
    const at = fromStamp(String(ev.target.value).slice(0, 16));
    if (Number.isFinite(at)) set({ start: at });
  });

  // The find box on the list.
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "mt-q") return;
    ui.mtQ = ev.target.value;
    render();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && ev.target.id === "mt-q" && ui.mtQ) { ev.stopPropagation(); ui.mtQ = ""; render(); }
  });

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("Schedule copied. Paste it anywhere."); }
    catch { toast("Couldn't copy here. Try Add to calendar instead."); }
  }

  // Hands the browser a small calendar file to download. It's made right here on the
  // device; nothing is sent anywhere.
  function calendar(cur) {
    try {
      const link = `${location.origin}${location.pathname}${writeHash(cur.source.kind, cur.source.id, { ...ui.marathon.opts, start: cur.opts.start })}`;
      const file = new Blob([planIcs(cur.plan, cur.source.name, { link })], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slugOf(cur.source.name) || "movie"}-marathon.ics`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast(`Calendar file saved: ${cur.plan.count} ${cur.plan.count === 1 ? "movie" : "movies"}. Open it to add them.`);
    } catch { toast("This browser couldn't make the calendar file. Copy the schedule instead."); }
  }

  // A marathon becomes a movie night: the first movie's page opens with the night planner
  // already filled in (the start time, and the line-up as the note). You still choose the
  // friends and press Save, so nothing is sent by this tap.
  function night(cur) {
    const first = cur.picked[0];
    if (!first) return;
    if (cur.plan.start < Date.now() - 5 * 60 * 1000) { toast("That start time has passed. Pick a later one first."); return; }
    ui.night = { id: first.id, when: toStamp(cur.plan.start), note: nightNote(cur.plan, cur.source.name), invite: [], saving: false, error: "" };
    ui.sheet = first.id;
    ui.justOpened = true;
    render();
    setTimeout(() => document.getElementById("night-form")?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 320);
  }
}

// Kept for the tests: what a brand new plan leaves out (see logic/marathon.js defaultOut).
export const usualOut = (source, entries) => defaultOut(source, { entries, fame });
