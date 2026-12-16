// Checks the server functions (supabase/functions) the way npm run lint checks the website
// (STANDARDS Code 11). They are TypeScript that runs on Deno, so ESLint and the Node tests can't
// read them: Deno's own type check (deno check) and code checker (deno lint) do it instead.
// Runs on every pull request (test.yml, the checks job). Run it yourself: npm run check:functions
//
// KNOWN below held every problem that was already there on Dec 14 2026, by file and by rule
// (43). They were fixed in one batch, with a deploy (STANDARDS Security 11), and it is empty now.
//
// If you do this: add a new problem (a new file, a new rule, or one more of a known one)
// Then this happens: the check fails and names the file and the rule. Fix it; never raise KNOWN.
//
// If you do this: fix a known problem
// Then this happens: the check fails with "fixed": lower that number in KNOWN (delete it at 0),
// and lower KNOWN_GAPS.functionProblems in tests/checks/standards.test.js, so it can't come back.
import { spawnSync } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const FUNCTIONS = "supabase/functions";

// Made by npm run functions:shared from website files ESLint already checks, so deno lint skips them.
export const MADE = [`${FUNCTIONS}/_shared`, `${FUNCTIONS}/tv/logic.js`, `${FUNCTIONS}/catalog-fill/catalog.js`];

export const KNOWN = {};

const add = (found, file, rule) => {
  found[file] ??= {};
  found[file][rule] = (found[file][rule] ?? 0) + 1;
};

// deno check prints each error as "TS2345 [ERROR]: message ... at file:///path:line:col".
// Returns { found: { file: { TS2345: 2 } }, count, total } where total is Deno's own
// "Found N errors." (0 when it found none).
export function parseCheck(text, root = ROOT) {
  const found = {};
  let count = 0;
  for (const [, rule, path] of text.matchAll(/\b(TS\d+) \[ERROR\]:[\s\S]*?\bat file:\/\/(\S+?):\d+:\d+/g)) {
    add(found, relative(root, decodeURIComponent(path)), rule);
    count++;
  }
  const total = Number(text.match(/Found (\d+) errors?\./)?.[1] ?? 0);
  return { found, count, total };
}

// deno lint --json: { diagnostics: [{ filename: "file:///path", code: "no-explicit-any" }], errors: [] }
export function parseLint(json, root = ROOT) {
  const found = {};
  for (const d of json.diagnostics) add(found, relative(root, decodeURIComponent(d.filename.replace(/^file:\/\//, ""))), d.code);
  return { found, broken: json.errors.map((e) => `${e.file_path}: ${e.message}`) };
}

export const merge = (...lists) => {
  const all = {};
  for (const list of lists) for (const [file, rules] of Object.entries(list)) for (const [rule, n] of Object.entries(rules)) {
    all[file] ??= {};
    all[file][rule] = (all[file][rule] ?? 0) + n;
  }
  return all;
};

// Lines saying what is new and what was fixed, compared with KNOWN. Empty when they match.
export function compare(found, known = KNOWN) {
  const lines = [];
  const files = [...new Set([...Object.keys(found), ...Object.keys(known)])].sort();
  for (const file of files) {
    const rules = [...new Set([...Object.keys(found[file] ?? {}), ...Object.keys(known[file] ?? {})])].sort();
    for (const rule of rules) {
      const now = found[file]?.[rule] ?? 0, was = known[file]?.[rule] ?? 0;
      if (now > was) lines.push(`new: ${file} breaks ${rule} ${now - was} more time${now - was === 1 ? "" : "s"} (${now} now, ${was} known). Fix it there.`);
      if (now < was) lines.push(`fixed: ${file} breaks ${rule} ${now} time${now === 1 ? "" : "s"} now, not ${was}. Lower it in KNOWN (scripts/check-functions.mjs) and KNOWN_GAPS.functionProblems.`);
    }
  }
  return lines;
}

export const total = (list) => Object.values(list).reduce((sum, rules) => sum + Object.values(rules).reduce((a, b) => a + b, 0), 0);

const deno = (args) => spawnSync(resolve(ROOT, "node_modules/.bin/deno"), args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

function main() {
  // The functions import the shared website files from _shared, which only npm run functions:shared makes.
  const copy = spawnSync(process.execPath, ["scripts/sync-shared.mjs", "--copy-only"], { cwd: ROOT, encoding: "utf8" });
  if (copy.status !== 0) { console.error(copy.stderr); return 1; }

  const entries = readdirSync(resolve(ROOT, FUNCTIONS)).filter((name) => !name.startsWith("_") && existsSync(resolve(ROOT, FUNCTIONS, name, "index.ts")));
  // Each function names its outside packages in its own deno.json (Supabase deploys that file
  // with it), so each is type checked with its own.
  //
  // If you do this: import "npm:..." or "jsr:..." straight in a function
  // Then this happens: deno lint's no-import-prefix fails. Name the package in that function's
  // deno.json "imports" and import it by its name.
  const check = { found: {}, count: 0 };
  for (const name of entries) {
    const dir = `${FUNCTIONS}/${name}`;
    if (!existsSync(resolve(ROOT, dir, "deno.json"))) { console.error(`${dir} has no deno.json: it names the packages the function imports`); return 1; }
    const typed = deno(["check", "--config", `${dir}/deno.json`, `${dir}/index.ts`]);
    const one = parseCheck(`${typed.stdout}${typed.stderr}`);
    // A failure that isn't a type error (a missing file, no network) would count as 0 problems, so it stops here.
    if (typed.status !== 0 && (one.count === 0 || one.count !== one.total)) {
      console.error(`deno check of ${dir} failed without a type error this script can read:\n${typed.stdout}${typed.stderr}`);
      return 1;
    }
    check.found = merge(check.found, one.found);
    check.count += one.count;
  }

  const linted = deno(["lint", "--json", `--ignore=${MADE.join(",")}`, FUNCTIONS]);
  let lint;
  try { lint = parseLint(JSON.parse(linted.stdout)); } catch { console.error(`deno lint failed:\n${linted.stdout}${linted.stderr}`); return 1; }
  if (lint.broken.length) { console.error(`deno lint couldn't read:\n${lint.broken.join("\n")}`); return 1; }

  const found = merge(check.found, lint.found);
  const lines = compare(found);
  console.log(`Server functions: ${entries.length} checked, ${check.count} type errors and ${total(lint.found)} code checker problems (${total(KNOWN)} known).`);
  if (lines.length) { console.error(lines.join("\n")); return 1; }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
