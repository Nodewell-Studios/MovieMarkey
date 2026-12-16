// Doing long work in short steps (NOD-516), so an old phone can scroll and show a tap in
// between. The rule for all of it: the steps only get things ready early. They never decide
// what's drawn, so skipping them (the tests do: see ui/later-rows.js canWait) changes nothing
// but how long one stretch of work takes.
import { canWait } from "../later-rows.js";

// Think first, then draw. When saved data changed, everything the screens read is worked out
// in short steps (ui/derive.js thinkSteps), one step per turn. Then the draw finds it all
// ready and only has to draw.
//
//   steps  functions that each answer 0 = nothing to do, 1 = did its work, 2 = did a slice, call me again
//   rev    () => a number that changes when saved data changes (the steps start over then)
//   go     () => false once the tabs aren't being drawn any more (signed out): stop thinking
//   then   called when the thinking is done: the draw
//
// If you do this: go straight to the draw (call then() without the steps)
// Then this happens: nothing breaks, the draw works everything out itself. But it does it in
// one go, which froze an iPhone 8 for 1.5 s when Home opened and 0.8 s after each Mark it.
const MOST_TURNS = 60; // data that keeps changing can't hold the draw back for ever
export function thinkFirst({ steps, rev, go, then }) {
  let at = 0;
  let seen = rev();
  let turns = 0;
  const turn = () => {
    try {
      if (rev() !== seen) {
        // new data arrived meanwhile: check the steps again from the top
        seen = rev();
        at = 0;
      }
      while (go() && at < steps.length && turns < MOST_TURNS) {
        const did = steps[at]();
        if (did !== 2) at += 1;
        if (did) {
          turns += 1;
          setTimeout(turn, 0);
          return;
        }
      }
    } catch (e) { console.error(e); } // the draw meets the same problem and shows its "tripped over something" page
    then();
  };
  setTimeout(turn, 0);
}

// Does work(from, to) over 0..count, `size` at a time with a breather in between.
// If you do this: do all of it in one go (work(0, count))
// Then this happens: same result, but ~10,000 movies in one go is a third of a second in
// which an old iPhone can't scroll or take a tap.
export function inSlices(count, size, work, from = 0) {
  if (!canWait()) {
    work(0, count);
    return;
  }
  work(from, Math.min(count, from + size));
  if (from + size < count) setTimeout(() => inSlices(count, size, work, from + size), 0);
}
