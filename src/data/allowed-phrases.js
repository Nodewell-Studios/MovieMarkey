// Real movie titles and real people from the catalog that hold a blocked word (NOD-561).
// The word check (src/logic/words.js) lets each of these through as a WHOLE phrase only:
// "Carrie Coon was robbed" saves, "coon" on its own is still refused.
//
// If you do this: add a one-word title that IS a blocked word ("Porno", "MILF", "xXx")
// Then this happens: that word gets through everywhere, so it's left off on purpose.
//
// If you do this: change this list without a new migration that changes private.allowed_phrases
// Then this happens: the page and the database disagree, and tests/logic/words.test.js fails.
// tests/logic/words.test.js also fails when a catalog title or name is refused and isn't here.
export const ALLOWED_PHRASES = [
  "A.C.A.B. - All Cops Are Bastards", "Bad Ass", "Beverly Bonner", "Carrie Coon", "Daiki Yamashita",
  "Dick Van Dyke", "Geoffrey Cocks", "Hiroyuki Kinoshita", "Hiroyuki Seshita", "Hiroyuki Yamashita",
  "Jeon Gook-hwan", "Keiko Takeshita", "Kick-Ass", "Kike Maíllo", "My Old Ass", "Nightbitch",
  "Shane van Dyke", "Shima Iwashita", "The Parisian Bitch", "Tracey Bonner", "W.S. Van Dyke",
  "Witching & Bitching", "xXx: Return of Xander Cage", "xXx: State of the Union", "Yoshitsugu Matsuoka",
  "Zack and Miri Make a Porno", "Zero Fucks Given",
];
