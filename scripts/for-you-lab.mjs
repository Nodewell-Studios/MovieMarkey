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
// Under each headline (NOD-513, from the design panel NOD-512):
//   95% range     Error bars. A change only counts as better if it beats today by more than this.
//   By ratings    Order right for people with few, some and many ratings, so a gain for heavy
//                 raters can't hide a loss for light ones.
//   First 3       Each person cut down to their first 3 ratings: the brand-new-person test.
//   Rows          Famous-but-mediocre picks per row (should be 0) and the middle pick's votes.
// "Row had a liked movie" favours famous films (people mostly rate films they've heard of), so
// don't use it to judge a change that cuts fame. tests/logic/for-you-personas.test.js covers what the
// lab can't see (starter answers, harsh raters, film series).
//
// The lab only sees people with 15+ ratings. Tuned numbers must still pass the brand-new-person
// tests (tests/app/onboarding.test.js, tests/logic/logic.test.js): a decade weight of 0.45 scored a bit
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
import { recommend, diversify, WEIGHTS } from "../src/logic/for-you/recommend.js";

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
  let pairs = 0, right = 0, miss = 0, guessed = 0, known = 0, liked = 0, hits = 0, meh = 0;
  const per = []; // each person's own pairs, for error bars and the splits by rating count
  const rowVotes = [];
  for (const p of people) {
    const pairsBefore = pairs, rightBefore = right;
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
    per.push({ pairs: pairs - pairsBefore, right: right - rightBefore, shown: Object.keys(p.entries).length });
    if (picks) {
      // The real For You row: the whole catalog, then diversify, like Home does.
      const row = diversify(recommend({ myEntries: p.entries, movies, limit: 60 }), 12);
      let hit = false;
      for (const r of row) {
        if (famousMeh(r.movie)) meh++;
        rowVotes.push(r.movie.tmdbVotes || 0);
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
    ...(picks ? { liked: liked / Math.max(1, known), checked: known, hitRate: hits / people.length,
      mehPerRow: meh / Math.max(1, people.length), rowVotes: median(rowVotes) } : {}),
    per,
  };
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : 0);

// Famous but mediocre (the panel's incident 1): in the top 10% of the catalog by votes, and rated
// under 6.5 by TMDB's voters. A good row has none.
const VOTES_TOP10 = (() => {
  const v = CATALOG.map((m) => m.tmdbVotes || 0).sort((a, b) => a - b);
  return v[Math.floor(v.length * 0.9)];
})();
function famousMeh(m) {
  return (m.tmdbVotes || 0) >= VOTES_TOP10 && typeof m.tmdbScore === "number" && m.tmdbScore < 6.5;
}

// ---------- 4b. How sure is a score? (NOD-513) ----------
// Error bars: draw the exam people again at random (with repeats) 500 times and see how much
// "order right" moves. 95% of the draws land inside the range printed.
// If you do this: call a change better because it scored 0.2 points higher
// Then this happens: you may be fooled by luck. Only a gain bigger than the +/- counts.
function errorBars(per, draws = 500) {
  const rand = seeded(513);
  const scores = [];
  for (let d = 0; d < draws; d++) {
    let r = 0, n = 0;
    for (let k = 0; k < per.length; k++) { const x = per[Math.floor(rand() * per.length)]; r += x.right; n += x.pairs; }
    scores.push(r / Math.max(1, n));
  }
  scores.sort((a, b) => a - b);
  return [scores[Math.floor(draws * 0.025)], scores[Math.floor(draws * 0.975)]];
}
const orderOf = (per) => per.reduce((a, x) => a + x.right, 0) / Math.max(1, per.reduce((a, x) => a + x.pairs, 0));

// "First 3 ratings": each exam person as if they had only rated their first 3 movies (by date).
// Up to 30 of their other movies are hidden and guessed. This is the brand-new-person test.
function firstThree(people) {
  const rand = seeded(3);
  return people.map((p) => {
    const all = [...Object.entries(p.entries).map(([id, e]) => ({ id, r: e.r, at: e.at })), ...p.hidden].sort((a, b) => a.at - b.at);
    const entries = {};
    for (const x of all.slice(0, 3)) entries[x.id] = { s: "watched", r: x.r, at: x.at };
    const rest = all.slice(3).map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).slice(0, 30).map((x) => x[1]);
    return { ...p, entries, hidden: rest };
  });
}

// The extra lines under a headline score: error bars, the split by how many ratings a person
// has, the brand-new-person test, and what the For You rows look like.
function details(people, movies, s) {
  const [lo, hi] = errorBars(s.per);
  console.log(`${"".padEnd(34)} Order right 95% range ${pct(lo)} to ${pct(hi)}`);
  const groups = [["12-29 ratings", (n) => n < 30], ["30-99 ratings", (n) => n >= 30 && n < 100], ["100+ ratings", (n) => n >= 100]];
  console.log(`${"".padEnd(34)} By ratings: ${groups.map(([name, fits]) => {
    const g = s.per.filter((x) => fits(x.shown));
    return `${name} ${pct(orderOf(g))} (${g.length} people)`;
  }).join(", ")}`);
  const cold = score(firstThree(people), movies);
  const [clo, chi] = errorBars(cold.per);
  console.log(`${"".padEnd(34)} First 3 ratings only: order right ${pct(cold.order)} (95% range ${pct(clo)} to ${pct(chi)})`);
  if (s.mehPerRow != null) console.log(`${"".padEnd(34)} Rows: famous-but-mediocre per row ${s.mehPerRow.toFixed(2)}, middle pick has ${s.rowVotes} votes`);
}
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
const today = score(exam, scored, { picks: true });
report(label("Today's numbers"), today);
details(exam, scored, today);
if (option("--try")) {
  for (const [k, v] of Object.entries(JSON.parse(option("--try")))) setW(k.split("."), v);
  const tried = score(exam, scored, { picks: true });
  report(label("--try numbers"), tried);
  details(exam, scored, tried);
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
