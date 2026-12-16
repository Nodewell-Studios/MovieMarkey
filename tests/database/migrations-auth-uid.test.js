// Database rules in new migrations must write (select auth.uid()), not bare auth.uid()
// (STANDARDS.md Security 2). Bare auth.uid() in a rule is worked out again for every row
// the database looks at; (select auth.uid()) is worked out once per request.
//
// If you do this: write `using (owner = auth.uid())` in a new migration (0033 or later)
// Then this happens: this test fails and names the file. Write `using (owner = (select auth.uid()))`.
//
// Files 0001-0032 are left alone: they hold the old slow form, and 0033 (or a later file)
// rewrites those rules with "alter policy" (see STANDARDS.md Security 2).
import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const DIR = new URL("../../supabase/migrations/", import.meta.url);
const FIRST_GUARDED = 33;

// Every "create policy ... ;" or "alter policy ... ;" statement in a file.
const policies = (sql) => sql.replace(/--[^\n]*/g, "").match(/\b(create|alter)\s+policy\b[\s\S]*?;/gi) || [];
// A bare auth.uid() is one not written as (select auth.uid()).
const bare = (stmt) => (stmt.match(/auth\.uid\(\)/gi) || []).length - (stmt.match(/\(\s*select\s+auth\.uid\(\)\s*\)/gi) || []).length;

test("the checker itself tells the slow form from the fast one", () => {
  const [slow] = policies("create policy p on t for select using (owner = auth.uid());");
  const [fast] = policies("create policy p on t for select using (owner = (select auth.uid()));");
  assert.equal(bare(slow), 1);
  assert.equal(bare(fast), 0);
  assert.equal(policies("-- create policy p using (auth.uid());\nselect 1;").length, 0, "comments don't count");
});

test("new migrations (0033 on) write (select auth.uid()) in every rule", async () => {
  const files = (await readdir(DIR)).filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= FIRST_GUARDED);
  for (const f of files) {
    for (const stmt of policies(await readFile(new URL(f, DIR), "utf8"))) {
      assert.equal(bare(stmt), 0, `${f}: write (select auth.uid()) in this rule:\n${stmt.slice(0, 200)}`);
    }
  }
});
