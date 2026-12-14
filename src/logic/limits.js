// Every cap a person can hit, in one place, each with the plain words they see when they hit it
// (STANDARDS Code 5: no silent limits). tests/limits.test.js hits each one and reads its words.
//
// If you do this: write a new cap as a bare number somewhere else (.slice(0, 300), maxlength="300")
// Then this happens: the code checker refuses a bare number of 10 or more in .slice(0, n), and
// tests/limits.test.js refuses a bare maxlength. Add the cap here, with its words, and a line
// in tests/limits.test.js that hits it.
//
// If you do this: raise lists, listMovies, diaryMovies, replies, sentADay, pushDevices,
// review, sendNote, reply, nightNote or message here alone
// Then this happens: the database still refuses past its own number (migrations 0001, 0008,
// 0009, 0010, 0011, 0016, 0019 and 0021), so a save fails. Raise both, the database's through
// a new migration.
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
  nightGuests: cap(20, (n) => `You can invite up to ${n} friends.`),
  // Reviews are read for this many people at once: you, and friends up to one fewer.
  friendsRead: cap(30, (_, max) => `MovieMarkey reads reviews for up to ${commas(max - 1)} friends at once, so some of your friends' reviews won't show here.`),
  markAll: cap(25, (n) => `Mark all works for up to ${n} movies at a time, so mark these one by one.`),
  letterboxdFile: cap(40 * 1024 * 1024, () => "That file is far bigger than a Letterboxd export. Check it's the right one."),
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

// The review counter turns red from here, a little before the box is full.
export const REVIEW_NEAR = LIMITS.review.max * 0.9;
