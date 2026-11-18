#!/usr/bin/env node
// Whether a publish-image.yml run should build, and which commit and ref it builds (PLX-373).
//
//   node tools/ci/publish-gate.mjs   writes run, ref, sha (and reason) to GITHUB_OUTPUT
//
// A push to main no longer starts publish-image.yml. CI does: publish-image.yml listens for
// ci.yml ("CI/CD Pipeline") to COMPLETE on main (`workflow_run`), and this decides whether that
// completion earns a nightly. Prod follows the nightly channel and deploys a new one within
// minutes, so a red main must never publish:
//
// | Trigger                                   | run   | ref / sha                         |
// |-------------------------------------------|-------|-----------------------------------|
// | workflow_run, CI concluded success, from  | true  | refs/heads/main / the CI run's    |
// | a push to main in this repository         |       | head_sha (NOT GITHUB_SHA)         |
// | workflow_run, any other conclusion/event  | false |                                   |
// | workflow_run, main has since moved on by  | false | the newer commit's CI publishes;  |
// | a change that deploys                     |       | it contains this one              |
// | tag push, pull_request, workflow_dispatch | true  | GITHUB_REF / GITHUB_SHA           |
//
// ⚠️ GITHUB_SHA IS WRONG UNDER workflow_run: it is the tip of the default branch when the event
// fired, not the commit CI tested. Everything downstream (checkout, release-channel.mjs, the GIT_SHA
// build-arg, the deploy notification) takes `sha` from here instead.
//
// ⚠️ OUT-OF-ORDER COMPLETIONS. Two merges in a row start two CI runs, and the older can finish last
// (the newer one may skip its gates via prior-pass). Publishing the older one then would move
// `nightly` backwards. So when main has moved past the tested commit, this skips if anything between
// them deploys (DEPLOY_FILTER): that newer commit's own CI run will publish, and it contains this one.
// If only docs or the drovie.app site changed since, no CI run will follow, so this one publishes.
//
// Fails toward NOT publishing on any doubt under workflow_run (the next green merge publishes);
// toward running for every other trigger, which behaves exactly as before.

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeployPath } from './docs-only.mjs';

/**
 * @param {{ eventName: string, ref: string, sha: string, repository: string,
 *           workflowRun?: { conclusion?: string, event?: string, head_branch?: string,
 *                           head_sha?: string, head_repository?: { full_name?: string } },
 *           mainTip?: string, changedSinceTested?: string[] }} input
 * @returns {{ run: boolean, ref: string, sha: string, reason: string }}
 */
export function publishGate({ eventName, ref, sha, repository, workflowRun, mainTip, changedSinceTested }) {
  if (eventName !== 'workflow_run') return { run: true, ref, sha, reason: `${eventName} on ${ref}` };

  const wr = workflowRun ?? {};
  const no = (reason) => ({ run: false, ref: '', sha: '', reason });
  if (wr.event !== 'push') return no(`CI ran for a ${wr.event ?? 'unknown'} event, not a push to main`);
  if (wr.head_branch !== 'main') return no(`CI ran on ${wr.head_branch ?? 'an unknown branch'}, not main`);
  if (wr.head_repository?.full_name !== repository) return no('CI ran for another repository');
  if (wr.conclusion !== 'success') return no(`CI concluded ${wr.conclusion ?? 'unknown'}; not publishing a red main`);
  const tested = wr.head_sha ?? '';
  if (!/^[0-9a-f]{40}$/.test(tested)) return no(`CI head_sha "${tested}" is not a commit`);

  if (mainTip && mainTip !== tested) {
    if (!changedSinceTested) return no(`main moved to ${mainTip.slice(0, 7)} and the diff is unknown`);
    const deploying = changedSinceTested.find(isDeployPath);
    if (deploying) {
      return no(`main moved to ${mainTip.slice(0, 7)} with deployable changes (e.g. ${deploying}); its CI run publishes`);
    }
  }
  return { run: true, ref: 'refs/heads/main', sha: tested, reason: `CI passed on ${tested.slice(0, 7)}` };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function main() {
  const eventName = process.env.GITHUB_EVENT_NAME ?? '';
  const input = {
    eventName,
    ref: process.env.GITHUB_REF ?? '',
    sha: process.env.GITHUB_SHA ?? '',
    repository: process.env.GITHUB_REPOSITORY ?? '',
  };
  if (eventName === 'workflow_run') {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
    input.workflowRun = event.workflow_run;
    const tested = input.workflowRun?.head_sha;
    try {
      input.mainTip = git(['rev-parse', 'origin/main']);
      if (tested && input.mainTip !== tested) {
        input.changedSinceTested = git(['diff', '--name-only', '-z', tested, input.mainTip]).split('\0').filter(Boolean);
      }
    } catch {
      // Leave changedSinceTested unset: publishGate then declines rather than guess.
    }
  }
  return publishGate(input);
}

function output(result) {
  const lines = [`run=${result.run}`, `ref=${result.ref}`, `sha=${result.sha}`, `reason=${result.reason}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${result.run ? '📦 Publishing' : '⏭️ Not publishing'}: ${result.reason}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let result;
  try {
    result = main();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    result = process.env.GITHUB_EVENT_NAME === 'workflow_run'
      ? { run: false, ref: '', sha: '', reason: `could not read the CI run (${message.split('\n')[0]})` }
      : { run: true, ref: process.env.GITHUB_REF ?? '', sha: process.env.GITHUB_SHA ?? '', reason: 'gate error; behaving as before' };
  }
  output(result);
}
