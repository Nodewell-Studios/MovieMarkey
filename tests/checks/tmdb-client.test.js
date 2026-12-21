// The one TMDB caller the movie bot and the score fetcher share (scripts/tmdb-client.mjs).
//
// If you do this: put a second copy of tmdb() back in either script
// Then this happens: the "one home" test below fails and names the script.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { makeTmdb } from "../../scripts/tmdb-client.mjs";

test("asks TMDB's fixed address with the key and refuses redirects", async () => {
  const real = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, options) => { seen = { url: String(url), options }; return { ok: true, json: async () => ({ fine: true }) }; };
  try {
    assert.deepEqual(await makeTmdb("tok")("/movie/7", { language: "en-US" }), { fine: true });
  } finally { globalThis.fetch = real; }
  assert.equal(seen.url, "https://api.themoviedb.org/3/movie/7?language=en-US");
  assert.equal(seen.options.headers.Authorization, "Bearer tok");
  assert.equal(seen.options.redirect, "error");
});

test("a failure that isn't a hiccup stops straight away", async () => {
  const real = globalThis.fetch;
  let tries = 0;
  globalThis.fetch = async () => { tries += 1; return { ok: false, status: 404 }; };
  try {
    await assert.rejects(makeTmdb("tok")("/movie/0"), /TMDB 404 for \/movie\/0/);
  } finally { globalThis.fetch = real; }
  assert.equal(tries, 1);
});

// Runs the caller with pretend answers and no waiting. Returns how many asks it made and how long it waited each time.
async function ask(statuses) {
  const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout };
  const waits = [];
  let tries = 0;
  globalThis.setTimeout = (fn, ms) => { waits.push(ms); fn(); return 0; };
  globalThis.fetch = async () => { const status = statuses[Math.min(tries++, statuses.length - 1)]; return { ok: status === 200, status, json: async () => ({ done: true }) }; };
  try {
    const outcome = await makeTmdb("tok")("/movie/1").then((v) => ({ v }), (error) => ({ error }));
    return { ...outcome, tries, waits };
  } finally { Object.assign(globalThis, real); }
}

test("too many requests (429) or a hiccup (500) waits 1, 2, 4... seconds and tries again", async () => {
  assert.deepEqual(await ask([429, 500, 503, 200]), { v: { done: true }, tries: 4, waits: [1000, 2000, 4000] });
});

test("after 5 waits it gives up and says which ask failed", async () => {
  const out = await ask([503]);
  assert.equal(out.tries, 6);
  assert.deepEqual(out.waits, [1000, 2000, 4000, 8000, 16000]);
  assert.match(out.error.message, /TMDB 503 for \/movie\/1/);
});

test("one home: neither script writes its own tmdb()", async () => {
  for (const file of ["movie-bot", "tmdb-scores"]) {
    const code = await readFile(new URL(`../../scripts/${file}.mjs`, import.meta.url), "utf8");
    assert.match(code, /makeTmdb\(/, `${file} must use the shared caller`);
    assert.doesNotMatch(code, /api\.themoviedb\.org/, `${file} must not have its own copy of the TMDB address`);
  }
});
