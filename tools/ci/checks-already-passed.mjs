#!/usr/bin/env node
// Whether ci.yml has already passed on this exact source TREE in a pull_request run, so that the
// push-to-main run can skip its test jobs and go straight to deploy.
//
//   node tools/ci/checks-already-passed.mjs   writes verified=true|false (and run=<url>) to GITHUB_OUTPUT
//
// ⚠️ WHY THIS EXISTS. Every PR ran the full pipeline (~5–7 min), and then its merge ran the same
// gates again on main before deploying. A pull_request run does not test the branch: it tests
// `refs/pull/N/merge`, the PR merged into main AS IT WAS. A squash merge, a merge commit, or a local
// fast-forward onto that same main all produce a commit with the IDENTICAL tree. So when main has not
// moved between the PR's last green run and the merge, the push run would re-test byte-identical
// sources, and this lets it skip.
//
// The PR run records its pass in ci.yml's `record-pass` job, which needs EVERY gate job and uploads
// an artifact named `checks-passed-<tree hash>`, so the artifact exists only if every gate passed.
// This script looks that name up for the tree of the commit being deployed.
//
// ⚠️ WHAT THE GATE NOW MEANS: "this exact tree passed ci.yml", no longer "this commit passed on
// main". Equal trees mean equal sources, lockfiles AND workflow definition — ci.yml is in the tree,
// so a PR cannot weaken the gate for its own merge without that weakened ci.yml landing on main too.
// What equal trees do NOT cover: a test that depends on the date, the network or luck gets one fewer
// run to show itself.
//
// ⚠️ TRUST. An artifact's NAME is written by whatever workflow file the run used, so a run could
// upload a name for a tree it never tested. Anyone able to do that can already push to main directly,
// so this adds no new path to production — with one exception it closes: a run from a FORK's head
// repository is never accepted.
//
// ⚠️ IT FAILS TOWARD RUNNING THE CHECKS. Any doubt — no artifact, an expired one, a run still in
// progress, a GitHub API error — answers verified=false and every gate runs, exactly as before this
// existed. It never fails the job: a blip here costs five minutes, not a deploy.

import { execFileSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The prefix ci.yml's upload step and this lookup share. */
export const ARTIFACT_PREFIX = 'checks-passed-';

/** The workflow whose pull_request runs count. */
export const CI_WORKFLOW_PATH = '.github/workflows/ci.yml';

/**
 * @typedef {{
 *   id: number,
 *   name: string,
 *   expired: boolean,
 *   workflow_run?: { id?: number, repository_id?: number, head_repository_id?: number } | null,
 * }} Artifact
 * @typedef {{ id: number, event: string, path: string, status: string, conclusion: string | null, html_url?: string }} Run
 */

/** @param {string} tree */
export const artifactName = (tree) => `${ARTIFACT_PREFIX}${tree}`;

/**
 * The run that proves `tree` passed, or null. Pure: the API reads are passed in.
 *
 * @param {{ tree: string, artifacts: Artifact[], runOf: (id: number) => Run }} input
 * @returns {Run | null}
 */
export function provingRun({ tree, artifacts, runOf }) {
  if (!/^[0-9a-f]{40}$/.test(tree)) return null;
  for (const artifact of artifacts) {
    if (artifact.name !== artifactName(tree) || artifact.expired) continue;
    const origin = artifact.workflow_run;
    if (!origin?.id || origin.repository_id == null || origin.head_repository_id !== origin.repository_id) continue;
    const run = runOf(origin.id);
    if (
      run.event === 'pull_request' &&
      // A run's `path` can carry a `@ref` suffix (e.g. ".github/workflows/ci.yml@refs/pull/1/merge").
      run.path?.split('@')[0] === CI_WORKFLOW_PATH &&
      run.status === 'completed' &&
      run.conclusion === 'success'
    ) {
      return run;
    }
  }
  return null;
}

/** @param {string} cmd @param {string[]} args */
function runCommand(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** @param {string} path */
function ghApi(path) {
  return JSON.parse(runCommand('gh', ['api', path]));
}

/** @param {string} key @param {string} value */
function output(key, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
  const tree = runCommand('git', ['rev-parse', 'HEAD^{tree}']).trim();
  const { artifacts = [] } = ghApi(`repos/${repo}/actions/artifacts?name=${artifactName(tree)}&per_page=100`);
  const run = provingRun({ tree, artifacts, runOf: (id) => ghApi(`repos/${repo}/actions/runs/${id}`) });

  if (!run) {
    console.log(`No passing pull_request run of ci.yml has tested tree ${tree}; running every gate.`);
    output('verified', 'false');
    return;
  }
  const url = run.html_url ?? `run ${run.id}`;
  const line = `Test jobs skipped: tree ${tree.slice(0, 12)} already passed every gate in ${url}.`;
  console.log(line);
  output('verified', 'true');
  output('run', url);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ⏭️ ${line}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`::warning::Could not look for an earlier pass (${message.split('\n')[0]}); running every gate.`);
    output('verified', 'false');
  }
}
