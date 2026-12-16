// Usage audit (NOD-511): one shared reader for everyone's reviews and for movies sent to
// you, a cheap "what changed?" check every minute, and no re-reads while nobody's there.
import test from "node:test";
import assert from "node:assert/strict";
import { reviewBook, recInbox } from "../../src/store/adapters/batch-reads.js";
import { createSupabaseAdapter } from "../../src/store/adapters/supabase.js";
import { allRows } from "../../src/store/adapters/db-rows.js";
import { quietTick, quietActive, IDLE_MS, QUIET_EVERY_MS } from "../../src/store/adapters/quiet-reads.js";
import { fakeClock, pause } from "../wait.js";


// A pretend Supabase that keeps every request, so the test can count them and see the columns.
function fake(tables) {
  const asked = [];
  const from = (table) => {
    const q = { table, cols: "", filters: [] };
    const api = {
      select: (cols) => { q.cols = cols; return api; },
      eq: (k, v) => { q.filters.push([k, [v]]); return api; },
      in: (k, v) => { q.filters.push([k, v]); return api; },
      order: () => api,
      range: () => api,
      then: (ok) => {
        asked.push(q);
        const cols = q.cols.split(",").map((c) => c.trim());
        const rows = tables[table].filter((r) => q.filters.every(([k, v]) => v.includes(r[k])))
          .map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
        return Promise.resolve({ data: rows, error: null }).then(ok);
      },
    };
    return api;
  };
  return { asked, from };
}

test("reviews: every friend's reviews come in one read, not one each", async () => {
  const sb = fake({ reviews: [
    { person_id: "a", movie_id: "up-2009", text: "Lovely", at: 1 },
    { person_id: "b", movie_id: "heat-1995", text: "Tense", at: 2 },
  ] });
  const got = {};
  const book = reviewBook({ supabase: sb, allRows, wait: 10 });
  for (const id of ["a", "b", "c"]) book.watch(id, (rows) => { got[id] = rows; });
  await pause(40);
  assert.equal(sb.asked.length, 1, "three people, one request");
  assert.deepEqual(got.a, [{ id: "up-2009", data: { text: "Lovely", at: 1 } }]);
  assert.deepEqual(got.b, [{ id: "heat-1995", data: { text: "Tense", at: 2 } }]);
  assert.deepEqual(got.c, []);
});

test("reviews: the minute check downloads no text unless something changed", async () => {
  const rows = [
    { person_id: "a", movie_id: "up-2009", text: "Lovely", at: 1 },
    { person_id: "b", movie_id: "heat-1995", text: "Tense", at: 2 },
  ];
  const sb = fake({ reviews: rows });
  const calls = { a: 0, b: 0 };
  const latest = {};
  const book = reviewBook({ supabase: sb, allRows, wait: 10 });
  for (const id of ["a", "b"]) book.watch(id, (r) => { calls[id]++; latest[id] = r; });
  await pause(40);

  await book.check();
  assert.equal(sb.asked.at(-1).cols, "person_id, movie_id, at", "the check skips the text");
  assert.equal(sb.asked.length, 2);
  assert.deepEqual(calls, { a: 1, b: 1 }, "nothing changed: nobody is redrawn");

  rows[0] = { ...rows[0], text: "Even better the second time", at: 5 }; // a's edit
  await book.check();
  assert.equal(sb.asked.length, 4, "a check, then one full read");
  assert.deepEqual(sb.asked.at(-1).filters, [["person_id", ["a"]]], "only the person who changed");
  assert.equal(latest.a[0].data.text, "Even better the second time");
  assert.deepEqual(calls, { a: 2, b: 1 });

  rows.splice(1, 1); // b deleted their review
  await book.check();
  assert.deepEqual(latest.b, [], "a deleted review is caught too");
});

test("movies sent to you: one live listener and one read for every friend", async (t) => {
  const clock = fakeClock(t);
  const sb = fake({ recs: [
    { id: "r1", from_id: "a", to_id: "me", movie_id: "up-2009", note: "", at: 1 },
    { id: "r2", from_id: "b", to_id: "me", movie_id: "heat-1995", note: "Go", at: 2 },
  ] });
  const channels = [];
  const live = (_sb, name, _table, filter, read) => { channels.push([name, filter]); read(); };
  const inbox = recInbox({ supabase: sb, allRows, live, toId: "me" });
  const got = {};
  for (const id of ["a", "b", "c"]) inbox.watch(id, (r) => { got[id] = r; });
  await clock.advance(100);
  assert.deepEqual(channels, [["inbox:me", "to_id=eq.me"]]);
  assert.equal(sb.asked.length, 1);
  assert.deepEqual(got.a.map((r) => r.id), ["r1"]);
  assert.deepEqual(got.b[0].data, { to: "me", movieId: "heat-1995", note: "Go", at: 2 });
  assert.deepEqual(got.c, []);
  inbox.watch("d", (r) => { got.d = r; }); // someone new after the read: served from it, no new read
  assert.deepEqual(got.d, []);
  assert.equal(sb.asked.length, 1);
});

test("a page nobody touches for 5 minutes stops re-reading, and the next tap catches up", async (ctx) => {
  const clock = fakeClock(ctx);
  assert.equal(IDLE_MS, 5 * QUIET_EVERY_MS);
  const sb = fake({ reviews: [] });
  sb.channel = () => ({ on() { return this; }, subscribe() { return this; } });
  createSupabaseAdapter(sb).watchReviews("a", () => {});
  await clock.advance(200);
  const t = Date.now();
  quietActive(t);
  const before = sb.asked.length;
  quietTick(t + QUIET_EVERY_MS); // someone's using it: the minute check runs
  await clock.advance(20);
  assert.equal(sb.asked.length, before + 1);
  quietTick(t + IDLE_MS + 1); // nobody's touched it for 5 minutes: skipped
  quietTick(t + IDLE_MS + QUIET_EVERY_MS);
  await clock.advance(20);
  assert.equal(sb.asked.length, before + 1, "no reads while idle");
  quietActive(t + IDLE_MS + QUIET_EVERY_MS + 5); // the first tap afterwards
  await clock.advance(20);
  assert.equal(sb.asked.length, before + 2, "catches up at once");
  quietActive(t + IDLE_MS + QUIET_EVERY_MS + 6); // more taps don't read again
  await clock.advance(20);
  assert.equal(sb.asked.length, before + 2);
});
