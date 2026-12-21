// The block list (NOD-497): src/logic/words.js and src/data/blocked-words.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { hasBlockedWord, blockedWord, wordProblem, wordsOf } from "../../src/logic/words.js";
import { BLOCKED } from "../../src/data/blocked-words.js";
import { ALLOWED_PHRASES } from "../../src/data/allowed-phrases.js";
import { CATALOG } from "../../src/data/movies.js";
import { checkName } from "../../src/logic/lists.js";
import { handleProblem } from "../../src/logic/friends/public-profile.js";
import { MULAN } from "../words-samples.js";

test("Titus's Mulan review saves, and so does his slogan", () => {
  assert.equal(hasBlockedWord(MULAN), false);
  assert.equal(hasBlockedWord("True enthusiasts mark shit down."), false);
});

test("reviews: slurs and sexual words are blocked, tricks included", () => {
  for (const t of ["what a slut", "porn", "n1gg3r", "f a g g o t", "PORNHUB", "sluuuut", "wh0re", "dildos"]) {
    assert.equal(hasBlockedWord(t), true, t);
  }
});

test("names: swearing is blocked too, tricks included", () => {
  for (const t of ["Fuck Face", "fuuuuck", "sh1t", "$hit", "f u c k", "F.U.C.K", "BigAssholeEnergy", "xXFuckerXx", "ass", "a55", "Bitches", "mr-shithead"]) {
    assert.equal(hasBlockedWord(t, true), true, t);
  }
});

test("normal words are never caught (whole words only)", () => {
  const fine = ["Scunthorpe", "class", "assassin", "Cassie", "Passengers", "spicing up", "spiced rum", "shiitake",
    "Dick Tracy fans", "Sex Education", "Hitchcock", "cocktail", "Grape", "Jess Hitchcock", "Hell or High Water",
    "Basterds", "Essex", "Analyze This", "niggardly", "Pornchai", "Titus MacPhee", "Raccoon City", "Penistone", "Dickens"];
  for (const t of fine) assert.equal(hasBlockedWord(t, true), false, t);
  assert.equal(hasBlockedWord("I give it a 5/5"), false, "a score in a review");
});

test("spaced letters are glued, but short runs are left alone", () => {
  assert.deepEqual(wordsOf("f u c k"), ["fuck"]);
  assert.deepEqual(wordsOf("I a m"), ["iam"]);
  assert.deepEqual(wordsOf("it's a b"), ["it", "sab"]);
  assert.deepEqual(wordsOf("a b"), []);
});

test("lists, link names and the message, which names the word (NOD-561)", () => {
  assert.equal(checkName("Shit movies"), "MovieMarkey doesn't allow “shit”. Try saying it another way.");
  assert.equal(checkName("Heist movies"), "");
  assert.equal(handleProblem("fuck-you"), "MovieMarkey doesn't allow “fuck”. Try saying it another way.");
  assert.equal(handleProblem("titus"), "");
  assert.equal(wordProblem("hi"), "");
  assert.equal(blockedWord("total p0rn, n1ce"), "porn", "the word as the check read it");
});

// Every title, director and actor in the catalog, as someone would write them.
function catalogTexts() {
  const all = new Set();
  for (const m of CATALOG) {
    all.add(m.title);
    for (const n of String(m.director ?? "").split(/\s*[,&]\s*/)) if (n) all.add(n);
    for (const n of m.cast ?? []) all.add(n);
  }
  return [...all];
}
// A one-word title that IS a blocked word can't be let through without letting the word through.
const ONE_BLOCKED_WORD = ["Porno", "MILF", "xXx"];

test("every real title and name in the catalog gets through, in a review and as a name (NOD-561)", () => {
  for (const strict of [false, true]) {
    const refused = catalogTexts().filter((t) => !ONE_BLOCKED_WORD.includes(t) && hasBlockedWord(t, strict));
    assert.deepEqual(refused, [], `add these to src/data/allowed-phrases.js (and a migration), strict=${strict}`);
  }
  assert.equal(hasBlockedWord("Carrie Coon was robbed in The Leftovers"), false);
  assert.equal(hasBlockedWord("Dick Van Dyke and Keiko Takeshita", true), false);
  assert.equal(hasBlockedWord("Zack and Miri Make a Porno was hilarious"), false);
  assert.equal(hasBlockedWord("Kick-Ass 2", true), false);
});

test("an allowed title or name only counts written out in full: the words alone are still refused", () => {
  for (const [t, w] of [["coon", "coon"], ["Carrie is a coon", "coon"], ["Coon Carrie", "coon"], ["porno", "porno"],
    ["make a porno", "porno"], ["kike", "kike"], ["gook", "gook"], ["dyke", "dyke"], ["Kick-Ass bitch", "bitch"]]) {
    assert.equal(blockedWord(t, true), w, t);
  }
  for (const t of ["Porno", "MILF", "xXx"]) assert.equal(hasBlockedWord(t, true), true, `${t} stays refused on its own`);
  assert.equal(hasBlockedWord("Zero fucks", true), true);
  assert.equal(hasBlockedWord("Zero Fucks Given", true), false);
});

test("no allowed phrase is just a blocked word on its own", () => {
  const listed = new Set(["always", "names"].flatMap((l) => [...BLOCKED[l].exact, ...BLOCKED[l].word]));
  for (const p of ALLOWED_PHRASES) {
    const words = wordsOf(p);
    assert.ok(!(words.length === 1 && listed.has(words[0])), `${p} would let "${words[0]}" through everywhere`);
    assert.equal(hasBlockedWord(words.join(" "), true), false, p);
  }
});

test("every list word is plain a-z and in one place only", () => {
  const seen = new Set();
  for (const level of ["always", "names"]) for (const how of ["exact", "word", "inside"]) {
    for (const w of BLOCKED[level][how]) {
      assert.match(w, /^[a-z]+$/, w);
      assert.ok(!seen.has(`${w}:${how}`), `${w} is twice`);
      seen.add(`${w}:${how}`);
    }
  }
});

test("the database has the same allowed titles and names as the page", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/0040_real_names_allowed.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/^ {2}\('([a-z ]+)'\)[,;]/gm)].map((m) => m[1]).sort();
  assert.deepEqual(rows, ALLOWED_PHRASES.map((p) => wordsOf(p).join(" ")).sort());
});

test("the database has the same list as the page", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/0032_block_words.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/\('([a-z]+)', '(always|names)', '(exact|word|inside)'\)/g)].map((m) => `${m[2]}:${m[3]}:${m[1]}`).sort();
  const page = ["always", "names"].flatMap((l) => ["exact", "word", "inside"].flatMap((h) => BLOCKED[l][h].map((w) => `${l}:${h}:${w}`))).sort();
  assert.deepEqual(rows, page);
});
