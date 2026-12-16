// Achievements: every goal is reachable, ids are stable and unique, and progress is counted right.
import test from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS, GROUPS, achievementStats, evaluateAchievements, newlyEarned, upNext } from "../../src/logic/achievements.js";
import { CATALOG } from "../../src/data/movies.js";
import { GENRES } from "../../src/data/genres.js";
import { validatePerson, validateProfile, validateEntries } from "../../src/logic/validate.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const NOW = new Date(2026, 11, 9, 20, 0).getTime();
const day = (n, hour = 20) => new Date(2026, 11, 9 - n, hour).getTime();
const W = (r = null, at = NOW, extra = {}) => ({ s: "watched", r, at, ...extra });

test("achievements: 200+ of them, unique safe ids, every group shown, every genre covered", () => {
  // Series badges (one per series, tests/logic/series-badges.test.js) are counted on their own.
  const core = ACHIEVEMENTS.filter((a) => a.group !== "series");
  assert.ok(core.length >= 200 && core.length <= 260, `${core.length}`);
  const ids = ACHIEVEMENTS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9-]{0,59}$/);
  const groups = new Set(GROUPS.map(([g]) => g));
  for (const a of ACHIEVEMENTS) assert.ok(groups.has(a.group), a.id);
  for (const g of GENRES) assert.ok(ACHIEVEMENTS.some((a) => a.id.startsWith(`genre-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-`)), g);
  // Ids people may already have earned: never rename these.
  for (const id of ["hours-100", "watched-50", "marked-25", "from-list-10", "genre-horror-25", "genre-sci-fi-5", "decade-1980s-10"]) assert.ok(ids.includes(id), id);
});

test("achievements: the catalog can actually satisfy every genre, decade and length goal", () => {
  const stats = achievementStats({ entries: Object.fromEntries(CATALOG.map((m) => [m.id, W(5)])) }, byId, { now: NOW });
  const catalogOnly = new Set(["genres", "decades", "explorer"]);
  const skip = new Set(["new-25", "hidden-gem-1", "hidden-gem-5"]); // depends on the date / on friends
  for (const a of evaluateAchievements(stats)) {
    if (catalogOnly.has(a.group) && !skip.has(a.id)) assert.ok(a.done, `${a.id} can't be reached with the catalog (${a.value}/${a.goal})`);
  }
});

test("achievements: hours, marking, watching from your list, genres and ratings are counted", () => {
  const me = validatePerson({ entries: {
    "the-lord-of-the-rings-the-return-of-the-king-2003": W(5, NOW, { l: true }), // 201 min
    "heat-1995": W(4.5, NOW, { l: true }),
    "hereditary-2018": W(0.5),
    "dune-2021": { s: "want", r: null, at: NOW },
    "up-2009": { s: "want", r: null, at: NOW },
  } });
  const s = achievementStats(me, byId, { reviews: 1, now: NOW });
  assert.equal(s.watched, 3);
  assert.equal(s.fromList, 2);
  assert.equal(s.marked, 4, "2 still marked + 2 watched from the list");
  assert.equal(s.epics, 1);
  assert.equal(s.hours, Math.floor((201 + 170 + 127) / 60));
  const done = new Set(evaluateAchievements(s).filter((a) => a.done).map((a) => a.id));
  for (const id of ["watched-1", "hours-5", "from-list-1", "marked-1", "rated-1", "reviews-1", "five-stars-1", "half-star-1", "epic-1",
    "genre-horror-5"].filter((x) => x !== "genre-horror-5")) assert.ok(done.has(id), id);
  assert.ok(!done.has("genre-horror-5"), "one horror movie isn't five");
  assert.ok(!done.has("watched-5"));
});

test("achievements: days in a row, same-day marathons and weekends come from when you watched", () => {
  const ids = CATALOG.slice(0, 12).map((m) => m.id);
  const entries = {};
  ids.slice(0, 7).forEach((id, i) => { entries[id] = W(null, day(i)); });          // 7 days in a row
  ids.slice(7, 10).forEach((id) => { entries[id] = W(null, day(20, 15)); });        // 3 on one day
  const s = achievementStats({ entries }, byId, { now: NOW });
  assert.equal(s.streak, 7);
  assert.equal(s.bestDay, 3);
  const done = new Set(evaluateAchievements(s).filter((a) => a.done).map((a) => a.id));
  assert.ok(done.has("streak-7") && !done.has("streak-14"));
  assert.ok(done.has("same-day-3") && !done.has("same-day-5"));
});

test("achievements: friends, matches, hidden gems and your profile", () => {
  const me = { entries: { "heat-1995": W(5), "up-2009": W(5) }, profile: validateProfile({ bio: "Hi", favs: ["heat-1995", "up-2009", "alien-1979", "jaws-1975"], showcase: ["watched-1"] }) };
  const friends = [{ id: "a", entries: { "up-2009": W(4) }, match: { score: 92 } }, { id: "b", entries: {}, match: { score: null } }];
  const s = achievementStats(me, byId, { friends, now: NOW });
  assert.equal(s.lovedUnknown, 1, "Heat: loved, and no friend has seen it");
  const done = new Set(evaluateAchievements(s).filter((a) => a.done).map((a) => a.id));
  for (const id of ["friends-1", "match-90", "hidden-gem-1", "bio-1", "favs-4", "showcase-1"]) assert.ok(done.has(id), id);
  assert.ok(!done.has("friends-3"));
});

test("achievements: newly earned ones are found once, up next shows the closest", () => {
  const s = achievementStats({ entries: { "heat-1995": W(5) } }, byId, { now: NOW });
  const ev = evaluateAchievements(s);
  const fresh = newlyEarned(ev, {});
  assert.ok(fresh.some((a) => a.id === "watched-1"));
  assert.equal(newlyEarned(ev, Object.fromEntries(fresh.map((a) => [a.id, NOW]))).length, 0);
  const next = upNext(ev, 3);
  assert.equal(next.length, 3);
  assert.ok(next.every((a) => !a.done && a.value > 0));
  assert.ok(next[0].progress >= next[1].progress);
});

test("profile: text is trimmed and capped, lists are cleaned, unknown values fall back", () => {
  const p = validateProfile({
    tagline: "  I   watch   everything  " + "x".repeat(100),
    bio: "Para one.\r\n\r\n\r\n\r\nPara two.   \n" + "y".repeat(3000),
    favs: ["heat-1995", "__proto__", "heat-1995", "up-2009", "alien-1979", "jaws-1975", "dune-2021"],
    showcase: ["watched-1", "<script>", "hours-5", "rated-1", "reviews-1"],
    hide: ["genres", "nope", "genres"],
    accent: "javascript:alert(1)",
  });
  assert.equal(p.tagline.length, 60);
  assert.ok(p.tagline.startsWith("I watch everything "));
  assert.ok(p.bio.startsWith("Para one.\n\nPara two.\n"), JSON.stringify(p.bio.slice(0, 30)));
  assert.equal(p.bio.length, 1000);
  assert.deepEqual(p.favs, ["heat-1995", "up-2009", "alien-1979", "jaws-1975"]);
  assert.deepEqual(p.showcase, ["watched-1", "hours-5", "rated-1"]);
  assert.deepEqual(p.hide, ["genres"]);
  assert.equal(p.accent, "red");
  assert.deepEqual(validatePerson({ badges: { "watched-1": 5, "<bad>": 1 } }).badges, Object.assign(Object.create(null), { "watched-1": 5 }));
});

test("watched from your list: kept only on watched movies", () => {
  assert.equal(validateEntries({ "heat-1995": { s: "want", r: null, at: 1, l: true } })["heat-1995"].l, undefined);
  assert.equal(validateEntries({ "heat-1995": { s: "watched", r: 4, at: 1, l: "yes" } })["heat-1995"].l, undefined);
  assert.equal(validateEntries({ "heat-1995": { s: "watched", r: 4, at: 1, l: true } })["heat-1995"].l, true);
});

test("Certified Original: only the first 100 members earn it, and nobody else", () => {
  const find = (n) => evaluateAchievements(achievementStats({ entries: {} }, byId, { originalNo: n })).find((a) => a.id === "certified-original");
  for (const n of [1, 7, 100]) assert.equal(find(n).done, true, `place ${n}`);
  for (const n of [101, 5000, 0, null, undefined]) assert.equal(find(n).done, false, `place ${n}`);
  const def = find(1);
  assert.equal(def.tier, "original");
  assert.equal(def.special, true);
  assert.ok(GROUPS.some(([g]) => g === "original"));
});
