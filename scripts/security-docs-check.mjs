// STANDARDS Docs 3: every privacy or security change updates docs/security.md in the same pull
// request. On GitHub this runs on every pull request that touches the server side
// (.github/workflows/security-docs.yml, "Security doc check").
//
//   node scripts/security-docs-check.mjs                 compare this branch with origin/main
//   node scripts/security-docs-check.mjs --base <ref>    compare with another starting point
//
// It fails when the branch changes a server function (supabase/functions, or the server-side
// code in src/shared they are built from) or adds a migration that changes who can read or write,
// and docs/security.md didn't change, unless the pull request's description has a line
// "Security doc: no change because <reason>".
//
// If you do this: change what a server function lets people do and leave docs/security.md alone
// Then this happens: this check fails and names the files. Write the change down, or say why
// nothing needs writing ("Security doc: no change because only a comment changed").
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { changesRules } from "./docs-check.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DOC = "docs/security.md";
// Copies `npm run functions:shared` makes from src/logic: what they say is checked where it's written.
const MADE = [/^supabase\/functions\/_shared\//, /^supabase\/functions\/tv\/logic\.js$/, /^supabase\/functions\/catalog-fill\/catalog\.js$/];

// The changed files that need docs/security.md to change too. changed: paths from git;
// sqlOf(path): a migration's text ("" when the branch deleted it).
//
// If you do this: count the copies `npm run functions:shared` makes as server function changes
// Then this happens: every For You or taste change asks for a security note it doesn't need.
export function needsSecurityDoc(changed, sqlOf) {
  return changed.filter((path) => {
    if (MADE.some((made) => made.test(path))) return false;
    if (/^supabase\/functions\//.test(path) || /^src\/(v2|shared)\//.test(path)) return true;
    return /^supabase\/migrations\/.*\.sql$/.test(path) && changesRules(sqlOf(path));
  }).sort();
}

// The "Security doc: no change because ..." line (a list dash or bold around the words is fine):
// the reason, or null when there's no line or no reason.
export function noChangeReason(body) {
  const m = String(body ?? "").match(/^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?Security doc:(?:\*\*)?[ \t]*no change because[ \t]+(\S.*)$/im);
  return m ? m[1].trim() : null;
}

// changed: every path the branch changed; body: the description (undefined off a pull request).
export function verdict(changed, sqlOf, body) {
  const need = needsSecurityDoc(changed, sqlOf);
  if (!need.length) return { ok: true, lines: ["Nothing on the server side changed: no security note needed."] };
  if (changed.includes(DOC)) return { ok: true, lines: [`${DOC} changed with: ${need.join(", ")}`] };
  const why = noChangeReason(body);
  if (why) return { ok: true, lines: [`OK'd by the pull request's description: "Security doc: no change because ${why}"`] };
  return { ok: false, lines: [`These changed, and ${DOC} didn't:`, ...need.map((p) => `- ${p}`), "",
    `Write down what the change protects (or stops protecting) in ${DOC}, or add a line to the pull request's description:`,
    "`Security doc: no change because <reason>`. Editing the description runs this check again."] };
}

function main(args) {
  const i = args.indexOf("--base"), against = i === -1 ? "origin/main" : args[i + 1];
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const changed = git("diff", "--name-only", `${git("merge-base", against, "HEAD").trim()}...HEAD`).split("\n").filter(Boolean);
  const sqlOf = (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "");
  const { ok, lines } = verdict(changed, sqlOf, process.env.PR_BODY);
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
