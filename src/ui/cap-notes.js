// A text box that is full says so (STANDARDS Code 5: no silent limits). A box with a cap has
// maxlength and data-cap="<its name in logic/limits.js>"; once what's typed or pasted reaches the
// cap, a toast reads the cap's plain words, once, until there's room again.
//
// If you do this: give a text box a maxlength without data-cap
// Then this happens: at the cap the box just stops taking letters and nobody says why;
// tests/app/limits.test.js fails. Add the cap to LIMITS and data-cap="<its name>" to the box.
import { LIMITS } from "../logic/limits.js";

// The words for this box right now: its cap's words when it is full, "" otherwise.
function capWords(box) {
  const cap = LIMITS[box?.dataset?.cap];
  return cap && box.value.length >= cap.max ? cap.says : "";
}

export function bindCapNotes({ toast }) {
  const told = new WeakSet(); // boxes whose cap was already said, until they have room again
  document.addEventListener("input", (ev) => {
    const box = ev.target;
    if (!box?.dataset?.cap) return;
    const words = capWords(box);
    if (!words) told.delete(box);
    else if (!told.has(box)) {
      told.add(box);
      toast(words);
    }
  });
}
