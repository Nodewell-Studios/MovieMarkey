// For You test lab (NOD-469): how good are the picks, as a number?
//
//   node scripts/for-you-lab.mjs            score the picks with today's WEIGHTS
//   node scripts/for-you-lab.mjs --tune     also try other WEIGHTS and print the best ones
//
// It uses MovieLens "ml-latest-small": about 100,000 real ratings (0.5 to 5 stars, the same
// scale as ours) from 610 people, made free for research by GroupLens at the University of
// Minnesota. It's downloaded into .cache/movielens when the lab runs and is NEVER committed:
// its license is for research, not for sharing the files. Nothing here ships to the site,
// and no MovieMarkey member's ratings are ever used.
//
// How the test works (the same trick every recommender is graded with):
//   1. Match MovieLens movies to our catalog by title and year.
//   2. For each person, hide 1 in 5 of their ratings. For You only sees the rest.
//   3. Ask For You to guess the hidden ones, and check the guesses against the real stars.
//
// The scores:
//   Order right   Take two hidden movies the person rated differently. How often does For You
//                 put the one they liked more on top? 50% = a coin flip. This is the headline.
//   Picks liked   Of the top 12 For You picks the person had secretly rated, how many did they
//                 give 3.5 stars or more?
//   Star miss     How far the shown guess is from the real stars, on average.
//
// The lab only sees people with 15+ ratings. Tuned numbers must still pass the brand-new-person
// tests (tests/onboarding.test.js, tests/logic.test.js): a decade weight of 0.45 scored a bit
// better here but gave a Pixar fan Superbad, so it was left at 0.3.
//
// If you do this: tune the numbers and grade them on the same people
// Then this happens: the numbers learn those people's quirks and the score looks better than
// it is. So people are split in two: "study" people are used for tuning, and "exam" people,
// never seen while tuning, give the scores that are reported.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { CATALOG } from "../src/data/movies.js";
import { makeMovieId } from "../src/logic/catalog.js";
import { recommend, diversify, WEIGHTS } from "../src/logic/recommend.js";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const DATA = option("--data", ".cache/movielens");
const URL = "https://files.grouplens.org/datasets/movielens/ml-latest-small.zip";

// ---------- 1. Get the data ----------
function ensureData() {
  const ratingsFile = join(DATA, "ml-latest-small", "ratings.csv");
  if (existsSync(ratingsFile)) return join(DATA, "ml-latest-small");
  mkdirSync(DATA, { recursive: true });
  const zip = join(DATA, "ml-latest-small.zip");
  console.log(`Downloading MovieLens from ${URL} ...`);
  execFileSync("curl", ["-sSfL", "-o", zip, URL], { stdio: "inherit" });
  execFileSync("unzip", ["-oq", zip, "-d", DATA], { stdio: "inherit" });
  return join(DATA, "ml-latest-small");
}

// A small CSV reader: handles "quoted, fields" and "" inside quotes.
function parseCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    rows.push(out);
  }
  return rows.slice(1); // drop the header
}

// ---------- 2. Match MovieLens titles to our catalog ----------
// MovieLens writes "Matrix, The (1999)" and "Seven (a.k.a. Se7en) (1995)". We try the title
// with "The" moved back to the front, plus any other name in brackets, at the year and one off.
const ARTICLES = ["The", "A", "An", "Les", "La", "Le", "Il", "Das", "Der", "Die", "El", "L'"];
function unflip(t) {
  const m = t.match(/^(.*), ([A-Za-z']+)$/);
  return m && ARTICLES.includes(m[2]) ? `${m[2]}${m[2].endsWith("'") ? "" : " "}${m[1]}` : t;
}
function titleGuesses(raw) {
  const m = raw.trim().match(/^(.*) \((\d{4})\)\s*$/);
  if (!m) return { year: null, names: [] };
  let rest = m[1];
  const names = [];
  for (let k = 0; k < 3; k++) {
    const p = rest.match(/^(.*) \(([^()]*)\)$/);
    if (!p) break;
    names.push(p[2].replace(/^a\.k\.a\.\s*/i, ""));
    rest = p[1];
  }
  names.unshift(rest);
  return { year: Number(m[2]), names: names.map(unflip) };
}
function matchCatalog(mlMovies, catalogIds) {
  const map = new Map(); // MovieLens id -> our movie id
  for (const [mlId, title] of mlMovies) {
    const { year, names } = titleGuesses(title);
    if (!year) continue;
    outer: for (const y of [year, year - 1, year + 1]) {
      for (const n of names) {
        const id = makeMovieId(n, y);
        if (catalogIds.has(id)) { map.set(mlId, id); break outer; }
      }
    }
  }
  return map;
}

// A seeded random number maker, so every run hides the same ratings and numbers compare fairly.
function seeded(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 3. Build the test people ----------
function buildPeople(dir) {
  const mlMovies = parseCsv(readFileSync(join(dir, "movies.csv"), "utf8")).map((r) => [r[0], r[1]]);
  const catalogIds = new Set(CATALOG.map((m) => m.id));
  const toOurs = matchCatalog(mlMovies, catalogIds);
  const byUser = new Map();
  let total = 0;
  let kept = 0;
  for (const [user, mlId, rating, ts] of parseCsv(readFileSync(join(dir, "ratings.csv"), "utf8"))) {
    total++;
    const id = toOurs.get(mlId);
    if (!id) continue;
    kept++;
    if (!byUser.has(user)) byUser.set(user, []);
    byUser.get(user).push({ id, r: Number(rating), at: Number(ts) * 1000 });
  }
  const rand = seeded(469);
  const people = [];
  for (const [user, list] of byUser) {
    if (list.length < 15) continue;
    const shuffled = list.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const hideCount = Math.max(3, Math.round(list.length / 5));
    const hidden = shuffled.slice(0, hideCount);
    const entries = {};
    for (const x of shuffled.slice(hideCount)) entries[x.id] = { s: "watched", r: x.r, at: x.at };
    people.push({ user, entries, hidden, group: people.length % 2 ? "exam" : "study" });
  }
  console.log(`Matched ${toOurs.size} of ${mlMovies.length} MovieLens movies to our catalog; ${kept} of ${total} ratings.`);
  console.log(`${people.length} people with 15+ matched ratings (${people.filter((p) => p.group === "study").length} study, ${people.filter((p) => p.group === "exam").length} exam).`);
  return people;
}

// Stand-in "TMDB scores" until the real ones land (NOD-414): every movie's average from the
// ratings people still show (never the hidden ones), on TMDB's 0-10 scale. MovieLens has far
// fewer voters than TMDB, so each counts as 60 votes. A movie that has a real TMDB score keeps it.
function withStandInScores(people) {
  const sum = new Map();
  for (const p of people) for (const [id, e] of Object.entries(p.entries)) {
    const s = sum.get(id) || { t: 0, n: 0 };
    s.t += e.r; s.n += 1; sum.set(id, s);
  }
  return CATALOG.map((m) => {
    const s = sum.get(m.id);
    return s && m.tmdbScore == null ? { ...m, tmdbScore: (2 * s.t) / s.n, tmdbVotes: 60 * s.n } : m;
  });
}

// ---------- 4. Score ----------
function score(people, movies, { picks = false } = {}) {
  let pairs = 0, right = 0, miss = 0, guessed = 0, known = 0, liked = 0, hits = 0;
  for (const p of people) {
    const pool = new Set(p.hidden.map((x) => x.id));
    const real = new Map(p.hidden.map((x) => [x.id, x.r]));
    const out = recommend({ myEntries: p.entries, movies, pool, limit: Infinity });
    for (const r of out) { miss += Math.abs(r.score - real.get(r.movie.id)); guessed++; }
    // Order right: every pair of hidden movies with different stars.
    const rankOf = new Map(out.map((r) => [r.movie.id, r.rank]));
    const h = p.hidden;
    for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) {
      if (h[i].r === h[j].r) continue;
      pairs++;
      const a = rankOf.get(h[i].id), b = rankOf.get(h[j].id);
      if (a === b) right += 0.5;
      else if ((a > b) === (h[i].r > h[j].r)) right++;
    }
    if (picks) {
      // The real For You row: the whole catalog, then diversify, like Home does.
      const row = diversify(recommend({ myEntries: p.entries, movies, limit: 60 }), 12);
      let hit = false;
      for (const r of row) {
        if (!real.has(r.movie.id)) continue;
        known++;
        if (real.get(r.movie.id) >= 3.5) { liked++; hit = true; }
      }
      if (hit) hits++;
    }
  }
  return {
    order: right / Math.max(1, pairs),
    miss: miss / Math.max(1, guessed),
    ...(picks ? { liked: liked / Math.max(1, known), checked: known, hitRate: hits / people.length } : {}),
  };
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;
function report(label, s) {
  const extra = s.liked != null ? `   Picks liked ${pct(s.liked)} (of ${s.checked} checkable)   Row had a liked movie ${pct(s.hitRate)}` : "";
  console.log(`${label.padEnd(34)} Order right ${pct(s.order)}   Star miss ${s.miss.toFixed(2)}${extra}`);
}

// ---------- 5. Tune ----------
// Plain "try a few values for one number at a time, keep what scores better" (coordinate
// search). It only changes the WEIGHTS numbers; the math stays the same plain math.
//
// wellKnown is left alone on purpose: the first run showed that cutting it only helps once
// every movie has a TMDB score, and the scores aren't live yet. Re-run with --fame to try it.
// Each try is graded with AND without the stand-in scores, so the numbers we pick work today
// and keep working when the real scores arrive.
const KNOBS = [
  ["genre"], ["genreMix"], ["director"], ["actor"], ["decade"], ["ageRating"], ...(flag("--fame") ? [["wellKnown"]] : []), ["quality"],
  ["neutralFor"], ["proof", "genre"], ["proof", "genreMix"], ["proof", "director"], ["proof", "actor"],
  ["proof", "decade"], ["proof", "ageRating"],
];
const getW = (path) => path.reduce((o, k) => o?.[k], WEIGHTS);
const setW = (path, v) => { const last = path.at(-1); path.slice(0, -1).reduce((o, k) => o[k], WEIGHTS)[last] = v; };

function tune(study, lists, rounds = 2) {
  const grade = () => lists.reduce((sum, movies) => sum + score(study, movies).order, 0) / lists.length;
  let best = grade();
  for (let round = 1; round <= rounds; round++) {
    for (const path of KNOBS) {
      const start = getW(path);
      if (start == null) continue;
      const tries = [...new Set([0, start * 0.5, start * 0.75, start * 1.25, start * 1.5, start * 2, start + 0.25]
        .map((v) => Math.round(v * 100) / 100))]
        .filter((v) => path[0] !== "neutralFor" || v >= 1); // 0 would divide by zero for a brand-new person
      let keep = start;
      for (const v of tries) {
        if (v === start) continue;
        setW(path, v);
        const s = grade();
        if (s > best + 0.0005) { best = s; keep = v; }
      }
      setW(path, keep);
      if (keep !== start) console.log(`  round ${round}: ${path.join(".")} ${start} -> ${keep}  (study order right ${pct(best)})`);
    }
  }
}

// ---------- Run ----------
// --try '{"genre":0.6,"proof.genreMix":1}' also scores those numbers, for a side-by-side.
const dir = ensureData();
const people = buildPeople(dir);
const study = people.filter((p) => p.group === "study");
const exam = people.filter((p) => p.group === "exam");
const realScores = CATALOG.filter((m) => typeof m.tmdbScore === "number").length / CATALOG.length;
// Once most movies have real TMDB scores (src/data/scores.js), only the few gaps get stand-ins.
const scored = withStandInScores(people);
const lists = realScores > 0.9 ? [scored] : [CATALOG, scored];
const before = structuredClone(WEIGHTS);
const label = (base) => (realScores > 0.9 ? base : `${base} + stand-in scores`);

const allHidden = exam.flatMap((p) => p.hidden);
console.log(`${pct(realScores)} of catalog movies have a real TMDB score.`);
console.log(`\nFor comparison: picking at random from movies they rated, ${pct(allHidden.filter((x) => x.r >= 3.5).length / allHidden.length)} would be liked (3.5+).`);
console.log("\nExam people (never used for tuning):");
if (realScores <= 0.9) report("Today's numbers, no scores", score(exam, CATALOG, { picks: true }));
report(label("Today's numbers"), score(exam, scored, { picks: true }));
if (option("--try")) {
  for (const [k, v] of Object.entries(JSON.parse(option("--try")))) setW(k.split("."), v);
  report(label("--try numbers"), score(exam, scored, { picks: true }));
  for (const k of Object.keys(JSON.parse(option("--try")))) setW(k.split("."), k.split(".").reduce((o, x) => o?.[x], before));
}

if (flag("--tune")) {
  console.log(`\nTuning on study people (${lists.length > 1 ? "graded with and without stand-in scores" : "real scores"}) ...`);
  tune(study, lists);
  console.log("\nExam people, tuned numbers:");
  if (realScores <= 0.9) report("Tuned numbers, no scores", score(exam, CATALOG, { picks: true }));
  report(label("Tuned numbers"), score(exam, scored, { picks: true }));
  const changed = {};
  for (const path of KNOBS) {
    const a = path.reduce((o, k) => o?.[k], before);
    if (a !== getW(path)) changed[path.join(".")] = [a, getW(path)];
  }
  console.log("\nChanged WEIGHTS (before -> after):");
  console.log(JSON.stringify(changed));
  if (option("--out")) writeFileSync(option("--out"), JSON.stringify({ before, after: WEIGHTS, changed }, null, 2));
}
