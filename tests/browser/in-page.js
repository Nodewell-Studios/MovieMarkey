// Functions that real-browser.test.js runs INSIDE the page (Playwright sends their text to the
// browser). So each one stands alone: it can't use anything from this file or from Node.

// Before the page's own code: a signed-in member with a Library and two friends, as a pretend
// database (the window.fakeDb shape tests/built-page.js explains), with the starter tips and the
// feedback card put away so nothing covers a button.
export function fakeWorld() {
  const DAY = 86400000;
  const t = Date.now();
  localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false }));
  localStorage.setItem("moviemarkey:feedback-ask", JSON.stringify({ never: true }));
  const seen = (r, days) => ({ s: "watched", r, at: t - days * DAY });
  const mine = {
    "the-godfather-1972": seen(5, 3), "heat-1995": seen(4, 9), "up-2009": seen(4.5, 15), "alien-1979": seen(5, 20), "get-out-2017": seen(5, 33),
    "toy-story-1995": seen(4, 40), "pulp-fiction-1994": seen(4.5, 52), "superbad-2007": seen(4, 60), "titanic-1997": seen(3, 75),
    "finding-nemo-2003": seen(4, 90), "the-dark-knight-2008": seen(5, 120), "nope-2022": { s: "marked", at: t - DAY },
  };
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, toured: true, friendTipDone: true, friends: ["u_sam", "u_ali"], entries: mine } },
      { id: "u_sam", data: { joinedAt: 1, friends: ["u_me"], entries: { "heat-1995": seen(4.5, 1), "nope-2022": seen(4, 2), "alien-1979": seen(5, 6) } } },
      { id: "u_ali", data: { joinedAt: 1, friends: ["u_me"], entries: { "up-2009": seen(5, 1), "titanic-1997": seen(2, 4) } } },
    ],
    "people/u_sam/reviews": [{ id: "heat-1995", data: { text: "The diner scene alone is worth it.", at: t - DAY } }],
    "people/u_ali/reviews": [{ id: "up-2009", data: { text: "The first ten minutes got me again.", at: t - DAY } }],
    "people/u_sam/sent": [{ id: "r1", data: { to: "u_me", movieId: "nope-2022", note: "You'll love it", at: t - DAY } }],
    movies: [],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { queueMicrotask(() => next(snap(rows[path] || []))); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const names = { u_me: "Titus M", u_sam: "Sam Rivera", u_ali: "Aliyah Burse" };
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: names[id] || "Someone", avatarUrl: "" }])) };
  window.fakeDb = { use: async (name) => ({ db: { collection, doc }, user }[name] ?? null) };
}

// True once the screen is whole (page.waitForFunction asks until it is). A screen is drawn in
// steps, so "the tab is there" isn't "the tab is done": no part may still be waiting for its
// frame (#view is aria-busy until the last one, ui/app/parts.js), the movie page's bottom rows
// must be in (no .sh-later spot left, ui/movie-page/sheet-later.js), and the fonts loaded.
//
// If you do this: wait until the page has been still for a fixed 300 ms
// Then this happens: on a slow machine one frame takes longer than that, and the checks
// measure a screen that's still being put up.
export function settled() {
  return !document.querySelector("#view[aria-busy], #sheet .sh-later") && document.fonts?.status !== "loading";
}

// settled(), and the movie page has stopped moving: every fade or slide inside #sheet that
// ends has ended. Only #sheet: Home's billboard keeps starting new fades behind it. It repeats
// settled()'s check because the browser runs each function on its own, without this file.
//
// If you do this: measure while the movie page is still fading in
// Then this happens: axe reads its half-see-through words as too faint, and the colour check
// fails now and then with no colour changed (main, Dec 16 2026, NOD-537).
export function sheetStill() {
  const ends = (a) => a.effect?.getComputedTiming().iterations !== Infinity;
  const moving = document.getAnimations().some((a) => a.playState === "running" && ends(a) && a.effect?.target?.closest?.("#sheet"));
  return !moving && !document.querySelector("#view[aria-busy], #sheet .sh-later") && document.fonts?.status !== "loading";
}

// The screen being looked at: Settings when its panel is open, else the movie page when one is
// open, else the whole page. (Each in-page function below repeats this line: see the top.)
//
// The kinds of control ("tag.class") on this screen that a 44 px finger can miss. For each
// control it asks the browser what a finger would hit to the left, right, above and below its
// middle, so an invisible widened area (::after) counts, but only when nothing clips it.
export function tapKinds() {
  const top = document.querySelector("#settings-panel") || (document.querySelector("#sheet")?.children.length ? document.querySelector("#sheet") : document.body);
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && Number(s.opacity) > 0.05; };
  const kinds = new Set();
  for (const el of top.querySelectorAll("a[href], button, [role=button], input:not([type=hidden]), select, textarea")) {
    if (!shown(el) || el.disabled || el.closest("[hidden], [inert], [aria-hidden=true]")) continue;
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const mine = (px, py) => { const hit = document.elementFromPoint(px, py); return Boolean(hit) && (hit === el || el.contains(hit) || hit.closest("label")?.control === el); };
    if (!mine(x, y)) continue; // something covers it right now (a sticky bar): not a size question
    const reach = (dx, dy) => { let d = 0; while (d < 30 && mine(x + dx * (d + 1), y + dy * (d + 1))) d++; return d; };
    const wide = reach(-1, 0) + reach(1, 0) + 1;
    const tall = reach(0, -1) + reach(0, 1) + 1;
    // Too small only when the control's own box AND the area that answers are both under 44 px.
    if ((box.width < 43.5 && wide < 44) || (box.height < 43.5 && tall < 44)) {
      const name = String(el.className).split(" ")[0] || `(in ${String(el.parentElement.className).split(" ")[0] || el.parentElement.tagName.toLowerCase()})`;
      kinds.add(`${el.tagName.toLowerCase()}.${name}`);
    }
  }
  return [...kinds].sort();
}

// The words of every button on the page whose words are wider than the button itself.
export function squeezedButtons() {
  const top = document.querySelector("#settings-panel") || (document.querySelector("#sheet")?.children.length ? document.querySelector("#sheet") : document.querySelector("#view"));
  const out = new Set();
  for (const el of top.querySelectorAll(".btn")) {
    const box = el.getBoundingClientRect();
    if (box.width > 0 && el.scrollWidth > el.clientWidth + 1) out.add((el.getAttribute("aria-label") || el.textContent).trim().replace(/\s+/g, " ").slice(0, 30));
  }
  return [...out].sort();
}

// The screen's main button (the one red button, STANDARDS Visual 3): its words and how far down
// the page it ends. null when the screen has none.
export function mainButton() {
  const top = document.querySelector("#settings-panel") || (document.querySelector("#sheet")?.children.length ? document.querySelector("#sheet") : document);
  const el = [...top.querySelectorAll(".btn.pri")].find((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!el) return null;
  return { words: el.textContent.trim().replace(/\s+/g, " ").slice(0, 30), bottom: Math.round(el.getBoundingClientRect().bottom + window.scrollY) };
}
