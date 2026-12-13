// v2: the screen you see when you're not signed in. Google, plus email once
// each is switched on (logic/sign-in.js, SIGN_IN_SWITCHES).
// Behind the card: a slow, tilted wall of real posters drifting like a game's title screen,
// and a showcase that flips through what MovieMarkey really does. All CSS, no libraries.
import { markey, ICONS } from "./dom.js";
import { signInOptions } from "./signin-options.js";

// Real TMDB poster files for famous movies in the built-in catalog. Written down here because
// the shared posters table can only be read once you're signed in. Your browser loads these
// small pictures from TMDB, which the Privacy Policy already says (TMDB row).
const WALL = [
  "/3bhkrj58Vtu7enYsRolD1fZdja1.jpg", "/vQWk5YBFWF4bZaofAbv0tShwBvQ.jpg", "/qJ2tW6WMUDux911r6m7haRef0WH.jpg",
  "/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg", "/yQvGrMoipbRoddT0ZR8tPoR7NfX.jpg", "/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg",
  "/jUo8cNmU400WtZiJss45HNXlQ2e.jpg", "/dXNAPwY7VrqMAo51EKhhCJfaGb5.jpg", "/lxM6kqilAdpdhqUl2biYp5frUxE.jpg",
  "/vfrQk5IPloGg1v9Rzbh2Eg3VGyM.jpg", "/vN5B5WgYscRGcQpVhHl6p9DDTP0.jpg", "/ulcAi4dKpAjHwYGS08vNyx9H6I9.jpg",
  "/uDO8zWDhfWwoFdKS4fzkUJt0Rf0.jpg", "/tFXcEccSQMf3lfhfXKSU9iRBpa3.jpg", "/7fn624j5lj3xTme2SgiLCeuedmO.jpg",
  "/oU7Oq2kFAAlGqbU4VoAE36g4hoI.jpg", "/uAR0AWqhQL1hQa69UDEbb2rE5Wx.jpg", "/uXDfjJbdP4ijW5hWSBrPrlKpxab.jpg",
  "/fai0rspsNeJCS69wHNjOdWxcI7P.jpg", "/9OkCLM73MIU2CrKZbqiT8Ln1wY2.jpg", "/gajva2L0rPYkEWjzgFlBXCAVBE5.jpg",
  "/u68AjlvlutfEIcpmbYpKcdi09ut.jpg", "/v1tRXZ4JtD2Iv6fjkPvT4GiwslV.jpg", "/iiZZdoQBEYBv6id8su7ImL0oCbD.jpg",
  "/6oom5QYQ2yQTMJIbnvbkBL9cHo6.jpg", "/eWdyYQreja6JGCzqHWXpWHDrrPo.jpg", "/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg",
  "/ceG9VzoRAVGwivFU403Wc3AHRys.jpg", "/uS9m8OBk1A8eM9I042bx8XXpqAq.jpg", "/sKCr78MXSLixwmZ8DyJLrpMsd15.jpg",
];
const COLS = 10; // phones show the first five
const img = (path, size = "w185") => `<img src="https://image.tmdb.org/t/p/${size}${path}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;

// Ten columns of five posters (some repeat, the browser fetches each picture once). Each column
// holds its posters twice so the drift loops with no seam.
function wall() {
  const cols = Array.from({ length: COLS }, (_, c) => [0, 1, 2, 3, 4].map((k) => WALL[(c * 3 + k * 7) % WALL.length]));
  return `<div class="si-bg" aria-hidden="true"><div class="si-wall">${cols
    .map((col) => `<div class="si-col">${col.map((p) => img(p)).join("")}${col.map((p) => img(p)).join("")}</div>`)
    .join("")}</div></div>`;
}

const STAR = (fill) => `<svg viewBox="0 0 24 24" width="22" height="22">${fill === "half" ? '<defs><clipPath id="si-h"><rect width="12" height="24"/></clipPath></defs>' : ""}<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="var(--line)"/>${fill ? `<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="var(--gold)"${fill === "half" ? ' clip-path="url(#si-h)"' : ""}/>` : ""}</svg>`;

// What MovieMarkey does, one slide each. Every line is something the site really does.
const SHOW = [
  { h: "Rate with half stars", p: "Score every movie you've seen and write a review that's yours.", v: () => `<div class="si-stars">${[1, 1, 1, 1, "half"].map(STAR).join("")}</div>` },
  { h: "Picks made from your taste", p: "For You works out what to watch next from your own ratings.", v: () => `<div class="si-trio">${[3, 4, 5].map((i) => img(WALL[i])).join("")}</div>` },
  { h: "Swipe through movies", p: "Like, nope or seen it. A few flicks and your list fills itself.", v: () => `<div class="si-swipe">${img(WALL[7])}<span class="si-no">${ICONS.nope}</span><span class="si-yes">${ICONS.like}</span></div>` },
  { h: "See your friends' taste", p: "A friend's review unlocks once you've watched it too. No spoilers.", v: () => `<div class="si-lock"><i></i><i></i><i></i>${ICONS.lock}</div>` },
  { h: "Earn badges, finish series", p: "Collect badges as you go and get a party when you finish a series.", v: () => `<div class="si-badge">${ICONS.trophy}</div>` },
];

function showcase() {
  return `<div class="si-show" style="--n:${SHOW.length}">
    <ul class="si-slides">${SHOW.map((s, i) => `<li class="si-slide" style="--i:${i}"><div class="si-vis" aria-hidden="true">${s.v()}</div><div><b>${s.h}</b><span>${s.p}</span></div></li>`).join("")}</ul>
    <div class="si-dots" aria-hidden="true">${SHOW.map((_, i) => `<i style="--i:${i}"></i>`).join("")}</div>
  </div>`;
}

// The sign-in choices and any error (ui/signin-options.js). Redrawn on their own (app.js) so
// the wall keeps drifting when you tap.
export function signInAction(ui) {
  return signInOptions(ui);
}

export function signInView(ui) {
  return `<section class="sec signin">
    ${wall()}
    <div class="signin-card">
      ${markey("happy", 72)}
      <h1>MovieMarkey</h1>
      <p class="si-slogan">True enthusiasts mark shit down.</p>
      <p class="sub">Track what you've watched, mark what you want to see, and swap picks with friends.</p>
      ${showcase()}
      <div class="si-act">${signInAction(ui)}</div>
      <p class="meta">Free. We keep your name, email, photo (if your sign-in has one) and your movies. No ads, no tracking.<br>
        By continuing you agree to the <a href="terms.html">Terms</a> and <a href="privacy.html">Privacy Policy</a>.</p>
    </div>
  </section>`;
}
