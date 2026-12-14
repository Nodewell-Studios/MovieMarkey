// Shown on the quick-start screen for brand new people: famous movies picked to SPLIT
// tastes, about 3 for each kind (horror, Pixar, arthouse, action, sci-fi, comedy, romance,
// crime, fantasy). Every 12 in a row covers all of them, because 12 show at a time.
//
// If you do this: fill this list with movies nearly everyone likes (The Dark Knight x4)
// Then this happens: a horror fan and a Pixar fan give the same answers, so Markey learns
// nothing about either. A movie some people love and others skip teaches the most.
export const QUICK_START_IDS = [
  "get-out-2017", "toy-story-1995", "the-dark-knight-2008", "lady-bird-2017",
  "superbad-2007", "titanic-1997", "inception-2010", "the-conjuring-2013",
  "shrek-2001", "pulp-fiction-1994", "harry-potter-and-the-sorcerer-s-stone-2001", "la-la-land-2016",

  "avengers-endgame-2019", "parasite-2019", "mean-girls-2004", "scream-1996",
  "finding-nemo-2003", "the-godfather-1972", "interstellar-2014", "the-notebook-2004",
  "john-wick-2014", "moonlight-2016", "jurassic-park-1993", "the-hangover-2009",

  "spirited-away-2001", "gone-girl-2014", "everything-everywhere-all-at-once-2022", "a-quiet-place-2018",
  "frozen-2013", "10-things-i-hate-about-you-1999", "top-gun-maverick-2022", "knives-out-2019",
  "the-matrix-1999", "forrest-gump-1994", "the-lord-of-the-rings-the-fellowship-of-the-ring-2001", "back-to-the-future-1985",
];

// One-tap ratings on the quick-start screen, saved as normal star ratings you can change later.
export const QUICK_RATINGS = { love: 5, like: 4, nope: 2 };
// Picks show after 3 ratings; the quick start keeps going until this many, since every one sharpens them.
export const QUICK_START_GOAL = 8;
