// scripts/database-check.mjs, fed made-up rows, so each check is proven to notice the break it's
// for. tests/standards.test.js runs the same checks on the database built from every migration.
import test from "node:test";
import assert from "node:assert/strict";
import { uncoveredKeys, unpinnedFunctions } from "../scripts/database-check.mjs";

test("uncoveredKeys: an index covers a key only when the key's columns come first", () => {
  const keys = [
    { name: "lists owner", table: 1, columns: [2] },
    { name: "list_movies list", table: 2, columns: [1, 3] },
    { name: "reviews person", table: 3, columns: [2] },
    { name: "recs person", table: 4, columns: [3] },
  ];
  const indexes = [
    { table: 1, columns: [2] },        // exactly the key
    { table: 2, columns: [3, 1, 4] },  // the key's columns first, in another order
    { table: 3, columns: [5, 2] },     // holds the column, but not first: no use for finding a person
    { table: 9, columns: [3] },        // another table's index
  ];
  assert.deepEqual(uncoveredKeys(keys, indexes), ["reviews person", "recs person"]);
  assert.deepEqual(uncoveredKeys([{ name: "a b", table: 1, columns: [1, 2] }], [{ table: 1, columns: [1] }]), ["a b"], "half a key isn't covered");
});

test("unpinnedFunctions: only functions that set search_path pass", () => {
  const fns = [
    { name: "public.patch_me", config: ["search_path=public, pg_temp"] },
    { name: "public.loose", config: null },
    { name: "private.other", config: ["statement_timeout=5s"] },
  ];
  assert.deepEqual(unpinnedFunctions(fns), ["public.loose", "private.other"]);
});
