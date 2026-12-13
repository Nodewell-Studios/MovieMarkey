// The server functions' "slow down" (src/v2/rate.js, NOD-470).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeLimiter, DAILY_BUDGET } from "../src/v2/rate.js";

test("each person gets so many asks per window, then is told to slow down", () => {
  const allow = makeLimiter(3, 1000);
  assert.deepEqual([1, 2, 3, 4].map(() => allow("titus", 0)), [true, true, true, false]);
  assert.equal(allow("sam", 0), true, "one person's loop never slows anyone else");
  assert.equal(allow("titus", 999), false);
  assert.equal(allow("titus", 1000), true, "a new window starts fresh");
});

test("the limiter's memory stays small", () => {
  const allow = makeLimiter(1, 1000, 3);
  for (const id of ["a", "b", "c", "d", "e"]) {
    assert.equal(allow(id, 0), true);
    assert.ok(allow.size() <= 3, "never holds more people than its limit");
  }
  assert.equal(allow("e", 1), false, "still counted after the tidy");
  for (const id of ["f", "g", "h"]) allow(id, 5000);
  assert.ok(allow.size() <= 3, "people whose window ended are forgotten first");
});

test("the triggers budget fits inside DoesTheDogDie's 5,000 a month", () => {
  assert.ok(DAILY_BUDGET.triggers * 31 <= 5000);
});
