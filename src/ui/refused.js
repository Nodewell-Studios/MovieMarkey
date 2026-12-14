// What a toast says when the store refuses a change (store.setStatus, setRating... return false).
//
// If you do this: show one fixed message for every refusal (it used to say "read-only")
// Then this happens: someone with a full Library taps Mark it, nothing saves, and the page
// blames something else. STANDARDS 7.5: when a cap is hit, say so in plain words.
import { MAX_ENTRIES } from "../logic/validate.js";

export function refused(state) {
  if (state.mode === "loading") return "Still loading, try again in a second";
  if (Object.keys(state.me?.entries || {}).length >= MAX_ENTRIES) {
    return `Your Library is full: it holds ${MAX_ENTRIES.toLocaleString("en-US")} movies. Remove one to make room.`;
  }
  return "This page is read-only for you";
}
