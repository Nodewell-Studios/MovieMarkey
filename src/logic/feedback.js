// Feedback (NOD-458): when to ask for it, and what a valid one looks like.
// The screen is ui/feedback.js; the database rules are supabase/migrations/0016_feedback.sql.
//
// When the site asks by itself: after real use, not on someone's first visit.
//   - at least MIN_MOVIES movies marked Watched or Marked, AND
//   - those marks made on at least MIN_DAYS different days (so a one-evening binge of
//     the quick start doesn't count: they've come back, so they have an opinion).
// It asks at most MAX_ASKS times ever. "Not now" waits SNOOZE_DAYS before the next ask;
// "Don't ask again" or sending one stops it for good. The Settings button works any time.
//
// If you do this: ask on the first visit
// Then this happens: people rate a site they haven't used yet, and the feedback is noise.

import { LIMITS } from "./limits.js";

export const MIN_MOVIES = 20;
const MIN_DAYS = 2;
export const SNOOZE_DAYS = 14;
export const MAX_ASKS = 2;
export const MAX_TEXT = LIMITS.message.max;
const DAY = 24 * 60 * 60 * 1000;

// How much someone has used MovieMarkey: marked movies, and on how many different days.
export function usage(entries = {}) {
  const days = new Set();
  let movies = 0;
  for (const e of Object.values(entries || {})) {
    if (!e || (e.s !== "watched" && e.s !== "want")) continue;
    movies++;
    if (Number.isFinite(e.at) && e.at > 0) {
      const d = new Date(e.at);
      days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`); // the person's own calendar day
    }
  }
  return { movies, days: days.size };
}

// The device's note of what happened before: { asks, snoozeUntil, never }.
export function cleanAskState(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    asks: Number.isInteger(r.asks) && r.asks >= 0 ? Math.min(r.asks, 99) : 0,
    snoozeUntil: Number.isFinite(r.snoozeUntil) && r.snoozeUntil > 0 ? r.snoozeUntil : 0,
    never: r.never === true,
  };
}

// Should the pop-up show by itself now?
export function shouldAsk(entries, askState, now = Date.now()) {
  const s = cleanAskState(askState);
  if (s.never || s.asks >= MAX_ASKS || now < s.snoozeUntil) return false;
  const u = usage(entries);
  return u.movies >= MIN_MOVIES && u.days >= MIN_DAYS;
}

// What each way of closing it does to the note.
export function afterAsk(askState, how, now = Date.now()) {
  const s = cleanAskState(askState);
  if (how === "never" || how === "sent") return { ...s, never: true };
  return { ...s, snoozeUntil: now + SNOOZE_DAYS * DAY }; // "Not now", ✕, Esc
}
export const countAsk = (askState) => {
  const s = cleanAskState(askState);
  return { ...s, asks: s.asks + 1 };
};

// A feedback that may be sent: whole stars 1 to 5, text trimmed and at most MAX_TEXT
// characters. Returns null when it can't be sent (no stars picked).
export function validFeedback({ stars, text } = {}) {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return null;
  const t = typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : "";
  return { stars, text: [...t].slice(0, MAX_TEXT).join("") };
}

export const STAR_WORDS = { 1: "Not great", 2: "Could be better", 3: "It's okay", 4: "Really good", 5: "Love it" };

// Contact us (NOD-468): a message to the team that isn't a star rating. Same table as
// feedback (migration 0021), told apart by its kind.
export const CONTACT_KINDS = { bug: "Bug", suggestion: "Suggestion", question: "Question", other: "Other" };
export const MIN_MESSAGE = 5;
// Returns { kind, text } or null when it can't be sent (unknown type, or too short to say anything).
export function validContact({ kind, text } = {}) {
  if (!Object.hasOwn(CONTACT_KINDS, kind)) return null;
  const t = typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : "";
  const cut = [...t].slice(0, MAX_TEXT).join("");
  return [...cut].length >= MIN_MESSAGE ? { kind, text: cut } : null;
}
