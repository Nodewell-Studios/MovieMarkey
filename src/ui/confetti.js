// Popcorn confetti for the big moments: a 5-star rating, finishing onboarding,
// becoming friends, a 90%+ taste match. Drawn on a canvas; removed when done.
// stars: true mixes in gold stars, for finishing a whole series (ui/series/series-party.js).
import { motionOff } from "./settings/prefs.js";
import { play } from "./sound.js";
import { GOLD, POPCORN } from "../data/palette.js";

let running = false;

export function popcorn({ x = window.innerWidth / 2, y = window.innerHeight * 0.6, count = 36, stars = false } = {}) {
  play("pop");
  if (motionOff() || running) return;
  running = true;
  const c = document.createElement("canvas");
  c.className = "confetti";
  c.setAttribute("aria-hidden", "true");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = window.innerWidth * dpr;
  c.height = window.innerHeight * dpr;
  document.body.append(c);
  let g = null;
  try {
    g = c.getContext("2d");
  } catch { /* no canvas support */ }
  if (!g) {
    // confetti is a nicety; skip it
    c.remove();
    running = false;
    return;
  }
  g.scale(dpr, dpr);

  const pieces = Array.from({ length: count }, () => ({
    x, y,
    vx: (Math.random() - 0.5) * 9,
    vy: -6 - Math.random() * 9,
    r: 5 + Math.random() * 6,
    spin: Math.random() * 6,
    turn: (Math.random() - 0.5) * 0.3,
    butter: Math.random() < 0.35, // some pieces are buttery yellow
    star: stars && Math.random() < 0.55,
  }));
  // The gold of the current theme, read once (canvas can't use CSS variables directly).
  const gold = getComputedStyle(document.documentElement).getPropertyValue("--gold").trim() || GOLD;

  // A five-pointed gold star.
  function star(p) {
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.spin);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? p.r * 0.5 : p.r * 1.3;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = gold;
    g.fill();
    g.restore();
  }

  // One popcorn piece: three overlapping puffs with a little shadow.
  function kernel(p) {
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.spin);
    const puffs = [[0, 0, 1], [p.r * 0.7, -p.r * 0.3, 0.8], [-p.r * 0.5, -p.r * 0.5, 0.75]];
    g.fillStyle = "rgba(120, 60, 20, 0.35)";
    for (const [px, py, s] of puffs) {
      g.beginPath();
      g.arc(px + 1, py + 1.5, p.r * s, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = p.butter ? POPCORN.butter : POPCORN.plain;
    for (const [px, py, s] of puffs) {
      g.beginPath();
      g.arc(px, py, p.r * s, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  const start = performance.now();
  function frame(now) {
    const t = now - start;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of pieces) {
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.spin += p.turn;
      if (p.star) star(p);
      else kernel(p);
    }
    if (t < 1600) requestAnimationFrame(frame);
    else {
      c.remove();
      running = false;
    }
  }
  requestAnimationFrame(frame);
}
