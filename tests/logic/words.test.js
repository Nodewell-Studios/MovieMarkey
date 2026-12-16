// The block list (NOD-497): src/logic/words.js and src/data/blocked-words.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { hasBlockedWord, wordProblem, wordsOf, WORDS_MSG } from "../../src/logic/words.js";
import { BLOCKED } from "../../src/data/blocked-words.js";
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

test("lists, link names and the message", () => {
  assert.equal(checkName("Shit movies"), WORDS_MSG);
  assert.equal(checkName("Heist movies"), "");
  assert.equal(handleProblem("fuck-you"), WORDS_MSG);
  assert.equal(handleProblem("titus"), "");
  assert.equal(wordProblem("hi"), "");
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

test("the database has the same list as the page", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/0032_block_words.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/\('([a-z]+)', '(always|names)', '(exact|word|inside)'\)/g)].map((m) => `${m[2]}:${m[3]}:${m[1]}`).sort();
  const page = ["always", "names"].flatMap((l) => ["exact", "word", "inside"].flatMap((h) => BLOCKED[l][h].map((w) => `${l}:${h}:${w}`))).sort();
  assert.deepEqual(rows, page);
});
