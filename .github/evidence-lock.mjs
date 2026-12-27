/**
 * Holds a pull request that changes CTY's independent evidence until the
 * maintainer has looked at the change and labelled it. evidence-lock.json
 * says what is locked and why.
 *
 * A test that fails stops a change by itself. This is for the other case: a
 * change to the code and to the evidence it is judged by, together, which
 * leaves every test green. It doesn't say the change is wrong, only that
 * someone has to have seen it.
 *
 * The label covers the commits it was given for. Any new push takes it off.
 *
 * `--explain` reads GitHub's list of changed files from standard input and
 * prints which are locked, without calling GitHub.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LOCK = JSON.parse(readFileSync(new URL("./evidence-lock.json", import.meta.url), "utf8"));

/** "dir/" covers everything under it, a trailing "*" any ending, and anything else one file. */
export function covers(pattern, file) {
  if (pattern.endsWith("/")) return file.startsWith(pattern);
  if (pattern.endsWith("*")) return file.startsWith(pattern.slice(0, -1));
  return file === pattern;
}

/** The locked files among GitHub's changed files, each with why it is locked. */
export function lockedChanges(files, lock = LOCK) {
  const hits = [];
  for (const { filename, status, previous_filename: previous } of files) {
    // A rename takes the file away from its old path, as deleting it would.
    const touched = [{ path: filename, status: status === "renamed" || status === "copied" ? "added" : status }];
    if (status === "renamed") touched.push({ path: previous, status: "removed" });
    for (const { path, status } of touched) {
      const group = lock.groups.find((g) => g.paths.some((p) => covers(p, path)));
      if (group && !(group.addingIsFree && status === "added")) hits.push({ path, status, why: group.why });
    }
  }
  return hits;
}

/** Whether an approval already given still stands: labels and wording can change, commits and target can't. */
export const keepsApproval = (action, retargeted) =>
  action === "labeled" || action === "unlabeled" || (action === "edited" && !retargeted);

export function report(hits) {
  if (!hits.length) return "No locked evidence is changed.";
  const lines = [];
  for (const why of new Set(hits.map((h) => h.why))) {
    lines.push(`**${why}**`, ...hits.filter((h) => h.why === why).map((h) => `- \`${h.path}\` (${h.status})`), "");
  }
  return lines.join("\n").trimEnd();
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token, PR, ACTION, RETARGETED, GITHUB_STEP_SUMMARY: summary } = process.env;
  const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const keeps = keepsApproval(ACTION, RETARGETED === "true");
  const call = async (path, method = "GET") => {
    const response = await fetch(`${api}/repos/${repo}/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    });
    if (method === "DELETE" && response.status === 404) return null; // The label wasn't there.
    if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${path}`);
    return response.json();
  };
  const files = [];
  for (let page = 1, got; page === 1 || got.length === 100; page++) {
    got = await call(`pulls/${PR}/files?per_page=100&page=${page}`);
    files.push(...got);
  }
  // GitHub lists at most 3,000 files, so a longer list could hide a locked one.
  const { changed_files: expected } = await call(`pulls/${PR}`);
  if (files.length !== expected) throw new Error(`GitHub listed ${files.length} of ${expected} changed files.`);

  const hits = lockedChanges(files);
  let approved = false;
  if (hits.length && keeps) {
    const labels = await call(`issues/${PR}/labels?per_page=100`);
    approved = labels.some((l) => l.name === LOCK.label);
  } else if (!keeps) {
    await call(`issues/${PR}/labels/${encodeURIComponent(LOCK.label)}`, "DELETE");
  }
  const verdict = !hits.length ? "" : approved
    ? `\n\nApproved with the \`${LOCK.label}\` label.`
    : `\n\nThe maintainer reviews these changes and adds the \`${LOCK.label}\` label. A new push takes it off.`;
  const text = report(hits) + verdict;
  console.log(text);
  if (summary) appendFileSync(summary, `${text}\n`);
  if (hits.length && !approved) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--explain") {
    console.log(JSON.stringify(lockedChanges(JSON.parse(readFileSync(0, "utf8")))));
  } else {
    await main();
  }
}
