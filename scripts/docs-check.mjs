// Docs checks (STANDARDS 9): does what the docs say still match the repo? Each function takes
// plain text (and, for paths, a "does this exist?" question), so tests/checks/docs.test.js can feed
// them made-up docs as well as the real ones.
//
// If you do this: name a file in a doc that was renamed or deleted (`src/ai/claude.js`)
// Then this happens: tests/checks/docs.test.js fails and names the doc, the line and the path.

// Where a path in the docs may start from: the repo top, src/ (docs say `ui/app/app.js` for
// src/ui/app/app.js) or supabase/functions/ (`catalog-import/index.ts`).
export const PATH_ROOTS = ["", "src/", "supabase/functions/"];
const FILE = /^[\w.\-/]+\.(js|mjs|ts|sql|md|css|html|json|yml|webmanifest)$/;

// Docs 1: paths in code marks (`like/this.js`) that point nowhere. A path counts when it has a
// folder in it and a file ending; built files (dist/), web addresses (/terms.html) and patterns
// (*, <id>, ...) don't.
// docs: [{ name, text }]; exists(path) says whether the repo has it. Returns ["doc:line: path"].
//
// If you do this: skip every path that starts with src/, because those are "obviously" checked by the code map
// Then this happens: a doc can keep sending people to a file that's gone, which is how
// `src/ai/claude.js` stayed in the docs for two days after the AI code was deleted.
export function missingPaths(docs, exists) {
  const out = [];
  for (const { name, text } of docs) {
    text.split("\n").forEach((line, i) => {
      for (const [, path] of line.matchAll(/`([^`\s]+)`/g)) {
        if (!path.includes("/") || !FILE.test(path) || /^(dist\/|\/|https?:)/.test(path) || path.includes("...")) continue;
        if (!PATH_ROOTS.some((root) => exists(root + path))) out.push(`${name}:${i + 1}: ${path}`);
      }
    });
  }
  return out;
}

// Docs 1: files and folders README's map (its first ``` block) names that don't exist. A map
// line is an indented name with a dot or a closing slash; deeper lines sit inside the folder above.
export function missingMapEntries(readme, exists) {
  const map = readme.split("```")[1] || "";
  const folders = [], out = [];
  for (const line of map.split("\n")) {
    const m = line.match(/^( *)([\w.\-/]+)(?: {2,}|$)/);
    if (!m || !(m[2].includes(".") || m[2].endsWith("/"))) continue;
    const depth = m[1].length;
    while (folders.length && folders.at(-1).depth >= depth) folders.pop();
    const path = folders.map((f) => f.name).join("") + m[2];
    if (!exists(path.replace(/\/$/, ""))) out.push(path);
    if (m[2].endsWith("/")) folders.push({ depth, name: m[2] });
  }
  return out;
}

// Docs 2: migration numbers README's Database section leaves out. A range ("0001-0007") counts
// for every number in it. files: ["0001_init.sql", ...].
export function unnamedMigrations(readme, files) {
  const part = readme.slice(readme.indexOf("## Database"));
  const named = new Set();
  for (const [, from, to] of part.matchAll(/\b(\d{4})(?:-(\d{4}))?\b/g)) {
    for (let n = Number(from); n <= Number(to || from); n++) named.add(n);
  }
  return files.map((f) => f.slice(0, 4)).filter((n) => !named.has(Number(n)));
}

// Docs 1: server functions README's "Server functions (...)" line and the folder disagree on.
// folders: the names in supabase/functions (shared code starts with "_" and isn't a function).
export function functionListDiff(readme, folders) {
  const line = readme.split("\n").find((l) => l.includes("Server functions (`supabase/functions/`")) || "";
  const listed = [...line.slice(0, line.indexOf(")")).matchAll(/`([\w-]+)`/g)].map(([, n]) => n);
  const real = folders.filter((n) => !n.startsWith("_"));
  return { gone: listed.filter((n) => !real.includes(n)).sort(), unnamed: real.filter((n) => !listed.includes(n)).sort() };
}

// Docs 2: the setup doc's "Last checked against the live list" line, which whoever applies a
// migration moves to the newest file in the same sitting. Returns the name it gives, or "".
export function lastChecked(text) {
  return text.match(/Last checked against the live list[^*]*\*\*([\w-]+)\*\*/)?.[1] || "";
}

// Docs 3: migrations from number `from` on that change who can read or write (a rule, a grant,
// a SECURITY DEFINER function, Row Level Security) but that docs/security.md never names by number.
// migrations: [{ file, sql }]; page: the text of docs/security.md.
//
// If you do this: start `from` at 1
// Then this happens: twenty old migrations from before the rule fail at once. The check starts
// at 0037, where docs/security.md was last brought fully up to date (Dec 16 2026).
export function unlistedRuleChanges(migrations, page, from = 37) {
  return migrations.filter(({ file, sql }) => Number(file.slice(0, 4)) >= from && changesRules(sql) && !page.includes(file.slice(0, 4))).map(({ file }) => file);
}

// Does this SQL change who can read or write? A rule, a grant, a SECURITY DEFINER function or
// Row Level Security, outside comments. Also used by scripts/security-docs-check.mjs.
export const changesRules = (sql) => /\b(create|alter|drop) policy\b|\bgrant\b|\brevoke\b|security definer|row level security/i.test(sql.replace(/--[^\n]*/g, ""));

// Docs 4: exact catalog counts that go stale ("9,789 movies"). The catalog lives between 5,000
// (the Library cap) and 12,000 (the movie bot's cap); a number in there that isn't a round
// hundred needs "about" or "~" in front. Round numbers are caps and limits, which don't drift.
export function exactCounts(docs) {
  const out = [];
  for (const { name, text } of docs) {
    text.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/(about |~)?(\d{1,2},\d{3}) (movies|films)/g)) {
        const n = Number(m[2].replace(",", ""));
        if (!m[1] && n > 5000 && n < 12000 && n % 100 !== 0) out.push(`${name}:${i + 1}: ${m[2]} ${m[3]}`);
      }
    });
  }
  return out;
}
