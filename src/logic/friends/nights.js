// Movie nights: the thinking behind the planner. No page code and nothing saved here.
// A night is { id, host, movieId, at (ms), note, invites: [{ person, reply }], comments: [...] }.
//   reply: "invited" (no answer yet) | "going" | "no" (can't make it)

import { LIMITS } from "../limits.js";

export const NIGHT_LASTS = 4 * 60 * 60 * 1000;       // a night stays on the list this long after it starts
export const NIGHT_KEPT = 24 * 60 * 60 * 1000;  // then it's erased once it's a day old (store/adapters/supabase.js)
export const MAX_GUESTS = LIMITS.nightGuests.max;
export const NOTE_MAX = LIMITS.nightNote.max;
export const COMMENT_MAX = LIMITS.nightChat.max;
const YEAR = 365 * 24 * 60 * 60 * 1000;

// Is this night over? (Started more than 4 hours ago.)
export const isOver = (night, now = Date.now()) => night.at + NIGHT_LASTS < now;

// The nights to show me: ones I host or am invited to that aren't over, soonest first.
// Each comes back with my part in it worked out.
//
// If you do this: show every night the page was handed, without the "am I in it?" check
// Then this happens: nothing leaks (the database only sends nights you're in), but a night
// you just left would hang around on screen until the next reload.
export function upcomingNights(nights, meId, now = Date.now()) {
  return (nights || [])
    .filter((n) => !isOver(n, now) && (n.host === meId || n.invites.some((i) => i.person === meId)))
    .map((n) => {
      const mine = n.invites.find((i) => i.person === meId);
      return {
        ...n,
        hosting: n.host === meId,
        myReply: mine ? mine.reply : null,
        going: n.invites.filter((i) => i.reply === "going").map((i) => i.person),
        cant: n.invites.filter((i) => i.reply === "no").map((i) => i.person),
        waiting: n.invites.filter((i) => i.reply === "invited").map((i) => i.person),
      };
    })
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

// How many invites are waiting for my answer (the number on the Friends tab).
export function waitingOnMe(nights, meId, now = Date.now()) {
  return upcomingNights(nights, meId, now).filter((n) => n.myReply === "invited").length;
}

// Checks a night before it's saved. Returns "" when it's fine, or what's wrong in plain words.
//   at       when it starts (ms)
//   invite   ids of the people to invite
//   friends  ids of my friends
export function checkNight({ at, invite, friends }, now = Date.now()) {
  if (!Number.isFinite(at)) return "Pick a day and a time.";
  if (at < now - 5 * 60 * 1000) return "That time has already passed. Pick a later one.";
  if (at > now + YEAR) return "That's more than a year away. Pick a closer day.";
  const list = [...new Set(invite || [])];
  if (!list.length) return "Pick at least one friend to invite.";
  if (list.length > MAX_GUESTS) return LIMITS.nightGuests.says;
  const mine = new Set(friends || []);
  if (!list.every((id) => mine.has(id))) return "You can only invite friends.";
  return "";
}

const pad = (n) => String(n).padStart(2, "0");
// A time the way a date-and-time box wants it: "2026-12-12T20:00", in this device's time zone.
export function toLocalInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// What the box starts on: the next 8 PM (tonight, or tomorrow if it's already past 7 PM).
export function defaultNightTime(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  d.setHours(20, 0, 0, 0);
  return toLocalInput(d.getTime());
}
// The box's text back to a time (ms), or NaN if it isn't one.
export function fromLocalInput(text) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(text)) ? new Date(text).getTime() : NaN;
}

// "Tonight · 8:00 PM", "Tomorrow · 7:30 PM", "Sat, Dec 12 · 8:00 PM". Shown in the viewer's
// own time zone, so friends far apart each see the right hour for them.
export function whenText(at, now = Date.now()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const dayStart = (ms) => {
    const x = new Date(ms);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
  const days = Math.round((dayStart(at) - dayStart(now)) / 86400000);
  const day = days === 0 ? (d.getHours() >= 17 ? "Tonight" : "Today")
    : days === 1 ? "Tomorrow"
    : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(days > 300 || days < 0 ? { year: "numeric" } : {}) });
  return `${day} · ${time}`;
}
