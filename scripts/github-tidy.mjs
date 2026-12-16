// Pull requests and branches stay tidy (STANDARDS GitHub 6 and 7), run by
// .github/workflows/tidy.yml. The rules themselves are in github-check.mjs.
//
//   node scripts/github-tidy.mjs pr-text   the pull request's description (PR_BODY, PR_AUTHOR)
//   node scripts/github-tidy.mjs tidy      every branch (from git) and the open pull requests
//                                          (from GitHub: GITHUB_REPOSITORY, GH_TOKEN)
//   node scripts/github-tidy.mjs clean     deletes the branches branchesToClean() picks (the
//                                          "Clean old branches" button, clean-branches.yml)
//
// If you do this: open a pull request with no "NOD-" issue or no "## Suggestions" heading
// Then this happens: "pr-text" fails and says which is missing. Edit the description and it runs
// again.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { branchesToClean, prTextProblems, untidy } from "./github-check.mjs";

// Prints the result, adds it to the run's summary page on GitHub, and fails when there is any.
function report(title, problems) {
  const lines = problems.length ? [`### ${title}: ${problems.length} to fix`, ...problems.map((p) => `- ${p}`)] : [`### ${title}: all tidy`];
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  if (problems.length) process.exitCode = 1;
}

// Every branch on GitHub with its last commit and that commit's time (the workflow fetched them all
// first).
function branches() {
  const out = execFileSync("git", ["for-each-ref", "--format=%(refname:lstrip=3) %(objectname) %(committerdate:unix)", "refs/remotes/origin"], { encoding: "utf8" });
  return out.trim().split("\n").map((line) => line.split(" "))
    .filter(([name]) => name && name !== "HEAD").map(([name, sha, at]) => ({ name, sha, at: Number(at) * 1000 }));
}

// One ask to GitHub's API for this repository. Only api.github.com, never a redirect.
async function github(path, method = "GET") {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token } = process.env;
  const res = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    method,
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
    redirect: "error",
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${method} ${path}`);
  return method === "GET" ? res.json() : null;
}

async function openPrs() {
  return (await github("pulls?state=open&per_page=100")).map((pr) => ({ number: pr.number, head: pr.head.ref, updatedAt: Date.parse(pr.updated_at) }));
}

// The merged pull requests, newest 1,000: which branch and which last commit each merged.
async function mergedPrs() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const prs = await github(`pulls?state=closed&per_page=100&page=${page}`);
    all.push(...prs.filter((pr) => pr.merged_at).map((pr) => ({ head: pr.head.ref, sha: pr.head.sha })));
    if (prs.length < 100) break;
  }
  return all;
}

// Deletes each branch the rules pick, and lists them (with their last commit, to bring one back).
async function clean() {
  const all = branches();
  const names = branchesToClean(all, await openPrs(), await mergedPrs(), Date.now());
  for (const name of names) await github(`git/refs/heads/${name}`, "DELETE");
  const shas = new Map(all.map((b) => [b.name, b.sha]));
  report("Deleted branches", []);
  console.log(names.map((n) => `- ${n} (last commit ${shas.get(n)})`).join("\n") || "Nothing to delete.");
}

const mode = process.argv[2];
if (mode === "pr-text") report("Pull request description", prTextProblems(process.env.PR_BODY, process.env.PR_AUTHOR));
else if (mode === "tidy") report("Branches and pull requests", untidy(branches(), await openPrs(), Date.now()));
else if (mode === "clean") await clean();
else {
  console.error("Say what to do: pr-text, tidy or clean.");
  process.exitCode = 2;
}
