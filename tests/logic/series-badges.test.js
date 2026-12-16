// WATCHED SERIES badges (NOD-449): one goofy badge per series, earned by watching every movie.
import test from "node:test";
import assert from "node:assert/strict";
import { FRANCHISES } from "../../src/data/franchises.js";
import { CATALOG } from "../../src/data/movies.js";
import { SERIES_NAMES, seriesBadgeName, seriesBadgeId, seriesCounts, seriesAchievements, lastWatchedAt } from "../../src/logic/series-badges.js";
import { ACHIEVEMENTS, GROUPS, achievementStats, evaluateAchievements } from "../../src/logic/achievements.js";
import { validatePerson } from "../../src/logic/validate.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const W = (at = 1) => ({ s: "watched", r: null, at });

test("series badges: Shrek is Reviewer of Ogre Layers, every hand-made name is a real series", () => {
  const ids = new Set(FRANCHISES.map((f) => f.id));
  assert.equal(seriesBadgeName(FRANCHISES.find((f) => f.id === "shrek")), "Reviewer of Ogre Layers");
  for (const id of Object.keys(SERIES_NAMES)) assert.ok(ids.has(id), id);
  assert.ok(Object.keys(SERIES_NAMES).length >= 40);
});

test("series badges: one per series, safe unique ids, a name for every one, in the Series group", () => {
  const list = seriesAchievements();
  assert.equal(list.length, FRANCHISES.length);
  for (const a of list) {
    assert.match(a.id, /^[a-z0-9][a-z0-9-]{0,59}$/);
    assert.ok(a.name && a.name.length <= 60, a.id);
    assert.equal(a.group, "series");
  }
  assert.ok(GROUPS.some(([g]) => g === "series"));
  const all = ACHIEVEMENTS.map((a) => a.id);
  assert.equal(new Set(all).size, all.length);
  // the fallback is the same every time and never shows brackets
  const sup = FRANCHISES.find((f) => f.id === "superman");
  assert.equal(seriesBadgeName(sup), seriesBadgeName(sup));
  assert.doesNotMatch(seriesBadgeName(sup), /[()]/);
});

test("series badges: earned only when every movie in the series is watched", () => {
  const shrek = FRANCHISES.find((f) => f.id === "shrek");
  const some = Object.fromEntries(shrek.movies.slice(0, -1).map((id) => [id, W()]));
  const want = { ...some, [shrek.movies.at(-1)]: { s: "want", r: null, at: 1 } };
  const all = { ...some, [shrek.movies.at(-1)]: W(99) };
  const badge = (entries) => evaluateAchievements(achievementStats({ entries }, byId)).find((a) => a.id === seriesBadgeId("shrek"));
  assert.equal(badge(some).done, false);
  assert.equal(badge(want).done, false); // Marked isn't watched
  assert.equal(badge(all).done, true);
  assert.equal(seriesCounts(all).shrek, shrek.movies.length);
  assert.equal(lastWatchedAt("shrek", all), 99);
});

test("series badges: a record holding every badge still passes the record check", () => {
  const badges = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, 5]));
  const out = validatePerson({ badges });
  assert.equal(Object.keys(out.badges).length, ACHIEVEMENTS.length);
});
