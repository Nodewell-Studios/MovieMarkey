// How long the whole Tests run took on GitHub (STANDARDS Tests 5: under 6 minutes).
// Runs as the last step of test.yml's gate job, which waits for every other job, so the clock
// runs from the moment this run's first job started to now. Time spent waiting in GitHub's
// queue before the first job starts doesn't count.
//
// If you do this: make a red result on main
// Then this happens: pages.yml stops publishing the site until a green run. So on main a slow
// run only warns; on a pull request it fails, and the pull request is where it gets fixed.
//
// If you do this: see the warning (4:30 or more) on main for several runs in a row
// Then this happens next: the next slow test tips pull requests over 6 minutes. Add a machine
// to the shard list in test.yml (at most 6), or make the slowest test file faster.
import { pathToFileURL } from "node:url";

export const WARN_AT = 270; // 4:30
export const LIMIT = 360; // 6:00

export const mmss = (seconds) => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

// What to say about a run that took `seconds`: { level: "ok" | "warn" | "fail", text }.
export function verdict(seconds, event) {
  const took = `The whole suite took ${mmss(seconds)} on GitHub (the limit is ${mmss(LIMIT)}).`;
  if (seconds > LIMIT) {
    return event === "pull_request"
      ? { level: "fail", text: `${took} Make the slowest test file faster, or add a machine in test.yml.` }
      : { level: "warn", text: `${took} Over the limit on main: the next pull request will fail on time.` };
  }
  if (seconds >= WARN_AT) return { level: "warn", text: `${took} Getting close: see the slowest files in the shard logs.` };
  return { level: "ok", text: took };
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt = "1", GITHUB_EVENT_NAME: event, GH_TOKEN: token } = process.env;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28" },
  });
  if (!res.ok) throw new Error(`GitHub said ${res.status} when asked for this run's jobs`);
  const { jobs } = await res.json();
  const first = Math.min(...jobs.map((j) => Date.parse(j.started_at)).filter(Number.isFinite));
  const { level, text } = verdict((Date.now() - first) / 1000, event);
  if (level === "ok") console.log(text);
  else console.log(`::${level === "fail" ? "error" : "warning"} title=Tests run time::${text}`);
  if (level === "fail") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
