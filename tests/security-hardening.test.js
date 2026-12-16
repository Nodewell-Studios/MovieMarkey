// Security hardening (NOD-487, B+ standard Security 4, 6, 7, 8): limits that last,
// real-byte size checks, the real internet address, sign in again to delete, and the
// Content-Security-Policy on the built website. The database half is in tests/migrations-sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { lastingLimiter, clientAddress, readJson } from "../src/shared/rate.js";
import { signedInRecently } from "../src/shared/two-step.js";

const token = (claims) => `Bearer h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const fn = (name) => readFile(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8");

test("lasting limits ask the database, and a database that can't count says no", async () => {
  const asked = [];
  const ok = lastingLimiter(async (name, args) => { asked.push([name, args]); return { data: true, error: null }; }, "movies", 300, 5 * 60_000);
  assert.equal(await ok("u1"), true);
  assert.deepEqual(asked, [["take_turn", { k: "movies:u1", cap: 300, secs: 300 }]]);
  const full = lastingLimiter(async () => ({ data: false, error: null }), "movies", 3, 1000);
  assert.equal(await full("u1"), false);
  const broken = lastingLimiter(async () => ({ data: null, error: { code: "57014" } }), "movies", 3, 1000);
  assert.equal(await broken("u1"), false, "a hiccup never means no limit");
  // Every migration is live (0031 made take_turn), so even "no such function" says no: there is
  // no in-memory stand-in any more (Code 10, NOD-537).
  const missing = lastingLimiter(async () => ({ data: null, error: { code: "PGRST202" } }), "movies", 2, 60_000);
  assert.equal(await missing("u1"), false, "a missing count never means no limit");
});

test("the internet address is the one the front door saw, not one the sender typed", () => {
  const h = (o) => new Headers(o);
  assert.equal(clientAddress(h({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" })), "1.2.3.4");
  assert.equal(clientAddress(h({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "6.6.6.6, 9.9.9.9" })), "1.2.3.4");
  assert.equal(clientAddress(h({})), "unknown");
});

test("size checks count the real bytes, whatever Content-Length says", async () => {
  const req = (text, headers = {}) => new Request("https://x.test", { method: "POST", body: text, headers });
  assert.deepEqual(await readJson(req('{"a":1}'), 100), { a: 1 });
  await assert.rejects(readJson(req(JSON.stringify({ a: "x".repeat(5000) }), { "content-length": "10" }), 4000), { status: 413 });
  await assert.rejects(readJson(req("{nope"), 100), { status: 400 });
  await assert.rejects(readJson(new Request("https://x.test", { method: "POST" }), 100), { status: 400 });
  // A body that arrives in pieces with no length at all is still counted.
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new TextEncoder().encode("x".repeat(1000))); c.close(); } });
  await assert.rejects(readJson(new Request("https://x.test", { method: "POST", body: stream, duplex: "half" }), 4000), { status: 413 });
});

test("no server function trusts Content-Length or the first x-forwarded-for address", async () => {
  for (const name of ["movies", "push", "tv"]) {
    const code = await fn(name);
    assert.doesNotMatch(code, /get\("content-length"\)/i, `${name}: use readJson from rate.js`);
    assert.doesNotMatch(code, /req\.json\(\)/, `${name}: use readJson from rate.js`);
    assert.doesNotMatch(code, /makeLimiter\(/, `${name}: use lastingLimiter so the limit survives a restart`);
    assert.match(code, /lastingLimiter\(/, `${name}: every server function has a slow-down (Security 7)`);
  }
  assert.doesNotMatch(await fn("tv"), /split\(","\)\[0\]/);
});

test("deleting an account needs a sign-in from the last 10 minutes", async () => {
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const at = (minsAgo, method = "oauth") => token({ amr: [{ method, timestamp: Math.floor(now / 1000) - minsAgo * 60 }] });
  assert.equal(signedInRecently(at(2), now), true);
  assert.equal(signedInRecently(at(9), now), true);
  assert.equal(signedInRecently(at(11), now), false, "a token kept fresh for days doesn't count");
  assert.equal(signedInRecently(token({ amr: [{ method: "password", timestamp: Math.floor(now / 1000) - 3600 }, { method: "totp", timestamp: Math.floor(now / 1000) - 60 }] }), now), true,
    "the latest step counts");
  assert.equal(signedInRecently(token({}), now), false);
  assert.equal(signedInRecently("Bearer junk", now), false);
  assert.equal(signedInRecently(at(-30), now), false, "a time in the future is nonsense");
  const movies = await fn("movies");
  const del = movies.slice(movies.indexOf("if (body.deleteAccount === true)"));
  assert.ok(del.indexOf("signedInRecently(") > 0 && del.indexOf("signedInRecently(") < del.indexOf("deleteUser("), "the check comes before the delete");
});

// Every HTML page the publish step copies (.github/workflows/pages.yml), as dist/ paths.
//
// If you do this: copy a page from site/ straight into the published folder
// Then this happens: this fails. A page from site/ has no policy and no frame check; add it to
// SMALL_PAGES in build.mjs and copy it from dist/site instead. The one exception is Google's
// ownership proof, which must stay exactly as Google wrote it and holds no page at all.
async function publishedPages() {
  const yml = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  const copied = yml.split("\n").filter((l) => /^\s*cp\s/.test(l)).flatMap((l) => l.split("#")[0].match(/\S+\.html/g) ?? []);
  const pages = copied.filter((p) => !/^site\/google[0-9a-f]+\.html$/.test(p) && !p.startsWith("public/"));
  assert.deepEqual(pages.filter((p) => !p.startsWith("dist/site/")), [], "published straight from site/, with no policy and no frame check");
  return pages;
}

test("the website sends a Content-Security-Policy that allows exactly its own scripts", async () => {
  const pages = await publishedPages();
  for (const must of ["index", "u", "privacy", "terms", "faq", "roku", "404"]) assert.ok(pages.includes(`dist/site/${must}.html`), `${must}.html is published`);
  for (const file of pages) {
    const html = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    const meta = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.ok(meta, `${file} has a CSP`);
    const csp = meta[1];
    assert.ok(html.indexOf(meta[0]) < html.indexOf("<script"), `${file}: the CSP comes before the first script`);
    assert.match(csp, /default-src '(self|none)'/);
    assert.doesNotMatch(csp, /fonts\.g(oogleapis|static)\.com/, `${file}: a website nothing loads from any more`);
    assert.match(csp, /object-src 'none'|default-src 'none'/);
    assert.match(csp, /base-uri 'none'/);
    const scriptSrc = csp.split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src"));
    assert.doesNotMatch(scriptSrc, /unsafe-inline|unsafe-eval|\*/, `${file}: no wildcard script sources`);
    // Every inline script on the page has its hash in the policy, so the browser runs it.
    for (const [, body] of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      const hash = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
      assert.ok(scriptSrc.includes(hash), `${file}: an inline script is missing from script-src`);
    }
    // No inline event handlers: a CSP without 'unsafe-hashes' blocks them.
    assert.doesNotMatch(html, /\son(error|load|click)=/i, `${file}: inline event handler`);
    assert.match(html, /window\.top\s*!==\s*window\.self/, `${file}: the frame-buster`);
  }
});

test("page code adds no inline event handlers (onerror= etc.), which the CSP would block", async () => {
  const { readdir } = await import("node:fs/promises");
  const walk = async (dir) => (await readdir(dir, { withFileTypes: true })).flatMap((d) => d.isDirectory() ? [] : [`${dir}/${d.name}`]);
  const files = [...await walk("src/ui"), ...await walk("src/ui/views"), ...await walk("src/public")].filter((f) => f.endsWith(".js"));
  for (const f of files) assert.doesNotMatch(await readFile(f, "utf8"), /\son(error|load|click|input|change|submit)="/, f);
});
