// The Security doc check (STANDARDS Docs 3): a server-side change brings a docs/security.md
// change, or a "Security doc: no change because ..." line in the pull request's description.
//
// If you do this: make the check pass every pull request that has any description at all
// Then this happens: "a line without a reason doesn't count" fails.
import test from "node:test";
import assert from "node:assert/strict";
import { needsSecurityDoc, noChangeReason, verdict } from "../../scripts/security-docs-check.mjs";

const SQL = { "supabase/migrations/0040_rule.sql": "create policy \"x\" on t for select using (true);",
  "supabase/migrations/0041_index.sql": "-- a grant would need a note\ncreate index i on t (a);" };
const sqlOf = (p) => SQL[p] ?? "";

test("Docs 3: server functions, their src code and rule-changing migrations need the security doc; the made copies don't", () => {
  const changed = ["supabase/functions/tv/index.ts", "src/v2/rate.js", "src/shared/tmdb.js", "supabase/functions/_shared/taste.js",
    "supabase/functions/tv/logic.js", "supabase/migrations/0040_rule.sql", "supabase/migrations/0041_index.sql", "src/logic/taste.js", "README.md"];
  assert.deepEqual(needsSecurityDoc(changed, sqlOf), ["src/shared/tmdb.js", "src/v2/rate.js", "supabase/functions/tv/index.ts", "supabase/migrations/0040_rule.sql"]);
});

test("Docs 3: a line without a reason doesn't count", () => {
  assert.equal(noChangeReason("Linear: NOD-1\n- **Security doc:** no change because only a comment changed\n"), "only a comment changed");
  assert.equal(noChangeReason("Security doc: no change because"), null);
  assert.equal(noChangeReason("Security doc: updated"), null);
  assert.equal(noChangeReason(undefined), null);
});

test("Docs 3: the check fails a server change without the doc or a reason, and passes the other ways", () => {
  const changed = ["supabase/functions/push/index.ts"];
  const failed = verdict(changed, sqlOf, "Linear: NOD-1");
  assert.equal(failed.ok, false);
  assert.match(failed.lines.join("\n"), /supabase\/functions\/push\/index\.ts/);
  assert.equal(verdict([...changed, "docs/security.md"], sqlOf, "").ok, true);
  assert.equal(verdict(changed, sqlOf, "Security doc: no change because the limit's number only").ok, true);
  assert.equal(verdict(["src/ui/app.js", "supabase/migrations/0041_index.sql"], sqlOf, "").ok, true);
});
