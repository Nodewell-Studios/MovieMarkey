// Every cap a person can hit, in one place, each with the plain words they see when they hit it
// (STANDARDS Code 5: no silent limits). tests/app/limits.test.js hits each one and reads its words.
//
// If you do this: write a new cap as a bare number somewhere else (.slice(0, 300), maxlength="300")
// Then this happens: the code checker refuses a bare number of 10 or more in .slice(0, n), and
// tests/app/limits.test.js refuses a bare maxlength. Add the cap here, with its words, and a line
// in tests/app/limits.test.js that hits it.
//
// If you do this: raise lists, listMovies, diaryMovies, replies, sentADay, pushDevices,
// review, sendNote, reply, nightNote, message or one of the database's caps here alone
// Then this happens: the database still refuses past its own number (migrations 0001, 0008,
// 0009, 0010, 0011, 0016, 0019, 0021 and 0023), so a save fails. Raise both, the database's
// through a new migration.
//
// If you do this: lower friends, excludePeople, excludeMovies or notInterested
// Then this happens: logic/validate.js reads only that many back, so anything past the new
// number quietly goes (past friends, the friendship itself is ended on the next save).
import { commas } from "./commas.js";

// A cap: the most allowed, and what the person reads when they reach it.
const cap = (max, says) => ({ max, says: says(commas(max), max) });
// A text box's cap: the box stops taking letters at `max` (maxlength), and these words show.
const box = (max, what) => cap(max, (n) => `${what} can be up to ${n} characters.`);

export const LIMITS = {
  // What you keep.
  library: cap(5000, (n) => `Your Library is full: it holds ${n} movies. Remove one to make room.`),
  lists: cap(100, (n) => `You can have up to ${n} lists. Delete one to make room.`),
  listMovies: cap(500, (n) => `This list is full: it holds ${n} movies.`),
  rewatches: cap(100, (n) => `That's ${n} rewatches of one movie, the most the diary holds.`),
  diaryMovies: cap(1000, (n) => `Your diary holds rewatches for up to ${n} movies. Remove an old rewatch to make room.`),
  replies: cap(100, (n) => `This chat is full: it holds ${n} replies.`),
  // Feedback notes and Contact us messages together (migration 0021).
  sentADay: cap(5, (n) => `That's ${n} sent today (notes and messages together), the most we take in a day. Try again tomorrow.`),
  pushDevices: cap(10, (n) => `Pop-ups are already on for ${n} devices, the most there can be. Turn them off on one you don't use.`),
  badges: cap(3, (n) => `All ${n} slots are full. Take one off first.`),
  // Who and what you keep in your record (logic/validate.js reads no more than these).
  friends: cap(200, (n) => `You can have up to ${n} friends, counting requests you've sent. Remove one to make room.`),
  excludePeople: cap(100, (n) => `You can exclude up to ${n} people. Take one off to make room.`),
  excludeMovies: cap(500, (n) => `You can exclude up to ${n} movies. Take one off to make room.`),
  notInterested: cap(1000, (n) => `Got it. Not interested keeps your newest ${n}, so the oldest one can show up again.`),
  nightGuests: cap(20, (n) => `You can invite up to ${n} friends.`),
  // Reviews are read for this many people at once: you, and friends up to one fewer.
  friendsRead: cap(30, (_, max) => `MovieMarkey reads reviews for up to ${commas(max - 1)} friends at once, so some of your friends' reviews won't show here.`),
  markAll: cap(25, (n) => `Mark all works for up to ${n} movies at a time, so mark these one by one.`),
  letterboxdFile: cap(40 * 1024 * 1024, () => "That file is far bigger than a Letterboxd export. Check it's the right one."),
  // The database's own most per person (migration 0023), far past everyday use: what its
  // refusal says (ROW_CAPS below names the table each one guards).
  reviewsKept: cap(5000, (n) => `You've written ${n} reviews, the most one account can keep. Delete an old one to make room.`),
  moviesSent: cap(2000, (n) => `You've sent ${n} movies to friends, the most one account can send.`),
  reactionsLeft: cap(5000, (n) => `You've left ${n} reactions, the most one account can keep. Take one back to make room.`),
  nightsPlanned: cap(200, (n) => `You have ${n} movie nights planned, the most there can be. Cancel one to make room.`),
  nightLines: cap(5000, (n) => `You've written ${n} lines in movie night chats, the most there can be. Delete one to make room.`),
  blocks: cap(1000, (n) => `You've blocked ${n} people, the most there can be. Unblock one to make room.`),
  // What you type: each text box with a cap carries data-cap="<its name here>".
  review: box(4000, "A review"),
  sendNote: box(280, "A note with a movie"),
  reply: box(280, "A reply"),
  nightNote: box(280, "A movie night's note"),
  nightChat: box(280, "A line in the night's chat"),
  listName: cap(60, (n) => `Keep the name to ${n} characters or fewer.`),
  bio: box(1000, "Your bio"),
  tagline: box(60, "Your line"),
  displayName: box(30, "Your name"),
  handle: box(30, "Your link"),
  shareCardName: box(20, "The name on the card"),
  message: box(1000, "A message"),
  firstName: box(40, "Your first name"),
  password: cap(72, (n) => `Use ${n} characters or fewer.`),
  search: box(80, "A search"),
  findName: box(60, "A name to find"),
};

// A table's most per person (migration 0023) refuses with 'row_limit' and the hint "At most
// <n> in <table>"; store/adapters/db-rows.js turns that into { code: "full", table }, and these
// are the words it shows. movies (no one adds movies from the site since PR 181) and
// friendships (LIMITS.friends stops you long before its 1,000) aren't reached, so have none.
//
// If you do this: add a row_limit trigger in a new migration and no line here
// Then this happens: hitting it says "That's the most there can be", not what's full.
// tests/database/migrations-sql.test.js reads every trigger and fails until the table has a line.
export const ROW_CAPS = { reviews: "reviewsKept", recs: "moviesSent", reactions: "reactionsLeft", movie_nights: "nightsPlanned",
  movie_night_comments: "nightLines", blocks: "blocks" };
export const fullSays = (table) => LIMITS[ROW_CAPS[table]]?.says ?? "That's the most there can be, so it wasn't saved.";

// How much of a list the site reads back. Nobody is refused, so these have no words: past
// them an old request you ignored, a sent movie you dismissed or an old line in a night's chat
// can show again (or, for the chat, drops off the top).
export const KEPT = { ignored: 500, seen: 2000, nightChat: 200 };

// The review counter turns red from here, a little before the box is full.
export const REVIEW_NEAR = LIMITS.review.max * 0.9;
