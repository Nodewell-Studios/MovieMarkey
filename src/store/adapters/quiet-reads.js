// Re-reading without live updates: the tables kept out of them (0028) are re-read when the tab
// comes back and every 60 seconds, paused once nobody has touched the page for 5 minutes.
// live() is the other way: a query re-read whenever one of its live tables changes.
// Tables that are NOT in live updates (migration 0028). Supabase sends a deleted row's
// key to every listener without checking the database rules (the row is already gone),
// and these tables' keys say who did what: who unfriended whom, whose review went, who
// left a movie night. So the page re-reads them instead: when the tab comes back into
// view, and every 60 seconds while it's open.
//
// If you do this: put one of these tables back in live updates (supabase_realtime)
// Then this happens: anyone signed in can watch other people's unfriends and deletions.
export const QUIET_TABLES = ["friendships", "reviews", "reactions", "movie_night_invites", "list_movies"];
export const QUIET_EVERY_MS = 60_000;
export const QUIET_GAP_MS = 15_000; // tab switches closer together than this don't re-read again
const quietReads = new Set();
let quietTimer = null;
let quietAt = 0;
function rereadQuiet(now = Date.now()) {
  if (globalThis.document?.visibilityState === "hidden") return; // nobody's looking: skip
  // Flicking between tabs fires focus and visibilitychange over and over. One re-read per
  // 15 seconds is plenty; the 60-second tick still runs on time.
  //
  // If you do this: drop the gap
  // Then this happens: every flick re-downloads friends, reviews and lists (cold review M4).
  if (now - quietAt < QUIET_GAP_MS) return;
  quietAt = now;
  for (const refresh of quietReads) refresh();
}
// A page left open with nobody touching it (a laptop on the desk, a phone left on the app)
// stops the every-minute re-read after 5 minutes. The first tap, key or scroll afterwards
// re-reads at once, so nothing looks stale to anyone actually using it (NOD-511).
//
// If you do this: keep ticking while nobody's there
// Then this happens: one tab left open overnight makes ~700 reads and downloads every
// friend's records again and again, eating the free plan's 5 GB a month for nobody.
export const IDLE_MS = 5 * 60_000;
let lastActive = Date.now();
let dozing = false;
export function quietTick(now = Date.now()) {
  if (now - lastActive > IDLE_MS) {
    dozing = true;
    return;
  }
  rereadQuiet(now);
}
export function quietActive(now = Date.now()) {
  lastActive = now;
  if (!dozing) return;
  dozing = false;
  rereadQuiet(now);
}
function startQuiet() {
  if (quietTimer) return;
  quietTimer = setInterval(quietTick, QUIET_EVERY_MS);
  quietTimer.unref?.(); // in tests (Node), don't keep the process alive
  const back = () => {
    // coming back to the tab
    lastActive = Date.now();
    dozing = false;
    rereadQuiet();
  };
  globalThis.document?.addEventListener?.("visibilitychange", back);
  globalThis.addEventListener?.("focus", back);
  const woke = () => quietActive();
  for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
    globalThis.addEventListener?.(type, woke, { passive: true, capture: true });
  }
}

// Re-reads a query whenever one of its tables changes (realtime), and once now.
// Quiet tables get no live listener; they're re-read on focus and every 60 s instead.
export function live(supabase, name, tables, filter, read) {
  let timer = null;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(read, 150);
  };
  read();
  for (const table of [].concat(tables)) {
    if (QUIET_TABLES.includes(table)) {
      quietReads.add(refresh);
      startQuiet();
      continue;
    }
    const opts = { event: "*", schema: "public", table, ...(filter ? { filter } : {}) };
    supabase.channel(`${name}:${table}`).on("postgres_changes", opts, refresh).subscribe();
  }
  return refresh;
}

// Re-read `refresh` on the quiet schedule too (on focus, and every minute while someone's there).
export function rereadOften(refresh) {
  quietReads.add(refresh);
  startQuiet();
}
