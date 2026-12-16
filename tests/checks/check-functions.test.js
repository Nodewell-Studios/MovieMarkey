// npm run check:functions (scripts/check-functions.mjs): reads what Deno's type check and code
// checker print about the server functions, and compares it with the KNOWN list (STANDARDS Code 11).
// These run on made-up output, so they don't need Deno or the network.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCheck, parseLint, merge, compare, total } from "../../scripts/check-functions.mjs";

const ROOT = "/repo";

// Two errors as deno check prints them (no colours), then its own count.
const CHECK = `Check supabase/functions/movies/index.ts
TS7006 [ERROR]: Parameter 'name' implicitly has an 'any' type.
const hit = (name, args) => fetch(name, args);
            ~~~~
    at file:///repo/supabase/functions/movies/index.ts:32:31

TS2345 [ERROR]: Argument of type 'string | number' is not assignable to parameter of type 'string'.
  slug(movie.id)
       ~~~~~~~~
    at file:///repo/supabase/functions/catalog-fill/index.ts:41:71

Found 2 errors.

error: Type checking failed.
`;

test("a type check's errors are counted per file and per error code", () => {
  const { found, count, total: said } = parseCheck(CHECK, ROOT);
  assert.deepEqual(found, {
    "supabase/functions/movies/index.ts": { TS7006: 1 },
    "supabase/functions/catalog-fill/index.ts": { TS2345: 1 },
  });
  assert.equal(count, 2);
  assert.equal(said, 2, "Deno's own count, so a format change that hides errors is noticed");
});

test("a clean type check, or one that broke before checking, reads as no errors with Deno's count at 0", () => {
  assert.deepEqual(parseCheck("Check supabase/functions/push/index.ts\n", ROOT), { found: {}, count: 0, total: 0 });
  assert.deepEqual(parseCheck('error: Module not found "file:///repo/supabase/functions/_shared/src/shared/rate.js".', ROOT), { found: {}, count: 0, total: 0 });
});

test("a folder name with a space is read back from the file link", () => {
  const { found } = parseCheck("TS7006 [ERROR]: x\n    at file:///repo/supabase/functions/my%20fn/index.ts:1:1\nFound 1 error.", ROOT);
  assert.deepEqual(found, { "supabase/functions/my fn/index.ts": { TS7006: 1 } });
});

test("the code checker's problems are counted per file and per rule, and files it couldn't read are listed", () => {
  const json = {
    diagnostics: [
      { filename: "file:///repo/supabase/functions/tv/index.ts", code: "no-explicit-any" },
      { filename: "file:///repo/supabase/functions/tv/index.ts", code: "no-explicit-any" },
      { filename: "file:///repo/supabase/functions/push/index.ts", code: "no-import-prefix" },
    ],
    errors: [{ file_path: "/repo/supabase/functions/push/bad.ts", message: "Expected ';'" }],
  };
  const { found, broken } = parseLint(json, ROOT);
  assert.deepEqual(found, {
    "supabase/functions/tv/index.ts": { "no-explicit-any": 2 },
    "supabase/functions/push/index.ts": { "no-import-prefix": 1 },
  });
  assert.deepEqual(broken, ["/repo/supabase/functions/push/bad.ts: Expected ';'"]);
});

test("type errors and code checker problems in the same file add up", () => {
  const all = merge({ "a.ts": { TS7006: 2 } }, { "a.ts": { TS7006: 1, "no-explicit-any": 3 }, "b.ts": { "no-import-prefix": 1 } });
  assert.deepEqual(all, { "a.ts": { TS7006: 3, "no-explicit-any": 3 }, "b.ts": { "no-import-prefix": 1 } });
  assert.equal(total(all), 7);
});

test("matching the known list passes; one more problem, or one fewer, fails and says which", () => {
  const known = { "a.ts": { TS7006: 2, "no-explicit-any": 1 } };
  assert.deepEqual(compare({ "a.ts": { TS7006: 2, "no-explicit-any": 1 } }, known), []);

  const more = compare({ "a.ts": { TS7006: 3, "no-explicit-any": 1 }, "b.ts": { "no-import-prefix": 1 } }, known);
  assert.equal(more.length, 2);
  assert.match(more[0], /^new: a\.ts breaks TS7006 1 more time \(3 now, 2 known\)/);
  assert.match(more[1], /^new: b\.ts breaks no-import-prefix 1 more time/);

  const fewer = compare({ "a.ts": { TS7006: 2 } }, known);
  assert.deepEqual(fewer.length, 1);
  assert.match(fewer[0], /^fixed: a\.ts breaks no-explicit-any 0 times now, not 1\. Lower it in KNOWN/);
});
