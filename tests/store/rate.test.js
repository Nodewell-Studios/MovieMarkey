// The server functions' "slow down" (src/shared/rate.js, NOD-470).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DAILY_BUDGET } from "../../src/shared/rate.js";

test("the triggers budget fits inside DoesTheDogDie's 5,000 a month", () => {
  assert.ok(DAILY_BUDGET.triggers * 31 <= 5000);
});
