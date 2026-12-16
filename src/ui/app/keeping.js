// Redraws swap HTML on the page. These put back what a swap would lose: where the keyboard's
// cursor was, what was selected in a text box, and how far each row was scrolled sideways.
// ui/app/app.js uses them for every redraw; ui/app/parts.js for the parts of Home it changes.
// Redrawing replaces HTML, so keep the text box you're typing in, and scroll spots.
// Where the keyboard's cursor is, written down so it can be found again after a redraw
// (a redraw replaces every element). A button with no id is found by what it does: its
// data-... attributes, and which one of those it is on the page.
// If you do this: only remember buttons that have an id
// Then this happens: someone using the keyboard presses a chip or a sort button, the page
// redraws, and their cursor is thrown back to the very top of the page every time.
function focusMark(container, el) {
  if (!el || el === container || !container.contains(el) || el.id) return null;
  const attrs = [...el.attributes].filter((a) => a.name.startsWith("data-") || a.name === "href" || a.name === "name")
    .map((a) => `[${a.name}="${a.value.replace(/["\\]/g, "\\$&")}"]`).join("");
  if (!attrs) return null;
  const sel = el.tagName.toLowerCase() + attrs;
  try {
    return { sel, n: [...container.querySelectorAll(sel)].indexOf(el) };
  } catch {
    return null;
  }
}

export function replaceKeeping(container, html) {
  keeping(container, [container], () => {
    container.innerHTML = html;
  });
}
// Runs change() (which swaps HTML inside `container`) and puts things back afterwards.
// olds: the elements change() is about to replace or empty. Only a cursor that was inside
// one of them needs finding again, and only their rows' scroll spots are written down.
const SCROLLERS = ".row[id], .scroll[id], .side[id], .sheet";
export function keeping(container, olds, change) {
  const active = document.activeElement;
  const lost = olds.some((o) => o.contains(active));
  const focusId = lost ? active.id : null;
  const mark = lost ? focusMark(container, active) : null;
  const sel = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  // Only rows that are scrolled need writing down: a new row starts at 0 anyway.
  const scrolls = olds.flatMap((o) => [...o.querySelectorAll(SCROLLERS)]).filter((el) => el.scrollLeft || el.scrollTop).map((el) => [el, el.id, el.scrollLeft, el.scrollTop]);
  change();
  for (const [was, id, left, top] of scrolls) {
    if (was.isConnected && was.scrollLeft === left && was.scrollTop === top) continue; // the row itself stayed on the page (ui/app/parts.js), scroll and all
    const el = id ? document.getElementById(id) : container.querySelector(".sheet");
    if (el) {
      el.scrollLeft = left;
      el.scrollTop = top;
    }
  }
  const el = focusId && document.getElementById(focusId);
  if (el) {
    el.focus({ preventScroll: true });
    if (sel) try {
      el.setSelectionRange(sel[0], sel[1]);
    } catch { /* not a text field */ }
  } else if (mark && mark.n >= 0) {
    try {
      container.querySelectorAll(mark.sel)[mark.n]?.focus({ preventScroll: true });
    } catch { /* an odd attribute: skip */ }
  }
}
