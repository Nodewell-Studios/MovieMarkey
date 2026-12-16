// The Stats page's own taps (the page is ui/views/stats.js):
//   the "All time / 2026 / 2025" buttons, the Movies / Hours switch on the month chart,
//   and the small label that shows when you point at (or tap, or Tab to) part of a chart.
// What you pick lives in ui.stats until you close the page. Nothing is saved.

// The label is ONE element reused for every chart, kept outside #view so a redraw of the
// page doesn't throw it away mid-hover.
let tipEl = null;
function tipBox() {
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.id = "st-tip";
    tipEl.className = "st-tip";
    tipEl.setAttribute("role", "status");
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
  }
  return tipEl;
}
function showTip(target) {
  const box = tipBox();
  box.textContent = target.dataset.tip; // textContent: the words are shown as words, never run as HTML
  box.hidden = false;
  const r = target.getBoundingClientRect();
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  // Above the mark; below it when there's no room above (under the header).
  const top = r.top - h - 8 < 70 ? r.bottom + 8 : r.top - h - 8;
  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(top)}px`;
}
function hideTip() {
  if (tipEl) tipEl.hidden = true;
}

export function bindStats({ ui, render }) {
  const onStats = () => ui.tab === "stats";
  const state = () => (ui.stats ||= { year: null, unit: "count" });

  // The calendar is wider than a phone, so it scrolls sideways. Every redraw rebuilds the
  // page, which would throw it back to the left edge, so after each draw it is put back:
  // where you left it, or (the first time) at the newest weeks on the right when it shows
  // the last 12 months. A single year starts at January.
  let calAt = null; // { year, left }: where you scrolled the calendar to
  const settleCalendar = () => {
    const cal = document.getElementById("st-cal");
    if (!cal) return;
    const year = state().year;
    cal.scrollLeft = calAt && calAt.year === year ? calAt.left : year == null ? cal.scrollWidth : 0;
  };
  document.addEventListener("scroll", (ev) => {
    if (ev.target?.id === "st-cal") calAt = { year: state().year, left: ev.target.scrollLeft };
  }, { capture: true, passive: true });
  try {
    const view = document.getElementById("view");
    if (view) new MutationObserver(() => {
      if (onStats()) settleCalendar();
    }).observe(view, { childList: true });
  } catch { /* very old browser: the calendar just starts at its left edge */ }
  // Stats goes on the page over a few frames (ui/app/parts.js), and the calendar isn't in the
  // first one: "mm-landed" says the whole page is there (ui/app/tab-parts.js).
  document.addEventListener("mm-landed", () => {
    if (onStats()) settleCalendar();
  });

  document.addEventListener("click", (ev) => {
    if (!onStats()) return;
    const t = ev.target.closest("[data-st-year],[data-st-unit],[data-tip]");
    if (!t) {
      hideTip();
      return;
    }
    if (t.dataset.stYear !== undefined) {
      state().year = t.dataset.stYear === "all" ? null : Number(t.dataset.stYear);
      calAt = null;
      hideTip();
      render();
      return;
    }
    if (t.dataset.stUnit !== undefined) {
      state().unit = t.dataset.stUnit === "hours" ? "hours" : "count";
      render();
      return;
    }
    showTip(t); // phones have no hover: a tap shows the label
  });

  document.addEventListener("mouseover", (ev) => {
    if (!onStats()) return;
    const t = ev.target.closest?.("[data-tip]");
    if (t) showTip(t);
    else hideTip();
  });
  document.addEventListener("focusin", (ev) => {
    if (!onStats()) return;
    const t = ev.target.closest?.("[data-tip]");
    if (t) showTip(t);
    else hideTip();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") hideTip();
  });
  window.addEventListener("scroll", hideTip, { passive: true });
  window.addEventListener("hashchange", hideTip);
}
