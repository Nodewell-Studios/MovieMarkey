// The docs say what the repo really holds (STANDARDS 9). Each check runs on the real docs, and
// once on a made-up doc, so a check that quietly passes everything is caught too.
//
// If you do this: delete or rename a file a doc names in code marks
// Then this happens: "Docs 1: every path a doc names exists" fails and names the doc and line.
//
// If you do this: add migration 0040 without a line in README's Database list, or without
// moving the setup doc's "Last checked against the live list" line to it
// Then this happens: one of the "Docs 2" tests fails and names the migration.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import * as docs from "../../scripts/docs-check.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const exists = (p) => existsSync(join(ROOT, p));
// The docs a person reads. docs/code-map.md is made by `npm run code-map` from the files themselves.
const DOCS = ["README.md", "CLAUDE.md", "STANDARDS.md", ...readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md") && f !== "code-map.md").map((f) => `docs/${f}`)]
  .map((name) => ({ name, text: read(name) }));
const MIGRATIONS = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();

test("Docs 1: every path a doc names exists", () => {
  assert.deepEqual(docs.missingPaths(DOCS, exists), [], "these docs name files that aren't there: fix the doc");
});

test("Docs 1: a path a doc names is found from src/ or the server functions too, and a gone one is reported", () => {
  const fake = [{ name: "fake.md", text: "See `ui/app/app.js` and `catalog-import/off.ts`.\nOld: `src/ai/claude.js`, built: `dist/site/index.html`, `u.html`" }];
  assert.deepEqual(docs.missingPaths(fake, exists), ["fake.md:2: src/ai/claude.js"]);
});

test("Docs 1: every file and folder in README's map exists", () => {
  assert.deepEqual(docs.missingMapEntries(read("README.md"), exists), []);
  const fake = "```\nsrc/\n  ui/\n    dom.js      helpers\n    gone.js     deleted\n                continued text.js\n  nope/\n```";
  assert.deepEqual(docs.missingMapEntries(fake, exists), ["src/ui/gone.js", "src/nope/"]);
});

test("Docs 1: README names exactly the server functions in supabase/functions", () => {
  const folders = readdirSync(join(ROOT, "supabase/functions")).filter((n) => statSync(join(ROOT, "supabase/functions", n)).isDirectory());
  assert.deepEqual(docs.functionListDiff(read("README.md"), folders), { gone: [], unnamed: [] });
  const fake = "- Server functions (`supabase/functions/`: `movies`, `markey`) and `tv` later";
  assert.deepEqual(docs.functionListDiff(fake, ["_lib", "movies", "push"]), { gone: ["markey"], unnamed: ["push"] });
});

test("Docs 2: README's Database list names every migration, not only the newest", () => {
  assert.deepEqual(docs.unnamedMigrations(read("README.md"), MIGRATIONS), [], "add these to README's Database list");
  const fake = "## Database\n0001-0003 the base, 0005 posters";
  assert.deepEqual(docs.unnamedMigrations(fake, ["0001_a.sql", "0002_b.sql", "0003_c.sql", "0004_d.sql", "0005_e.sql"]), ["0004"]);
});

test("Docs 2: the setup doc was last checked against the live list at the newest migration", () => {
  const setup = DOCS.find((d) => d.name.startsWith("docs/") && docs.lastChecked(d.text));
  assert.ok(setup, "a doc in docs/ must say which migration was \"Last checked against the live list\"");
  assert.equal(docs.lastChecked(setup.text), MIGRATIONS.at(-1).replace(/\.sql$/, ""),
    `${setup.name}: check the live list (list_migrations) against the folder, then move "Last checked" to the newest file`);
  assert.equal(docs.lastChecked("Last checked against the live list (`list_migrations`): **0012_x**, Dec 1"), "0012_x");
});

test("Docs 3: every migration from 0037 on that changes who can read or write is in docs/security.md", () => {
  const migrations = MIGRATIONS.map((file) => ({ file, sql: read(`supabase/migrations/${file}`) }));
  assert.deepEqual(docs.unlistedRuleChanges(migrations, read("docs/security.md")), [], "say what these protect in docs/security.md");
  const fake = [
    { file: "0040_a.sql", sql: "create policy x on t" },
    { file: "0041_b.sql", sql: "-- no grant here\ncreate index i on t (a)" },
    { file: "0036_c.sql", sql: "grant select on t to anon" },
  ];
  assert.deepEqual(docs.unlistedRuleChanges(fake, "nothing"), ["0040_a.sql"]);
  assert.deepEqual(docs.unlistedRuleChanges(fake, "0040 locks t"), []);
});

test("Docs 4: no exact catalog count that goes stale", () => {
  assert.deepEqual(docs.exactCounts(DOCS), [], 'say "about 10,000 movies", not the exact number');
  const fake = [{ name: "f.md", text: "9,789 movies, about 9,854 movies, ~9,900 films\nup to 5,000 movies, 12,000 movies, 10,000 movies" }];
  assert.deepEqual(docs.exactCounts(fake), ["f.md:1: 9,789 movies"]);
});
