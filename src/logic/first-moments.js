// First moments: your first Watched, first rating, first Mark, first friend, first review.
// Each one already earns a badge (logic/achievements.js). This file adds the one thing the
// badge toast was missing: what that first step just unlocked, so the next step is obvious.
// Math and words only: nothing is saved.
//
// If you do this: add a line here for a badge that isn't a "first" (say "watched-50")
// Then this happens: nothing breaks, but the toast gets long for a moment that needs no
// directions. Keep this list to the very first of each kind.
export const FIRST_NEXT = {
  "rated-1": "Every rating sharpens your picks.",
  "watched-1": "Give it stars so Markey learns your taste.",
  "marked-1": "It's saved in your Library.",
  "friends-1": "Tap their picture to see how your taste matches.",
  "reviews-1": "Friends can read it once they've watched that movie too.",
};
// When two firsts land in one tap (the quick start marks Watched and rates at once), the
// one higher in this list is the one that speaks.
const ORDER = ["friends-1", "rated-1", "watched-1", "reviews-1", "marked-1"];

// The toast for badges earned just now. fresh: [{ id, name }], easiest first.
// Returns { text, first }: first is true when one of them is a first moment.
export function unlockToast(fresh) {
  if (!fresh?.length) return { text: "", first: false };
  const firstId = ORDER.find((id) => fresh.some((a) => a.id === id));
  const star = firstId ? fresh.find((a) => a.id === firstId) : fresh[fresh.length - 1];
  const head = fresh.length === 1 ? `Badge unlocked: ${star.name}` : `${fresh.length} badges unlocked, including ${star.name}`;
  return { text: firstId ? `${head}. ${FIRST_NEXT[firstId]}` : head, first: Boolean(firstId) };
}
