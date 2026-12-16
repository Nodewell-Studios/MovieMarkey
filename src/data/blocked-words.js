// The block list (NOD-497): words MovieMarkey won't show to other people.
//
// Two levels:
//   always  slurs, hate words and sexual words. Blocked everywhere: reviews, notes, chat,
//           your Taste bio, movies people add, and names.
//   names   swearing and crude words. Blocked only where a word is a NAME or a TITLE that
//           others see: display name, list names, your link name, your Taste tagline.
//           Reviews can swear ("True enthusiasts mark shit down").
//
// Three ways a word can match:
//   exact   only that exact word ("spic", so "spicing" and "spiced" are fine)
//   word    the word, or the word + "s" or "ing" ("slut", "sluts")
//   inside  anywhere inside a longer word ("fuck" catches "fuckface"). Only for words that
//           are never part of a normal word.
//
// If you do this: put a word in "inside" that hides in normal words (like "cunt" in
//   "Scunthorpe", or "ass" in "class")
// Then this happens: normal names and reviews get refused. Use "word" or "exact" instead.
//
// If you do this: change this file without a new migration that changes the database's copy
// Then this happens: the page and the database disagree, and tests/logic/words.test.js fails.
// The database's copy is the table private.blocked_words (supabase/migrations/0032_block_words.sql).
export const BLOCKED = {
  always: {
    exact: ["spic", "spics", "spick", "spicks", "coon", "coons", "paki", "pakis", "fag", "fags", "wop", "wops", "dago", "dagos", "jap", "japs"],
    word: [
      "nigger", "nigga", "nigguh", "niggaz", "faggot", "faggit", "dyke", "tranny", "trannie", "shemale",
      "chink", "gook", "kike", "kyke", "wetback", "beaner", "raghead", "towelhead", "jigaboo",
      "porchmonkey", "zipperhead", "retard", "retarded",
      "cunt", "twat", "whore", "slut", "slutty", "cocksucker",
      "porn", "porno", "pornhub", "pornstar", "blowjob", "handjob", "rimjob", "footjob", "cumshot", "cumslut",
      "creampie", "dildo", "jizz", "pussy", "pussies", "bukkake", "gangbang", "milf", "dilf",
      "hentai", "onlyfans", "deepthroat", "titfuck", "skullfuck",
    ],
    inside: ["nigger", "faggot"], // not "nigga": it hides in "niggardly"
  },
  names: {
    exact: ["ass", "arse", "cum", "kys", "mf", "xxx", "kkk", "tits", "boob", "boobs"],
    word: [
      "fuck", "fuk", "fck", "fuq", "fucker", "motherfucker", "shit", "shite", "shitty", "bullshit",
      "asshole", "arsehole", "asshat", "dumbass", "bitch", "bitches", "bitchy", "bastard",
      "dicks", "dickhead", "cock", "prick", "piss", "pissed", "wank", "wanker", "bollocks",
      "douche", "douchebag", "nude", "nudes", "titties", "penis", "vagina", "boner", "horny",
      "orgasm", "butthole", "nsfw", "rape", "rapist", "pedo", "pedophile", "paedo", "paedophile",
      "molest", "molester", "heil",
    ],
    inside: ["fuck", "shit", "bitch", "asshole", "dickhead", "cocksucker", "wanker"], // not "porn": Pornchai is a Thai name
  },
};
