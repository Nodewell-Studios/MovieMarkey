// Sound effects, made in code with the Web Audio API: no sound files, nothing to license.
// Browsers only allow sound after a tap, so every sound here is played from a tap.
//
// If you do this: call play() outside a tap (on page load, from a timer)
// Then this happens: the browser blocks it silently. That's fine, but it won't play.
import { getPrefs } from "./settings/prefs.js";

let ctx = null;
function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

// The sound maker is slow to switch on the first time (about 50 ms on an old iPhone). It's
// switched on the moment a finger first touches the screen, just before that tap counts.
//
// If you do this: leave this out
// Then this happens: the first tap of a visit (often: opening a movie) waits for it, in the
// same step as the tap's own work.
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => {
    const p = getPrefs();
    if (!p.muted && p.volume > 0) audio();
  }, { once: true, capture: true, passive: true });
}

// One short tone. type: sine | triangle | square | sawtooth
function tone(a, { freq, to = freq, start = 0, dur = 0.08, type = "sine", gain = 1 }) {
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * getPrefs().volume, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// A burst of filtered noise (for the whoosh and the pops).
function noise(a, { start = 0, dur = 0.2, from = 400, to = 2400, gain = 0.5, q = 1 }) {
  const t = a.currentTime + start;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain * getPrefs().volume, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}

const SOUNDS = {
  click: (a) => tone(a, { freq: 1400, to: 900, dur: 0.035, type: "triangle", gain: 0.25 }),
  mark: (a) => {
    tone(a, { freq: 520, to: 780, dur: 0.09, type: "triangle", gain: 0.5 });
    tone(a, { freq: 1040, dur: 0.07, start: 0.07, gain: 0.3 });
  },
  star: (a) => tone(a, { freq: 880, to: 1320, dur: 0.06, type: "sine", gain: 0.35 }),
  chime: (a) => [523, 659, 784, 1047].forEach((f, i) => tone(a, { freq: f, dur: 0.35, start: i * 0.07, gain: 0.45 })),
  whoosh: (a) => noise(a, { dur: 0.22, from: 300, to: 2600, gain: 0.35, q: 0.7 }),
  pop: (a) => {
    for (let i = 0; i < 7; i++) noise(a, { start: i * 0.045 + Math.random() * 0.03, dur: 0.05, from: 1800, to: 900, gain: 0.7, q: 3 });
  },
};

export function play(name) {
  const p = getPrefs();
  if (p.muted || p.volume <= 0 || !Object.hasOwn(SOUNDS, name)) return;
  const a = audio();
  if (!a) return;
  try {
    SOUNDS[name](a);
  } catch { /* sound is a nicety; never break a tap */ }
}
