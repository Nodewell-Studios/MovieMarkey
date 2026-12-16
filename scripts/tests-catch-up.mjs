// Catches up a Tests run on main that GitHub dropped (STANDARDS Tests 11). Tests starts on main
// every 6 hours (test.yml), but GitHub quietly drops clock-started runs when it is busy: on Dec 16
// 2 of 7 came. This runs from its own workflow (tests-catch-up.yml) at four other times a day, reads
// the newest Tests run on main, and, if it is older than MAX_HOURS, starts Tests on main by hand.
//
// If you do this: make the catch-up part of test.yml
// Then this happens: a red catch-up check would stop the site publishing. It stays a separate
// workflow, and only starts Tests, never replaces it.
//
// If you do this: lower MAX_HOURS below the gap between two catch-up times (6 hours)
// Then this happens: it starts a run every time it wakes, even when Tests ran an hour ago.
import { pathToFileURL } from "node:url";

export const MAX_HOURS = 5;

// Is a new Tests run on main needed? `runs` are GitHub's workflow runs, newest first. A run on
// a pull request doesn't count (it tests a branch, not main), and a run still going does.
export function verdict(runs, now) {
  const newest = runs.find((run) => run.event !== "pull_request");
  if (!newest) return { start: true, text: "There is no Tests run on main yet, so one is started." };
  const hours = (now - Date.parse(newest.created_at)) / 3600000;
  const ago = `The newest Tests run on main started ${hours.toFixed(1)} hours ago.`;
  return hours > MAX_HOURS
    ? { start: true, text: `${ago} That is over ${MAX_HOURS} hours: GitHub dropped a run, so one is started now.` }
    : { start: false, text: `${ago} Nothing to catch up.` };
}

async function github(path, options = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/test.yml/${path}`, {
    ...options,
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${process.env.GH_TOKEN}`, "x-github-api-version": "2022-11-28" },
  });
  if (!res.ok) throw new Error(`GitHub said ${res.status} to /${path}`);
  return res;
}

async function main() {
  const { workflow_runs: runs } = await (await github("runs?branch=main&per_page=20")).json();
  const { start, text } = verdict(runs, Date.now());
  console.log(text);
  if (!start) return;
  await github("dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
  console.log("::warning title=Tests catch-up::A clock-started Tests run was dropped, so Tests was started by hand.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
