// GitHub checks (STANDARDS 14): the workflow files and Dependabot's settings, read as text. Each
// function takes a file's text and returns what breaks a rule, so tests/github-check.test.js can
// feed it made-up workflows and tests/standards.test.js runs it on the real ones.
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
