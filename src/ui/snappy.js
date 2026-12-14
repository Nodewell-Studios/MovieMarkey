// Snappy taps: a tapped Watched, Mark it, star or quick-start button lights up straight away,
// before the rest of the page redraws around it.
//
// How: the tap changes the saved data as usual (store.js shows it at once and saves in the
// background). lightUp() then lights the button you touched, and asks app.js to let the
// screen show that first. The full redraw follows a frame later and draws the same thing.
//
// If you do this: light the button up before the store said yes
// Then this happens: a refused tap ("Still loading") leaves a lit button for something that
// didn't happen. Only call lightUp() after the change went through.
//
// If you do this: skip paintFirst()
// Then this happens: the lit button and the full redraw land in the same frame, so on a slow
// phone the button still waits for the whole redraw before it changes.
let first = false;
export const takePaintFirst = () => {
  const f = first;
  first = false;
  return f;
};

export function lightUp(el) {
  if (!el?.isConnected) return;
  first = true;
  const rate = el.dataset.rate;
  if (rate !== undefined) {
    const v = Number(rate);
    el.closest(".stars")?.querySelectorAll(".star").forEach((s, i) => {
      s.classList.toggle("full", v >= i + 1);
      s.classList.toggle("half", v === i + 0.5);
    });
    return;
  }
  el.classList.add("snap-on");
}
