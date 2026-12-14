// What every database read and save shares: turning rows into { id, data }, Supabase's
// errors into the codes the store understands, and reading past the 1,000-row limit.
export const toRows = (data, idKey, map) => (data || []).map((r) => ({ id: r[idKey], data: map(r) }));

// Supabase errors -> the codes the store understands.
export function fail(error) {
  if (!error) return;
  // A word from the block list (migration 0032, NOD-497): "try other words", not "sign out".
  if (error.code === "MM001") throw { code: "words", message: error.message };
  // A table's most per person (migration 0023): "At most 2000 in recs". logic/limits.js
  // ROW_CAPS has the words for each table.
  if (error.code === "P0001" && error.message === "row_limit") {
    throw { code: "full", table: /\bin (\w+)$/.exec(error.hint || "")?.[1] ?? "", message: error.hint };
  }
  if (error.code === "42501" || error.code === "23514" || error.code === "23503" || /row-level security/i.test(error.message || "")) {
    throw { code: "invalid_argument", message: error.message };
  }
  throw { code: "unavailable", message: error.message };
}

// Supabase's web API sends at most 1,000 rows per request. Reading a whole table with one
// request silently stops there (the posters table passed 1,000 with the 1,212-movie catalog),
// so whole-table reads go through here, a page at a time, in a fixed order.
//
// If you do this: read a table that can grow past 1,000 rows without allRows
// Then this happens: everything after row 1,000 is quietly missing, with no error.
const PAGE = 1000;
export async function allRows(makeQuery, orderBy) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().order(orderBy).range(from, from + PAGE - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}
