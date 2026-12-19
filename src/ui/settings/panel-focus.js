// Keyboard focus for the panels that open over the page: Settings, What we store, the
// taste starter and Customize. (An open movie looks after itself in ui/movie-page/sheet-events.js.)
//   opening   the keyboard's cursor moves into the panel
//   Tab       goes round inside the panel, not onto the page hidden behind it
//   closing   the cursor goes back to the button that opened it (the gear, for Settings)
//
// If you do this: take this file out
// Then this happens: someone using a keyboard or a screen reader opens Settings, presses
// Tab, and ends up on posters they can't see behind the panel. Closing it then drops
// them at the very top of the page.
const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

// The places Tab stops at inside a panel, in order.
export function tabStops(panel) {
  return [...panel.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest("[hidden]"));
}

// Puts a card's new HTML in, keeping the cursor where it was in the text box with id `boxId`
// (the feedback and Contact us cards redraw while you type).
export function redrawKeepingCaret(root, html, boxId) {
  const had = document.activeElement?.id === boxId;
  const caret = had ? document.activeElement.selectionStart : null;
  root.innerHTML = html;
  if (!had) return;
  const t = root.querySelector(`#${boxId}`);
  t?.focus();
  if (t && caret != null) t.setSelectionRange(caret, caret);
}

// Takes the feedback or Contact us card off the page and puts the keyboard's cursor back on the
// button that opened it (`cameFrom` is a selector for it), or on the gear if it can't be found.
// The caller sets its own `root` to null afterwards.
//
// If you do this: skip the focus step
// Then this happens: closing the card drops a keyboard user at the very top of the page.
export function removeCard(root, cameFrom) {
  root?.remove();
  document.body.classList.remove("fb-on");
  const back = cameFrom && document.querySelector(cameFrom);
  (back || document.querySelector(".gear"))?.focus?.({ preventScroll: true });
}

// Where Tab should go next, or null to let the browser do its usual thing.
export function nextStop(stops, at, back) {
  if (!stops.length) return null;
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!stops.includes(at)) return back ? last : first;
  if (back && at === first) return last;
  if (!back && at === last) return first;
  return null;
}

// A way to find the opening button again later. A redraw replaces every element, so the
// element itself can't be kept: its id, or what it does, can.
function describe(el) {
  const b = el?.closest?.("button, a, [tabindex]");
  if (!b || b.closest("#sheet")) return null;
  if (b.id) return `#${CSS.escape(b.id)}`;
  if (b.dataset.action) return `[data-action="${CSS.escape(b.dataset.action)}"]`;
  if (b.classList.contains("gear")) return ".gear";
  return null;
}

export function bindPanelFocus({ ui }) {
  const slot = document.getElementById("sheet");
  if (!slot) return;
  const panelEl = () => (ui.sheet ? null : slot.querySelector(".side, .sheet"));

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab") return;
    const panel = panelEl();
    if (!panel) return;
    const to = nextStop(tabStops(panel), document.activeElement, ev.shiftKey);
    if (to) {
      ev.preventDefault();
      to.focus();
    }
  });

  let wasOpen = false;
  let cameFrom = null;
  let lastPressed = null; // the last button pressed on the page behind
  document.addEventListener("click", (ev) => {
    const d = describe(ev.target);
    if (d) lastPressed = d;
  }, true);

  const afterDraw = () => {
    const panel = panelEl();
    const open = Boolean(panel);
    if (open && !wasOpen) {
      cameFrom = lastPressed;
      if (!panel.contains(document.activeElement)) (panel.querySelector(":is(.x,.btn-icon)[data-action='close']") || panel.querySelector(".x") || tabStops(panel)[0])?.focus({ preventScroll: true });
    }
    if (!open && wasOpen && !ui.sheet && !slot.firstElementChild) {
      const back = cameFrom && document.querySelector(cameFrom);
      if (back && (document.activeElement === document.body || !document.activeElement)) back.focus({ preventScroll: true });
      cameFrom = null;
    }
    wasOpen = open;
  };
  try {
    new MutationObserver(afterDraw).observe(slot, { childList: true });
  } catch { /* very old browser: skip */ }
}
