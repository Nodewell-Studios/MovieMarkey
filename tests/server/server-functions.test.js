// The server functions (supabase/functions) RUN here: a pretend request goes in, the real
// handler answers. Before this file they were only read as text, so a typo could break one
// and every check stayed green (the Dec 14 cold audit, M6; STANDARDS Tests 2).
//
// How: tests/helpers/server-function.js bundles a function the way a deploy does and swaps
// Deno, Supabase and web push for pretend ones. Nothing here touches the internet.
//
// If you do this: take the sign-in check, the size check or the slow-down out of a function
// Then this happens: the test named after that check fails.
import test from "node:test";
import assert from "node:assert/strict";
import { loadFunction, fakeSupabase, token, post, stream } from "../helpers/server-function.js";

const ENV = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEYS: '{"default":"pub"}', SUPABASE_SECRET_KEYS: '{"default":"secret"}' };
const ME = { id: "11111111-1111-4111-8111-111111111111", factors: [] };
const SIGNED_IN = { Authorization: token({ aal: "aal1" }) };
const SITE = "https://moviemarkey.com";
const answer = async (res) => ({ status: res.status, body: await res.json().catch(() => null), site: res.headers.get("access-control-allow-origin") });

// ---- what every signed-in function must do: movies and push --------------------------------
for (const [name, cap] of [["movies", 16_000], ["push", 4_000]]) {
  test(`${name}: answers the browser's pre-check, and only POST gets further`, async () => {
    const fn = await loadFunction(name, { env: ENV, supabase: fakeSupabase({ user: ME }) });
    const pre = await fn(new Request("https://x.supabase.co/functions/v1/fn", { method: "OPTIONS", headers: { origin: SITE } }));
    assert.equal(pre.status, 200);
    assert.match(pre.headers.get("access-control-allow-methods"), /POST/);
    assert.equal((await answer(await fn(new Request("https://x.supabase.co/functions/v1/fn")))).status, 405);
  });

  test(`${name}: only MovieMarkey's own addresses are named as allowed callers`, async () => {
    const fn = await loadFunction(name, { env: ENV, supabase: fakeSupabase({ user: null }) });
    assert.equal((await answer(await fn(post({}, { origin: "https://www.moviemarkey.com" })))).site, "https://www.moviemarkey.com");
    assert.equal((await answer(await fn(post({}, { origin: "https://evil.example" })))).site, SITE, "a stranger's site is never echoed back");
    assert.equal((await answer(await fn(post({}, { origin: "https://titusmacphee7-debug.github.io" })))).site, SITE, "nor the old address, which MovieMarkey left");
  });

  test(`${name}: signed out gets "Sign in first." and nothing is read`, async () => {
    const supabase = fakeSupabase({ user: ME });
    const fn = await loadFunction(name, { env: ENV, supabase });
    const out = await answer(await fn(post({ search: "heat", key: true })));
    assert.deepEqual([out.status, out.body.error], [401, "Sign in first."]);
    assert.deepEqual(supabase.calls, [], "no table and no database function was touched");
  });

  test(`${name}: 2FA switched on but the code not typed is refused`, async () => {
    const fn = await loadFunction(name, { env: ENV, supabase: fakeSupabase({ user: { ...ME, factors: [{ status: "verified" }] } }) });
    assert.equal((await answer(await fn(post({ search: "heat" }, SIGNED_IN)))).status, 403);
    assert.notEqual((await answer(await fn(post({ search: "" }, { Authorization: token({ aal: "aal2" }) })))).status, 403, "with the code typed (aal2) it goes on");
  });

  test(`${name}: a body over the limit is refused by its real size, with no Content-Length to trust`, async () => {
    const fn = await loadFunction(name, { env: ENV, supabase: fakeSupabase({ user: ME }) });
    assert.deepEqual(await answer(await fn(stream(cap + 2_000, SIGNED_IN))).then((a) => [a.status, a.body.error]), [413, "Too big"]);
    assert.equal((await answer(await fn(post("{not json", SIGNED_IN)))).status, 400);
  });
}

// ---- movies ----------------------------------------------------------------------------------
test("movies: the per-person slow-down is counted in the database, and a full count says so", async () => {
  const supabase = fakeSupabase({ user: ME, rpc: () => ({ data: false, error: null }) });
  const fn = await loadFunction("movies", { env: ENV, supabase });
  const out = await answer(await fn(post({ search: "heat" }, SIGNED_IN)));
  assert.deepEqual([out.status, out.body.error], [429, "Slow down a little. Try again in a few minutes."]);
  assert.deepEqual(supabase.calls.at(-1), { rpc: "take_turn", args: { k: `movies:${ME.id}`, cap: 300, secs: 300 } });
});

test("movies: deleting your account needs a sign-in from the last 10 minutes", async () => {
  const supabase = fakeSupabase({ user: ME });
  const fn = await loadFunction("movies", { env: ENV, supabase });
  const old = await answer(await fn(post({ deleteAccount: true }, { Authorization: token({ aal: "aal1", amr: [{ method: "oauth", timestamp: Math.floor(Date.now() / 1000) - 3600 }] }) })));
  assert.deepEqual([old.status, old.body.again], [401, true]);
  assert.ok(!supabase.calls.some((c) => c.deleteUser), "nothing was deleted");
  const fresh = await answer(await fn(post({ deleteAccount: true }, { Authorization: token({ aal: "aal1", amr: [{ method: "oauth", timestamp: Math.floor(Date.now() / 1000) - 30 }] }) })));
  assert.deepEqual([fresh.status, fresh.body], [200, { deleted: true }]);
  assert.deepEqual(supabase.calls.filter((c) => c.deleteUser), [{ deleteUser: ME.id }], "only the signed-in person's own account");
  assert.ok(!supabase.calls.some((c) => c.rpc === "take_turn"), "deleting is never held up by the slow-down");
});

test("movies: a made-up movie id or an empty ask is refused, and TMDB being down is said plainly", async (t) => {
  const fn = await loadFunction("movies", { env: ENV, supabase: fakeSupabase({ user: ME }) });
  assert.equal((await answer(await fn(post({ triggers: "../../etc/passwd" }, SIGNED_IN)))).status, 400);
  assert.equal((await answer(await fn(post({ watch: "DROP TABLE" }, SIGNED_IN)))).status, 400);
  assert.deepEqual(await answer(await fn(post({}, SIGNED_IN))).then((a) => [a.status, a.body.error]), [400, "Send search or tmdbId."]);
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => { asked.push(String(url)); throw new Error("offline"); });
  const out = await answer(await fn(post({ search: "heat" }, SIGNED_IN)));
  assert.deepEqual([out.status, out.body.error], [502, "Movie info isn't reachable right now."]);
  assert.ok(asked.length && asked.every((u) => new URL(u).hostname === "api.themoviedb.org"), "a search only ever calls TMDB");
});

// ---- push --------------------------------------------------------------------------------------
test("push: hands out the public key when pop-ups are set up, and says so when they aren't", async () => {
  const webpush = {
    importVapidKeys: async (raw) => raw, exportApplicationServerKey: async () => "PUBLIC-KEY",
    ApplicationServer: { new: async () => ({ subscribe: () => ({ pushTextMessage: async () => {} }) }) },
  };
  const on = await loadFunction("push", { env: { ...ENV, VAPID_KEYS: '{"publicKey":{},"privateKey":{}}' }, supabase: fakeSupabase({ user: ME }), webpush });
  assert.deepEqual(await answer(await on(post({ key: true }, SIGNED_IN))).then((a) => [a.status, a.body]), [200, { key: "PUBLIC-KEY" }]);
  assert.equal((await answer(await on(post({ nonsense: 1 }, SIGNED_IN)))).status, 400, "an ask it doesn't know is a bad request");

  const noTable = fakeSupabase({ user: ME, table: () => ({ data: null, error: { code: "42P01" } }) });
  const off = await loadFunction("push", { env: ENV, supabase: noTable, webpush });
  assert.equal((await answer(await off(post({ key: true }, SIGNED_IN)))).status, 503);
  assert.deepEqual((await answer(await off(post({ kind: "rec", to: ME.id }, SIGNED_IN)))).body, { sent: 0 }, "with no keys nothing is sent and nothing breaks");
});

test("push: the per-person slow-down is counted in the database, and a full count says so", async () => {
  const supabase = fakeSupabase({ user: ME, rpc: () => ({ data: false, error: null }) });
  const fn = await loadFunction("push", { env: ENV, supabase });
  const out = await answer(await fn(post({ key: true }, SIGNED_IN)));
  assert.deepEqual([out.status, out.body.error], [429, "Slow down a little. Try again in a few minutes."]);
  assert.deepEqual(supabase.calls.at(-1), { rpc: "take_turn", args: { k: `push:${ME.id}`, cap: 60, secs: 300 } });
  assert.ok(!supabase.calls.some((c) => c.table), "a refused ask reads no table");
});

// ---- tv ----------------------------------------------------------------------------------------
const tvAsk = (body, headers = {}) => post(body, { "cf-connecting-ip": "203.0.113.7", ...headers });

test("tv: pre-check, POST only, real-size limit, and an unknown ask", async () => {
  const fn = await loadFunction("tv", { env: ENV, supabase: fakeSupabase() });
  assert.equal((await fn(new Request("https://x.supabase.co/functions/v1/tv", { method: "OPTIONS" }))).status, 200);
  assert.equal((await answer(await fn(new Request("https://x.supabase.co/functions/v1/tv")))).status, 405);
  assert.equal((await answer(await fn(stream(7_000)))).status, 413);
  assert.equal((await answer(await fn(post("{not json")))).status, 400);
  assert.deepEqual(await answer(await fn(tvAsk({ action: "dance" }))).then((a) => [a.status, a.body.error]), [400, "Unknown action"]);
});

test("tv: a link code is counted against the address Supabase saw, never one the sender wrote", async () => {
  const supabase = fakeSupabase({ table: (name, steps) => (name === "tv_links" && steps[0][0] === "select" ? { count: 3, error: null } : { data: null, error: null }) });
  const fn = await loadFunction("tv", { env: ENV, supabase });
  const out = await answer(await fn(tvAsk({ action: "start" }, { "x-forwarded-for": "1.1.1.1, 10.0.0.1" })));
  assert.equal(out.status, 200);
  assert.match(out.body.code, /^[A-Z0-9]{6}$/);
  assert.ok(out.body.secret.length >= 32 && out.body.minutes === 15);
  await fn(tvAsk({ action: "start" }, { "x-forwarded-for": "9.9.9.9, 10.0.0.1" })); // the sender changed "their" address
  const turns = supabase.calls.filter((c) => c.rpc === "take_turn").map((c) => c.args);
  assert.deepEqual(turns, [{ k: "tv-start:203.0.113.7", cap: 10, secs: 600 }, { k: "tv-start:203.0.113.7", cap: 10, secs: 600 }]);
});

test("tv: too many codes from one address, or 2,000 codes waiting, and no new code is made", async () => {
  const limited = fakeSupabase({ rpc: () => ({ data: false, error: null }) });
  assert.equal((await answer(await (await loadFunction("tv", { env: ENV, supabase: limited }))(tvAsk({ action: "start" })))).status, 429);
  assert.ok(!limited.calls.some((c) => c.table === "tv_links"), "a refused ask never reaches the codes table");
  const full = fakeSupabase({ table: () => ({ count: 2000, error: null }) });
  assert.equal((await answer(await (await loadFunction("tv", { env: ENV, supabase: full }))(tvAsk({ action: "start" })))).status, 503);
  assert.ok(!full.calls.some((c) => c.table === "tv_links" && c.steps[0][0] === "insert"));
});

test("tv: a wrong secret, a signed-out visitor and an unlinked TV each get nothing", async () => {
  const supabase = fakeSupabase({ user: null });
  const fn = await loadFunction("tv", { env: ENV, supabase });
  assert.deepEqual(await answer(await fn(tvAsk({ action: "poll", code: "ABC123", secret: "nope" }))).then((a) => [a.status, a.body]), [404, { status: "expired" }]);
  for (const action of ["claim", "devices", "unlink"]) assert.equal((await answer(await fn(tvAsk({ action, code: "ABC123" })))).status, 401, `${action} needs a sign-in`);
  for (const action of ["home", "library", "search", "taste", "friends", "movie", "mark"]) {
    assert.deepEqual(await answer(await fn(tvAsk({ action, token: "made-up" }))).then((a) => [a.status, a.body.error]), [401, "unlinked"], `${action} needs a linked TV`);
  }
  assert.ok(!supabase.calls.some((c) => c.table === "people" || c.table === "movies"), "nobody's movies were read");
});

test("tv: linking, listing and unlinking TVs are refused when 2FA is on and the code isn't typed", async () => {
  const supabase = fakeSupabase({ user: { ...ME, factors: [{ status: "verified" }] } });
  const fn = await loadFunction("tv", { env: ENV, supabase });
  for (const action of ["claim", "devices", "unlink"]) assert.equal((await answer(await fn(tvAsk({ action, code: "ABC123" }, SIGNED_IN)))).status, 401, `${action} needs the code typed`);
  assert.ok(!supabase.calls.some((c) => c.table === "tv_links"), "no code was linked");
});

// If you do this: take claimOk, pollOk or useOk out of the tv function
// Then this happens: the matching line here fails, because that ask reached the database
// without being counted.
test("tv: guessing a link code, waiting for a link and a linked TV's asks are each slowed down", async () => {
  const linked = { data: { user_id: ME.id, created_at: new Date().toISOString(), last_seen: null }, error: null };
  const supabase = fakeSupabase({ user: ME, rpc: () => ({ data: false, error: null }), table: (name) => (name === "tv_devices" ? linked : { data: null, error: null }) });
  const fn = await loadFunction("tv", { env: ENV, supabase });
  const lastTurn = () => supabase.calls.filter((c) => c.rpc === "take_turn").at(-1).args;
  const refused = async (body, headers) => assert.deepEqual(await answer(await fn(tvAsk(body, headers))).then((a) => [a.status, a.body.error]), [429,
    "Slow down a little. Try again in a few minutes."], body.action);

  await refused({ action: "claim", code: "ABC123" }, SIGNED_IN);
  assert.deepEqual(lastTurn(), { k: `tv-claim:${ME.id}`, cap: 10, secs: 600 }, "10 guesses per 10 minutes per person");
  await refused({ action: "poll", code: "ABC123", secret: "s" });
  assert.deepEqual(lastTurn(), { k: "tv-poll:203.0.113.7", cap: 400, secs: 600 }, "per internet address: a waiting TV isn't signed in");
  assert.ok(!supabase.calls.some((c) => c.table === "tv_links"), "a refused guess never reaches the codes table");
  for (const action of ["devices", "unlink"]) {
    await refused({ action }, SIGNED_IN);
    assert.deepEqual(lastTurn(), { k: `tv-use:${ME.id}`, cap: 300, secs: 300 });
  }
  await refused({ action: "home", token: "a".repeat(64) });
  assert.deepEqual(lastTurn(), { k: `tv-use:${ME.id}`, cap: 300, secs: 300 }, "a linked TV counts against its owner");
  assert.ok(!supabase.calls.some((c) => c.table === "people" || c.table === "movies"), "nobody's movies were read");
});

// ---- the two that are switched off ---------------------------------------------------------
for (const name of ["catalog-fill", "catalog-import"]) {
  test(`${name}: the deployed "off" version answers 410 to everything`, async () => {
    const fn = await loadFunction(name, { env: ENV, supabase: fakeSupabase({ user: ME }), file: "off.ts" });
    assert.equal((await fn(post({ run: true }, SIGNED_IN))).status, 410);
  });
}
