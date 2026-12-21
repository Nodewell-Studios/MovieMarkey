// The word check (NOD-497): does this text use a word from the block list?
// No AI: a plain word list (data/blocked-words.js) plus a few tricks undone first.
//
// The database runs the SAME steps in private.words_bad (supabase/migrations/0032_block_words.sql),
// so the page can say "try other words" before saving, and nobody can skip the check.
//
// If you do this: change a step here without changing the SQL the same way
// Then this happens: the page lets something through that the database refuses (the save
// fails), or the other way round. tests/database/words-sql.test.js runs both on the same samples.
//
// The steps:
//   1. lower case, and look-alike letters turned back: 0→o 1→i 3→e 4→a 5→s 7→t 8→b @→a $→s
//      !→i |→l +→t, and é→e and friends
//   2. split into words at anything that isn't a-z
//   3. spaced-out letters glued back together ("f u c k", "s.h.i.t")
//   4. each word is tried as it is, with every doubled letter made single ("fuuuck" → "fuck")
//      and with long runs cut to two ("asssss" → "ass")
//   5. whole words only, so "class", "assassin" and "Scunthorpe" are fine
//   6. words that are part of a real title or name from the catalog (data/allowed-phrases.js),
//      written out in full, are skipped: "Carrie Coon was robbed" is fine, "coon" alone isn't
import { BLOCKED } from "../data/blocked-words.js";
import { ALLOWED_PHRASES } from "../data/allowed-phrases.js";

const FROM = "0134578@$!|+àáâãäåèéêëìíîïòóôõöùúûüñçýÿ";
const TO = "oieastbasiltaaaaaaeeeeiiiiooooouuuuncyy";
const SWAP = new Map([...FROM].map((c, i) => [c, TO[i]]));

// What the database's refusal says (it doesn't say which word). The page check names the word.
export const WORDS_MSG = "MovieMarkey doesn't allow one of those words. Try saying it another way.";
const wordMsg = (w) => `MovieMarkey doesn't allow “${w}”. Try saying it another way.`;

function lists(strict) {
  const levels = strict ? [BLOCKED.always, BLOCKED.names] : [BLOCKED.always];
  return {
    exact: new Set(levels.flatMap((l) => l.exact)),
    word: new Set(levels.flatMap((l) => l.word)),
    inside: levels.flatMap((l) => l.inside),
  };
}
const LISTS = { true: lists(true), false: lists(false) };

// The words to try, after steps 1 to 3.
export function wordsOf(text) {
  const s = [...String(text ?? "").toLowerCase()].map((c) => SWAP.get(c) ?? c).join("");
  const out = [];
  let run = "";
  for (const t of s.split(/[^a-z]+/)) {
    if (!t) continue;
    if (t.length === 1) {
      run += t;
      continue;
    }
    if (run.length >= 3) out.push(run);
    run = "";
    out.push(t);
  }
  if (run.length >= 3) out.push(run);
  return out;
}

// Step 6: which words are part of an allowed title or name, written out in full.
const PHRASES = ALLOWED_PHRASES.map((p) => wordsOf(p));
function skipped(words) {
  const skip = new Set();
  for (const p of PHRASES) {
    for (let i = 0; i + p.length <= words.length; i++) {
      if (p.every((w, j) => words[i + j] === w)) p.forEach((_, j) => skip.add(i + j));
    }
  }
  return skip;
}

function blocks(l, t) {
  const single = t.replace(/(.)\1+/g, "$1");
  const two = t.replace(/(.)\1{2,}/g, "$1$1");
  for (const c of [t, single, two]) {
    if (l.exact.has(c)) return true;
    if (l.word.has(c) || (c.endsWith("s") && l.word.has(c.slice(0, -1))) || (c.endsWith("ing") && l.word.has(c.slice(0, -3)))) return true;
  }
  return l.inside.some((w) => t.includes(w) || two.includes(w));
}

// The first blocked word in the text (after steps 1 to 3), or "" when there is none.
// strict: names and titles (swearing blocked too).
export function blockedWord(text, strict = false) {
  const l = LISTS[Boolean(strict)];
  const words = wordsOf(text);
  const skip = skipped(words);
  return words.find((t, i) => !skip.has(i) && blocks(l, t)) ?? "";
}

// true when the text has a blocked word.
export const hasBlockedWord = (text, strict = false) => blockedWord(text, strict) !== "";

// "" when the text is fine, or the message to show, naming the word.
export function wordProblem(text, strict = false) {
  const w = blockedWord(text, strict);
  return w ? wordMsg(w) : "";
}
