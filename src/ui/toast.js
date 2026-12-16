// The gold pill at the bottom ("Saved", "Marked it!"), and the same words for screen readers.
import { toastTime } from "./app/chrome.js";

let toastTimer;
// The gold pill is for eyes. A screen reader hears the same words from #say, a box that is
// always on the page but invisible.
// If you do this: put role="status" back on #toast and drop #say
// Then this happens: #toast is hidden between messages, and screen readers often skip a
// message that arrives in a box at the same moment the box appears. "Saved" goes unheard.
let sayTimer;
// kind "win": a first moment (your first Watched, rating, Mark or friend). Same toast, with a
// gold edge and one quick pop, so it reads as a reward and not as a plain "saved" note.
export function toast(text, kind = "") {
  const t = document.querySelector("#toast");
  t.textContent = text;
  t.className = kind === "win" ? "toast-win" : "";
  t.hidden = false;
  const say = document.querySelector("#say");
  if (say) {
    say.textContent = ""; // emptied first, so the same message twice in a row is read twice
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      say.textContent = text;
    }, 60);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, toastTime(text)); // longer messages stay up longer
}
