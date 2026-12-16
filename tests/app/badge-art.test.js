// Badge art: every badge gets a frame for its tier and its own icon, never the fallback star.
import test from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS } from "../../src/logic/achievements.js";
import { GENRES } from "../../src/data/genres.js";
import { badgeArt, badgeDefs, iconKey, ICONS, TIERS } from "../../src/ui/badge-art.js";
import { TIERS as LOGIC_TIERS } from "../../src/logic/achievements.js";

const iconOf = (svg) => /data-icon="([^"]+)"/.exec(svg)[1];

test("tiers match the achievement tiers", () => assert.deepEqual(TIERS, LOGIC_TIERS));

test("every achievement has its own icon (only the Rate ladder uses the star)", () => {
  for (const a of ACHIEVEMENTS) {
    const icon = iconOf(badgeArt(a));
    if (icon === "star") assert.match(a.id, /^rated-/, `${a.id} fell back to the star`);
  }
});

test("every genre has an icon and decades show their decade", () => {
  for (const g of GENRES) assert.ok(ICONS[g.toLowerCase().replace(/[^a-z0-9]+/g, "-")], g);
  const svg = badgeArt({ id: "decade-1980s-10", tier: "gold" });
  assert.equal(iconOf(svg), "decade");
  assert.match(svg, />19</);
  assert.match(svg, />80s</);
});

test("a new badge only needs a tier and an icon name; unknown ones fall back safely", () => {
  assert.equal(iconKey({ id: "anything-3", icon: "trophy" }), "trophy");
  assert.equal(iconOf(badgeArt({ tier: "gold", icon: "trophy" })), "trophy");
  assert.equal(iconOf(badgeArt({ tier: "nope", icon: "no-such-icon" })), "star");
  assert.match(badgeArt({ tier: "nope" }), /bm-bronze/);
});

test("each tier has its own frame and the icon is drawn in that tier's metal", () => {
  const frames = new Set();
  for (const t of TIERS) {
    const svg = badgeArt({ tier: t, id: "hours-1" });
    assert.match(svg, new RegExp(`url\\(#bm-i-${t}\\)`));
    assert.doesNotMatch(svg, /url\(#I\)/);
    frames.add(svg.replace(new RegExp(t, "g"), ""));
    assert.match(badgeDefs(), new RegExp(`id="bm-${t}"`));
    assert.match(badgeDefs(), new RegExp(`id="bm-i-${t}"`));
  }
  assert.equal(frames.size, TIERS.length, "two tiers share a frame");
});

test("icon gradients use userSpaceOnUse so straight lines still show", () => {
  for (const t of TIERS) assert.match(badgeDefs(), new RegExp(`id="bm-i-${t}" gradientUnits="userSpaceOnUse"`));
});

test("Certified Original has its own red pin with a gold rim, never the ladder metals", () => {
  const svg = badgeArt({ tier: "original", icon: "original", id: "certified-original" });
  assert.match(svg, /class="bm bm-original"/);
  assert.match(svg, /fill="url\(#bm-red\)"/);
  assert.match(svg, /data-icon="original"/);
  assert.match(badgeDefs(), /id="bm-i-original" gradientUnits="userSpaceOnUse"/);
  assert.match(badgeDefs(), /id="bm-red"/);
  assert.doesNotMatch(badgeArt({ tier: "gold", icon: "hours" }), /bm-red/);
});
