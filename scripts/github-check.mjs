// GitHub checks (STANDARDS 14): the workflow files and Dependabot's settings, read as text. Each
// function takes a file's text and returns what breaks a rule, so tests/checks/github-check.test.js can
// feed it made-up workflows and tests/checks/standards.test.js runs it on the real ones.
//
// If you do this: parse the workflows with a YAML package here
// Then this happens: knip fails ("unlisted dependency"), because yaml only comes in through
// another package. Plain text is enough for these rules.

// The jobs of a workflow as [name, text]: a job is a line with two spaces, a name and a colon
// under `jobs:`.
export function jobsOf(text) {
  const at = text.search(/^jobs:/m);
  if (at < 0) return [];
  return text.slice(at).split(/^ {2}(?=[\w-]+:\s*$)/m).slice(1).map((job) => [job.split(":")[0], job]);
}

// GitHub 4: does the workflow name its rights at the top?
export const namesRights = (text) => /^permissions:/m.test(text);

// GitHub 4: the jobs with no time limit. A job that calls another workflow (`uses:`) gets the
// other workflow's limits.
export const jobsWithoutLimit = (text) => jobsOf(text).filter(([, job]) => !/^ {4}(timeout-minutes|uses):/m.test(job)).map(([name]) => name);

// GitHub 5: `git push` lines that can land on main: naming main or HEAD, or naming no branch.
export function pushesToMain(text) {
  const pushes = text.split("\n").map((line) => line.trim()).filter((line) => /\bgit push\b/.test(line));
  return pushes.filter((line) => /\b(main|HEAD)\b/.test(line) || /git push(\s+--?[\w-]+)*(\s+origin)?\s*$/.test(line));
}

// GitHub 2: the package kinds Dependabot checks every week.
export function weeklyUpdates(config) {
  return config.split(/^\s*- /m).slice(1).filter((entry) => /interval:\s*weekly/.test(entry))
    .map((entry) => entry.match(/package-ecosystem:\s*([\w-]+)/)?.[1]).filter(Boolean);
}

// GitHub 8: does the workflow start only for some paths? Then a pull request that doesn't touch
// them never gets its check, and the lock on main can't require it (it would wait forever).
export function startsOnlyForSomePaths(text) {
  const on = text.match(/^on:[\s\S]*?(?=^\S)/m)?.[0] ?? "";
  return /^\s+paths(-ignore)?:/m.test(on);
}

// GitHub 7 and Shipping 3: what a pull request's description is missing. Dependabot's own pull
// requests are let off: a robot names the package it bumps, not a Linear issue.
export function prTextProblems(body, author) {
  if (author === "dependabot[bot]") return [];
  const text = body || "";
  const problems = [];
  if (!/\bNOD-\d+\b/.test(text)) problems.push("name its Linear issue (for example \"Linear: NOD-123\")");
  if (!/^#{1,6}\s*Suggestions\b/im.test(text)) problems.push("add a \"## Suggestions\" heading with what it didn't build (or \"None\")");
  return problems;
}

const DAY = 24 * 60 * 60 * 1000;
// The bots' own branches (GitHub 5). They stay on purpose, and the movie bot runs once a month.
export const BOT_BRANCHES = ["movie-bot-data", "tmdb-scores-data"];

// GitHub 6 and 7: branches with no open pull request whose last change is over 14 days old, and
// open pull requests with no update for over 7 days. Times are in milliseconds.
// branches: [{ name, at }]; prs: [{ number, head, updatedAt }].
export function untidy(branches, prs, now) {
  const days = (at) => Math.floor((now - at) / DAY);
  const withPr = new Set(prs.map((pr) => pr.head));
  const lonely = branches.filter((b) => b.name !== "main" && !BOT_BRANCHES.includes(b.name) && !withPr.has(b.name) && now - b.at > 14 * DAY);
  const quiet = prs.filter((pr) => now - pr.updatedAt > 7 * DAY);
  return [
    ...lonely.map((b) => `branch ${b.name}: no open pull request, last changed ${days(b.at)} days ago (delete it)`),
    ...quiet.map((pr) => `pull request #${pr.number}: no update for ${days(pr.updatedAt)} days (merge it, close it or say why it waits)`),
  ];
}

// The "Clean old branches" button: which branches to delete. A branch goes when its pull request
// was merged and nothing was added after (its last commit is the one that merged), or when
// untidy() would list it. main, the bots' branches and branches with an open pull request stay.
// branches: [{ name, sha, at }]; prs: open, [{ head }]; merged: [{ head, sha }].
export function branchesToClean(branches, prs, merged, now) {
  const withPr = new Set(prs.map((pr) => pr.head));
  const done = new Set(merged.map((pr) => `${pr.head} ${pr.sha}`));
  const old = new Set(untidy(branches, [], now).map((line) => line.split(" ")[1].replace(/:$/, "")));
  return branches.filter((b) => b.name !== "main" && !BOT_BRANCHES.includes(b.name) && !withPr.has(b.name))
    .filter((b) => done.has(`${b.name} ${b.sha}`) || old.has(b.name)).map((b) => b.name);
}
