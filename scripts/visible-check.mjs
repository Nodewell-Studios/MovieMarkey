// Did anything you can see change? (STANDARDS Tests 13.) A pull request that only tidies code
// (splits a file, removes dead code) must leave every screen exactly as it was. This opens the
// screens twice, once with main's code and once with this branch's, and compares them.
//
//   node scripts/visible-check.mjs                 compare this branch with origin/main
//   node scripts/visible-check.mjs --base <ref>    compare with another starting point
//
// How:
// 1. It builds main's code in a copy (git worktree) and this branch's code here. If the two
//    builds are byte for byte the same, nothing can look different, and it stops there.
// 2. Otherwise it walks the same screens in both (the "journeys" below): a brand-new person, a
//    member with a Library and friends, the page while the database hasn't answered, and the
//    sign-in screen. Both get the same movie file (this branch's), so only the code differs.
// 3. Each screen is opened under fake time: the clock starts at 1 Jan 2026 12:00 UTC and only
//    moves when this script moves it, 16 ms a frame; Math.random and randomUUID are fixed. So a
//    screen comes out the same every time (verified across separate runs, facts F27).
// 4. A screen is written out as an outline (one line per element: its tag, its attributes, its
//    own words) and the two outlines are compared. The report shows where each differs.
//
// The styles can't be compared this way (jsdom doesn't lay out the page): when only CSS
// changed, the report says so.
//
// 5. When a screen differs, the pull request must say so (Titus's choice, Dec 14 2026): a line in
//    its description, "Visible change: <what people will see>". Without one, the check fails.
//    GitHub hands the description over as PR_BODY (.github/workflows/visible.yml); run by hand,
//    without it, the check only reports.
//
// If you do this: change what a screen shows in a pull request meant to change nothing
// Then this happens: this check lists the screens that differ and where, and fails.
//
// If you do this: change a screen on purpose and leave the description as it is
// Then this happens: the check fails too. Add the "Visible change:" line; editing the
// description starts the check again.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mock } from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage, websitePage } from "../tests/built-page.js";
import { fakeWorld } from "../tests/browser/in-page.js";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const START = Date.UTC(2026, 0, 1, 12);
const FRAME = 16;

// --- one screen as an outline ------------------------------------------------------------------
const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);
const words = (s) => s.replace(/\s+/g, " ").trim();

// One line per element, indented by depth: tag, then its attributes (sorted), then its own words.
export function outline(el, depth = 0, out = []) {
  if (SKIP.has(el.tagName)) return out;
  const attrs = [...el.attributes].map((a) => `${a.name}="${words(a.value)}"`).sort().join(" ");
  const own = words([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(" "));
  out.push(`${"  ".repeat(depth)}<${el.tagName.toLowerCase()}${attrs ? ` ${attrs}` : ""}>${own ? ` ${own}` : ""}`);
  for (const child of el.children) outline(child, depth + 1, out);
  return out;
}

// Where two outlines differ: null when they're the same, else the lines around the first
// difference ({ line, main: [...], branch: [...] }), at most `room` lines each.
export function difference(a, b, room = 12) {
  if (a.length === b.length && a.every((l, i) => l === b[i])) return null;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  return { line: start + 1, main: a.slice(start, Math.min(endA, start + room)), branch: b.slice(start, Math.min(endB, start + room)), more: Math.max(endA - start, endB - start) > room };
}

// --- a page under fake time ------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Opens `html` with the clock stopped. setUp(window) runs before the page's own code.
// Returns { window, doc, frames(n), seconds(n), errors, close() }: frames moves the clock 16 ms
// at a time; seconds moves it n seconds, 100 ms at a time (for a screen left alone a long while,
// tests/app-idle.test.js).
//
// If you do this: move the clock a whole second at a time
// Then this happens: a timer that repeats every half second runs once a second instead (the
// fake clock runs a repeating timer at most once per move), so the billboard looks half as fast.
export function frozenPage(html, setUp = () => {}) {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: START });
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(words(String(e?.message || e)).slice(0, 160)));
  const { window } = new JSDOM(html, {
    url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.Date = Date;
      w.Math.random = mulberry32(1);
      let n = 0;
      try { w.crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; } catch { /* no crypto here */ }
      try { Object.defineProperty(w.performance, "now", { value: () => Date.now() - START, configurable: true }); } catch { /* read-only */ }
      setUp(w);
    },
  });
  const turn = () => new Promise((r) => setImmediate(r));
  return {
    window, doc: window.document, errors,
    async frames(n) { for (let i = 0; i < n; i++) { mock.timers.tick(FRAME); await turn(); await turn(); } },
    async seconds(n) { for (let i = 0; i < n * 10; i++) { mock.timers.tick(100); await turn(); } },
    close() { window.close(); mock.timers.reset(); },
  };
}

// --- the journeys -------------------------------------------------------------------------------
// Each step: [name, act(page)]. After each act the page gets 2 s of fake time to settle, then it
// is written out. The same steps run on both builds.
const SETTLE = 125; // frames: 2 s
const go = (hash) => async (p) => { p.window.location.hash = hash; };
const tap = (sel) => async (p) => { p.doc.querySelector(sel)?.click(); };
const key = (k) => async (p) => { p.doc.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: k, bubbles: true })); };
const type = (sel, text) => async (p) => {
  const box = p.doc.querySelector(sel);
  if (!box) return;
  box.focus();
  box.value = text;
  box.dispatchEvent(new p.window.Event("input", { bubbles: true }));
};
const TABS = ["home", "search", "library", "friends", "taste", "stats", "diary", "series", "marathon", "share"];

export const JOURNEYS = {
  // A brand-new person: nothing saved yet.
  "new person": { page: "test", setUp: () => {}, steps: [["start", async () => {}], ...TABS.map((t) => [`#${t}`, go(`#${t}`)])] },
  // A member with a Library, two friends, their reviews and a recommendation (tests/browser/in-page.js).
  member: {
    page: "test",
    setUp: (w) => w.eval(`(${fakeWorld})()`),
    steps: [
      ["start", async () => {}],
      ...TABS.slice(1).map((t) => [`#${t}`, go(`#${t}`)]),
      ["a friend's page", go("#friends/u_sam")],
      ["Friends: the friends list", async (p) => { await go("#friends")(p); await p.frames(SETTLE); await tap('[data-fr-view="list"]')(p); }],
      ["Friends: the feed", tap('[data-fr-view="feed"]')],
      ["a person's page", go("#person/christopher-nolan")],
      ["Library: Marked", async (p) => { await go("#library")(p); await p.frames(SETTLE); await tap('[data-lib="want"]')(p); }],
      ["Search: typed heat", async (p) => { await go("#search")(p); await p.frames(SETTLE); await type("#q", "heat")(p); }],
      ["Taste: Customize", async (p) => { await go("#taste")(p); await p.frames(SETTLE); await tap('[data-action="profile-edit"]')(p); }],
      ["Home again", go("#home")],
      ["the bell", tap("#bell")],
      ["the bell closed", key("Escape")],
      ["a movie opened", tap("#view [data-open]")],
      ["the movie closed", key("Escape")],
      ["Settings", tap('[data-action="settings-open"]')],
      ["What we store", tap('[data-action="privacy"]')],
    ],
  },
  // Signed in, but the database never answers: the loading screen.
  "database not answering": { page: "test", setUp: (w) => { w.fakeDb = { use: () => new Promise(() => {}) }; }, steps: [["start", async () => {}]] },
  // Nobody signed in.
  "signed out": { page: "website", setUp: () => {}, steps: [["start", async () => {}]] },
};

// Every screen of the journeys named (all by default), from one build: [{ journey, step, lines, errors }].
export async function walk(from, movies, names = Object.keys(JOURNEYS)) {
  const out = [];
  for (const name of names) {
    const j = JOURNEYS[name];
    const html = j.page === "website" ? await websitePage(from) : await testPage({ from, movies });
    const p = frozenPage(html, j.setUp);
    try {
      for (const [step, act] of j.steps) {
        await act(p);
        await p.frames(SETTLE);
        out.push({ journey: name, step, lines: outline(p.doc.body), errors: [...p.errors] });
      }
    } finally {
      p.close();
    }
  }
  return out;
}

// --- comparing two builds ------------------------------------------------------------------------
const git = (args, cwd = ROOT) => spawnSync("git", args, { cwd, encoding: "utf8" });
function build(dir) {
  const r = spawnSync(process.execPath, ["build.mjs"], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`the build in ${dir} failed:\n${r.stderr}`);
  // A base from before NOD-540 built into dist/v2: give it the new name. The next pull request
  // takes this out again.
  if (!existsSync(join(dir, "dist/site")) && existsSync(join(dir, "dist/v2"))) renameSync(join(dir, "dist/v2"), join(dir, "dist/site"));
}
// The built files, each with a fingerprint of its bytes: { "assets/app.<x>.js": sha, ... }.
function builtFiles(dir) {
  const out = {};
  const each = (sub) => {
    for (const n of readdirSync(join(dir, "dist/site", sub), { withFileTypes: true })) {
      const rel = sub ? `${sub}/${n.name}` : n.name;
      if (n.isDirectory()) each(rel);
      else out[rel.replace(/\.[0-9a-f]{12}\./, ".")] = createHash("sha256").update(readFileSync(join(dir, "dist/site", rel))).digest("hex");
    }
  };
  each("");
  return out;
}

// The "Visible change:" line in a pull request's description (a list dash or bold around the
// words is fine): the words after it, or null when there is none or it says nothing.
export function okLine(body) {
  const m = String(body ?? "").match(/^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?Visible change:(?:\*\*)?[ \t]*(\S.*)$/im);
  return m ? m[1].trim() : null;
}

// How many screens differ, and the description (undefined: not on a pull request) -> { ok, lines }.
export function gate(differ, body) {
  if (!differ) return { ok: true, lines: [] };
  if (body === undefined) return { ok: true, lines: ["", "Not on a pull request, so there is no description to read: reported only."] };
  const said = okLine(body);
  if (said) return { ok: true, lines: ["", `OK'd by the pull request's description: "Visible change: ${said}"`] };
  return { ok: false, lines: ["", `${differ} ${differ === 1 ? "screen looks" : "screens look"} different from main's, and the pull request doesn't say so.`,
    "Meant? Add a line to the pull request's description: `Visible change: <what people will see>`. Editing the description runs this check again.",
    "Not meant? Something changed by accident: the lines above show where."] };
}

function report(lines) {
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

async function main(args) {
  const i = args.indexOf("--base"), against = i === -1 ? "origin/main" : args.splice(i, 2)[1];
  const base = git(["merge-base", against, "HEAD"]).stdout.trim();
  if (!base) { console.error(`can't find where this branch left ${against} (git fetch it first)`); return 1; }
  const copy = mkdtempSync(join(tmpdir(), "mm-main-"));
  try {
    if (git(["worktree", "add", "--detach", copy, base]).status !== 0) throw new Error(`git worktree add failed for ${base}`);
    if (!existsSync(join(copy, "node_modules"))) symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"), "dir");
    build(copy);
    build(ROOT);
    const before = builtFiles(copy), after = builtFiles(ROOT);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => before[f] !== after[f]).sort();
    const head = ["## Visible change check (STANDARDS Tests 13)", ""];
    if (!changed.length) { report([...head, "The built site is byte for byte the same as main's: nothing can look different."]); return 0; }
    const codeChanged = changed.some((f) => /\.(js|html)$/.test(f) && !f.startsWith("assets/movies"));
    const notes = [`Built files that differ from main's: ${changed.join(", ")}.`];
    if (!codeChanged) { report([...head, ...notes, "", "Only styles or data changed: jsdom can't lay out the page, so look at the screens."]); return 0; }
    const moviesFrom = pathToFileURL(`${ROOT}/`);
    const mainScreens = await walk(pathToFileURL(`${copy}/`), moviesFrom);
    const branchScreens = await walk(moviesFrom, moviesFrom);
    const diffs = [];
    mainScreens.forEach((m, k) => {
      const b = branchScreens[k], d = difference(m.lines, b.lines);
      if (d) diffs.push({ where: `${m.journey}: ${m.step}`, d });
    });
    const out = [...head, ...notes, "", `Screens compared: ${mainScreens.length}. Screens that differ: ${diffs.length}.`];
    for (const { where, d } of diffs) {
      out.push("", `### ${where} (from line ${d.line})`, "", "```diff", ...d.main.map((l) => `- ${l}`), ...d.branch.map((l) => `+ ${l}`), ...(d.more ? ["  …"] : []), "```");
    }
    const newErrors = branchScreens.filter((b, k) => b.errors.length > mainScreens[k].errors.length);
    if (newErrors.length) out.push("", "Page errors this branch adds:", ...newErrors.map((b) => `- ${b.journey}: ${b.step}: ${b.errors.at(-1)}`));
    const { ok, lines } = gate(diffs.length, process.env.PR_BODY);
    report([...out, ...lines]);
    return ok ? 0 : 1;
  } finally {
    git(["worktree", "remove", "--force", copy]);
    rmSync(copy, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
