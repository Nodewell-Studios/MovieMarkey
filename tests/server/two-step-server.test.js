// Two-step sign-in (2FA) in the server functions, and the poster lookup rule (NOD-470).
// Both were holes found by the Dec 13, 2026 hack test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { tokenLevel, twoStepOk } from "../../src/shared/two-step.js";
import { posterJobs, cleanPosterAsks } from "../../src/shared/tmdb.js";

const token = (claims) => `Bearer h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const withApp = { id: "u", factors: [{ status: "verified" }] };

test("2FA off: any signed-in request goes ahead", () => {
  assert.equal(twoStepOk({ id: "u" }, token({ aal: "aal1" })), true);
  assert.equal(twoStepOk({ id: "u", factors: [{ status: "unverified" }] }, token({ aal: "aal1" })), true, "a half-finished setup doesn't count");
});

test("2FA on: a password-only token is refused, a token with the code typed goes ahead", () => {
  assert.equal(twoStepOk(withApp, token({ aal: "aal1" })), false);
  assert.equal(twoStepOk(withApp, token({ aal: "aal2" })), true);
  assert.equal(twoStepOk(withApp, token({})), false);
  assert.equal(twoStepOk(withApp, "Bearer junk"), false);
  assert.equal(twoStepOk(withApp, null), false);
  assert.equal(twoStepOk(null, token({ aal: "aal2" })), false, "nobody signed in");
  assert.equal(tokenLevel(token({ aal: "aal2", sub: "ÿþ~?" })), "aal2", "base64url with odd characters");
});

test("every server function that knows who you are asks the 2FA question, in the one shared opening", async () => {
  const shared = await readFile(new URL("../../supabase/functions/_lib/request.ts", import.meta.url), "utf8");
  assert.match(shared, /auth\.getUser\(\)[\s\S]*twoStepOk\(/, "_lib/request.ts must call twoStepOk after auth.getUser");
  for (const fn of ["movies", "push", "tv"]) {
    const code = await readFile(new URL(`../../supabase/functions/${fn}/index.ts`, import.meta.url), "utf8");
    assert.match(code, /whoIsCalling\(/, `${fn} must ask _lib/request.ts who is calling`);
    assert.doesNotMatch(code, /auth\.getUser\(/, `${fn} must not keep its own copy of the sign-in check`);
  }
});

test("poster lookups: only movies in the movies table, searched by their saved title", () => {
  const asks = cleanPosterAsks([
    { id: "heat-1995", title: "Some Other Film", year: 2020 },      // not in the table: ignored
    { id: "home-video-2024", title: "LIES", year: 1999 },            // added by hand: its saved title is used
    { id: "dune-2021", title: "LIES" },                               // added from TMDB: no search at all
    { id: "no-poster-2020", title: "x" },
  ]);
  const rows = [
    { id: "home-video-2024", doc: { id: "home-video-2024", title: "  Home Video ", year: 2024 } },
    { id: "dune-2021", doc: { title: "Dune", tmdbId: 438631, posterPath: "/d5NXSklXo0qyIYkgV94XAgMIckC.jpg" } },
    { id: "no-poster-2020", doc: { title: "N", tmdbId: 7, posterPath: "https://evil.example/x.jpg" } },
  ];
  assert.deepEqual(posterJobs(asks, rows), [
    { id: "home-video-2024", title: "Home Video", year: 2024 },
    { id: "dune-2021", posterPath: "/d5NXSklXo0qyIYkgV94XAgMIckC.jpg", tmdbId: 438631 },
    { id: "no-poster-2020", posterPath: null, tmdbId: 7 },
  ]);
  assert.deepEqual(posterJobs(asks, []), []);
  assert.deepEqual(posterJobs(null, null), []);
});
