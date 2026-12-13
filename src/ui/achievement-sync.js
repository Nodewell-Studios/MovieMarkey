// Saves achievements as you earn them, and celebrates each new one.
// Runs after every draw. Earned badges are kept in your record (people.doc.badges), so they
// stay even if a number later drops (unmarking a movie) and friends can see them.
//
// If you do this: celebrate everything the first time this runs for someone
// Then this happens: an existing member gets dozens of toasts at once for things they did
// weeks ago. So the first check saves what's already earned quietly (badgesSince marks it).
import { newlyEarned } from "../logic/achievements.js";
import { unlockToast } from "../logic/first-moments.js";
import { popcorn } from "./confetti.js";
import { play } from "./sound.js";
import { motionOff } from "./prefs.js";
import { seriesParty } from "./series-party.js";
import { lastWatchedAt } from "../logic/series-badges.js";

// A series only gets its party if you finished it just now.
//
// If you do this: party for every newly earned series badge
// Then this happens: the day series badges ship, someone who finished 12 series last year
// gets 12 parties at once on their next visit. Old ones are saved quietly instead.
const PARTY_WINDOW = 30 * 60 * 1000;

let pending = false;

export function checkAchievements({ store, ctx, toast }) {
  const state = store.state;
  if (pending || (state.mode !== "shared" && state.mode !== "local") || !state.canWrite) return;
  const fresh = newlyEarned(ctx.achievements, state.me.badges);
  const firstTime = !state.me.badgesSince;
  if (!fresh.length && !firstTime) return;
  const now = Date.now();
  const badges = { ...state.me.badges };
  for (const a of fresh) badges[a.id] = now;
  // After this draw: saving redraws the page, and a draw shouldn't start another one.
  pending = true;
  queueMicrotask(() => {
    pending = false;
    if (store.patchMe({ badges, badgesSince: state.me.badgesSince || now }) === false || firstTime || !fresh.length) return;
    // Finishing a series is the big one: a WATCHED SERIES moment instead of a toast
    // (ui/series-party.js). Any other badges earned at the same time still get the toast.
    const series = fresh.filter((a) => a.group === "series" && now - lastWatchedAt(a.series, state.me.entries) < PARTY_WINDOW);
    const rest = fresh.filter((a) => a.group !== "series");
    if (series.length) seriesParty(series);
    if (!rest.length) return;
    // A first (first Watched, rating, Mark, friend) also says what it just unlocked
    // (logic/first-moments.js), and its toast gets the gold-edged "win" look.
    const say = unlockToast(rest);
    toast(say.text, say.first ? "win" : "");
    if (series.length) return; // the series moment already has its own sound and confetti
    play("mark");
    if (!motionOff()) popcorn();
  });
}
