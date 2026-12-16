// Small visual effects used by taps (ui/events.js). Confetti is in ui/confetti.js,
// sounds in ui/sound.js. Everything here does nothing when animations are off.
import { motionOff } from "./settings/prefs.js";

// Markey hops in the header when you mark something.
export function hop() {
  const m = document.querySelector(".brand .markey");
  if (!m || motionOff()) return;
  m.classList.remove("hop");
  void m.getBoundingClientRect(); // restart the animation
  m.classList.add("hop");
}

// The middle of a tapped element, so confetti bursts from where you tapped.
export function center(el) {
  const r = el?.getBoundingClientRect?.();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : {};
}

// True if this moment was already celebrated on this device; marks it as celebrated.
export function celebrated(key) {
  try {
    const seen = JSON.parse(localStorage.getItem("moviemarkey:celebrated") || "[]");
    if (seen.includes(key)) return true;
    localStorage.setItem("moviemarkey:celebrated", JSON.stringify([...seen, key].slice(-200)));
  } catch { /* storage blocked: celebrate anyway */ }
  return false;
}
