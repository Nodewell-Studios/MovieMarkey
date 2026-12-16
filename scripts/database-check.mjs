// Database checks (STANDARDS 13) that need a little thinking after the SQL: the rows come from the
// tests' own database (PGlite, built from every migration in tests/checks/standards.test.js), and these
// functions say which break a rule, so tests/checks/database-check.test.js can feed them made-up rows.

// Database 2: foreign keys no index covers. An index covers a key when the key's columns are the
// index's first columns, in any order. keys: [{ name, table, columns: [numbers] }];
// indexes: [{ table, columns: [numbers] }].
//
// If you do this: count any index that merely CONTAINS the key's columns as covering it
// Then this happens: an index on (created_at, person) "covers" person, but Postgres can't use it
// to find a person's rows, so deleting a person still scans the whole table.
export function uncoveredKeys(keys, indexes) {
  return keys.filter((key) => !indexes.some((index) => index.table === key.table && covers(index.columns, key.columns))).map((key) => key.name);
}
function covers(indexColumns, keyColumns) {
  const front = indexColumns.slice(0, keyColumns.length);
  return front.length === keyColumns.length && keyColumns.every((c) => front.includes(c));
}

// Database 3: functions whose settings don't pin search_path. fns: [{ name, config: [text] | null }].
export const unpinnedFunctions = (fns) => fns.filter((fn) => !(fn.config || []).some((c) => c.startsWith("search_path="))).map((fn) => fn.name);

// Security 3: SECURITY DEFINER functions (they skip the table rules) that a page doesn't name.
// A name counts when the page writes it in code marks, alone or with its arguments:
// `find_people` or `find_people(q)`. names: [text]; page: the text of docs/security.md.
//
// If you do this: count a name that only appears inside another word (`is_friend` in `is_friendly`)
// Then this happens: a new function whose name is part of an old one never has to be written down.
export const unlistedFunctions = (names, page) => names.filter((name) => !page.includes("`" + name + "`") && !page.includes("`" + name + "(")).sort();
