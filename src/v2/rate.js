// v2 server logic: "slow down" for the server functions (NOD-470).
//
// Counts each person's requests in the function's own memory. Nothing is saved anywhere,
// so nothing about who asked for what is kept. A server function can run as several
// copies and each forgets when it restarts, so this is a speed bump, not a wall: the wall
// is the daily budget in the database (supabase/migrations/0023_limits.sql).
//
// If you do this: take the limiter out of a server function
// Then this happens: one person with a loop in the browser console can make thousands of
// outside lookups a minute on MovieMarkey's free allowances.

// makeLimiter(120, 60_000) -> allow(id): true for the first 120 asks a minute from `id`.
export function makeLimiter(max, windowMs, maxPeople = 5000) {
  const seen = new Map(); // id -> { start, n }
  function allow(id, now = Date.now()) {
    const key = String(id);
    let row = seen.get(key);
    if (!row || now - row.start >= windowMs) {
      if (!row && seen.size >= maxPeople) {
        for (const [k, v] of seen) if (now - v.start >= windowMs) seen.delete(k);
        if (seen.size >= maxPeople) seen.clear(); // memory stays small, whatever happens
      }
      row = { start: now, n: 0 };
      seen.set(key, row);
    }
    row.n += 1;
    return row.n <= max;
  }
  allow.size = () => seen.size; // how many people it is holding, for the tests
  return allow;
}

// The site-wide lookups allowed per day (UTC), counted by spend_budget() in the database.
//   triggers: asks sent to DoesTheDogDie (a movie takes up to 3). They give 5,000 a month;
//             150 a day is 4,650 in a 31-day month.
//   add:      new movies saved from TMDB. Each is a row or two in the free database.
export const DAILY_BUDGET = { triggers: 150, add: 1000 };

// ---- limits that last (NOD-487) ---------------------------------------------------
// makeLimiter above forgets everything when the server function restarts, and each copy of
// the function counts on its own. lastingLimiter counts in the database instead
// (public.take_turn, supabase/migrations/0031_lasting_limits.sql), so a restart or a second
// copy doesn't hand out a fresh allowance. The database keeps only a scrambled (hashed) key
// and a count, and forgets it about an hour later.
//
//   rpc      (name, args) => admin.rpc(name, args), the server's Supabase client
//   kind     a short name, so each limit has its own count ("movies", "tv-start")
//   max      asks allowed per window; windowMs: the window's length
//
// If you do this: count only in memory again
// Then this happens: every restart of the function gives everyone a fresh allowance, and
// a busy day (several copies running) multiplies it.
//
// Before 0031 is applied there is no take_turn (PostgREST answers PGRST202), and the
// in-memory limiter stands in. Any other error says no: a count that can't be read must
// never mean "no limit".
export function lastingLimiter(rpc, kind, max, windowMs, memory = makeLimiter(max, windowMs)) {
  return async (id) => {
    try {
      const { data, error } = await rpc("take_turn", { k: `${kind}:${id}`, cap: max, secs: Math.max(1, Math.round(windowMs / 1000)) });
      if (error) return error?.code === "PGRST202" ? memory(id) : false;
      return data !== false;
    } catch { return false; } // the database couldn't be reached at all: still "no"
  };
}

// The internet address a request really came from, for limits on asks nobody signs in for
// (a TV asking for a link code). The FIRST address in x-forwarded-for is whatever the
// sender typed, so it can be made up and used to dodge the limit or to use up someone
// else's. Cloudflare, in front of Supabase, writes cf-connecting-ip itself; failing that, the
// LAST x-forwarded-for address is the one the front door added.
const ADDRESS_CHARS = 64; // longer than any real internet address (IPv6 is at most 45)
export function clientAddress(headers) {
  const get = (k) => String(headers?.get?.(k) ?? "").trim();
  const cf = get("cf-connecting-ip");
  if (cf) return cf.slice(0, ADDRESS_CHARS);
  const hops = get("x-forwarded-for").split(",").map((s) => s.trim()).filter(Boolean);
  return (hops.at(-1) || "unknown").slice(0, ADDRESS_CHARS);
}

// Reads a request's JSON body, counting the real bytes as they arrive (B4). The
// Content-Length header is written by the sender, so it can say "small" for a huge body,
// or be missing. Throws { status: 413 } past maxBytes and { status: 400 } for bad JSON.
//
// If you do this: check req.headers.get("content-length") instead
// Then this happens: a sender who leaves the header out (or lies in it) gets a body of any
// size read into the function's memory.
export async function readJson(req, maxBytes) {
  const reader = req.body?.getReader?.();
  if (!reader) throw { status: 400 };
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      try {
        await reader.cancel();
      } catch { /* already closed */ }
      throw { status: 413 };
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    throw { status: 400 };
  }
}
