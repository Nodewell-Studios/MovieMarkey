// The shared wait helpers (STANDARDS Tests 9: a test waits for a thing, never for a time).
// This is the only test file allowed to touch timers; the code checker (eslint.config.js)
// refuses setTimeout and setInterval in every other test file, so every wait comes from here.
//
//   await until(() => doc.querySelector(".toast"), { what: "the toast" })   waits for a thing
//   await shown(doc, ".toast")                                              the same, for a selector
//   await gone(doc, ".sheet")                                               until it has left the page
//   await pause(50)                                                         a short beat, 100 ms at most
//   const clock = fakeClock(t); ... await clock.advance(700)               the store's own timers, in fake time
//
// If you do this: wait a fixed 300 ms for the app to finish something
// Then this happens: on GitHub's slower machines (coverage on: about 1.6x slower) the app isn't
// finished yet, and the test fails now and then although the site works. Wait for the thing.
//
// If you do this: raise pause()'s limit, or add another helper that waits a fixed time
// Then this happens: standards.test.js fails (it pins this file's helpers and the 100 ms limit).
export const PAUSE_LIMIT = 100;

// Kept from before any test turns on fake time (fakeClock below), so until() and pause()
// always run on the real clock.
const realTimeout = globalThis.setTimeout;
const realImmediate = globalThis.setImmediate;
const timer = (ms) => new Promise((resolve) => realTimeout(resolve, ms));
const turn = () => new Promise((resolve) => realImmediate(resolve));

// A short beat for the app's next turn (a frame, a saved promise). Never longer than 100 ms:
// anything that takes longer is a thing to wait for with until().
export function pause(ms) {
  if (!(ms >= 0 && ms <= PAUSE_LIMIT)) throw new Error(`pause(${ms}): a test waits for a thing, never for a time (at most ${PAUSE_LIMIT} ms; use until())`);
  return timer(ms);
}

// Checks every 10 ms until check() gives something truthy, and returns it. Fails with `what`
// in the message if it never does (10 s by default: a slow machine is slow, not broken).
export async function until(check, { timeout = 10000, what = "the thing this test waits for" } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(`waited ${timeout / 1000} s for ${what}, and it never happened`);
    await timer(10);
  }
}

// Waits for `sel` to be on the page and returns the element.
export const shown = (doc, sel, options = {}) => until(() => doc.querySelector(sel), { what: `${sel} on the page`, ...options });

// Waits until nothing on the page matches `sel` (a sheet that closes with a short animation).
export const gone = (doc, sel, options = {}) => until(() => !doc.querySelector(sel), { what: `${sel} to leave the page`, ...options });

// Fake time for code that waits on its own timers (the store saves 500 ms after the last tap,
// re-reads 150 ms after a live update). The test moves the clock on itself: nothing waits for
// real, and every run sees the timers fire in the same order. Node's own mock timers, so they
// stop when the test ends. Turn it on before the code under test starts its timers.
//
// If you do this: wait(700) for a save that happens 500 ms after a tap
// Then this happens: the test takes 0.7 s for real, and on a busy machine the save can still
// be on its way. advance(700) is instant and the save has always happened.
//
// For "nothing happens within N ms" on a real page: turn it on just before the step, advance
// past N, check, then stop() it. Timers the page set while it was on are dropped at stop(),
// so do this as the test's last step on that page.
export function fakeClock(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  return {
    stop: () => t.mock.timers.reset(),
    // Moves time on by ms, 10 ms at a time, letting the code's promises settle after each step.
    async advance(ms) {
      for (let done = 0; done < ms; done += 10) {
        await turn();
        t.mock.timers.tick(Math.min(10, ms - done));
      }
      await turn();
    },
  };
}

// A setTimeout to hand to a fake or to code a test runs by hand (the service worker in a vm, a
// slow pretend network). It runs on the test's clock: fake time once fakeClock() is on. It is
// for the code under test, never for the test itself to wait with.
export const timeoutForFakes = (fn, ms, ...args) => globalThis.setTimeout(fn, ms, ...args);
