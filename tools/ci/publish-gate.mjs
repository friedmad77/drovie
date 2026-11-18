#!/usr/bin/env node
// Whether a publish-image.yml run should build, which commit and ref it builds, and for main,
// which channel (PLX-373, PLX-382).
//
//   node tools/ci/publish-gate.mjs   writes run, ref, sha, channel (and reason) to GITHUB_OUTPUT
//
// Main publishes on two channels:
//
//   edge     every green merge. A push to main does not start publish-image.yml; ci.yml
//            ("CI/CD Pipeline") COMPLETING on main does (`workflow_run`), and this decides whether
//            that completion earns an edge build. Prod follows edge and deploys a new one within
//            minutes, so a red main must never publish.
//   nightly  once a day (`schedule`), or by hand (workflow_dispatch with channel=nightly). Builds
//            the newest commit on main whose CI push run succeeded, and skips when that is already
//            the commit the `nightly` git tag points at (the merge job moves that tag after each
//            nightly). Self-hosters on nightly get at most one new image a day.
//
//            The schedule has backup slots because GitHub starts scheduled runs late or not at all
//            under load (the first one ran nine hours late). The first slot to run publishes and the
//            rest skip: the merge job makes `nightly` an annotated tag whose message names the event
//            that published it, and a scheduled run skips when a scheduled nightly already went out
//            on the same UTC day. A manual nightly doesn't count, so it never costs the day's
//            scheduled one. A lightweight tag (from before this rule) counts as no nightly today.
//
// | Trigger                                   | run   | ref / sha                         | channel |
// |-------------------------------------------|-------|-----------------------------------|---------|
// | workflow_run, CI concluded success, from  | true  | refs/heads/main / the CI run's    | edge    |
// | a push to main in this repository         |       | head_sha (NOT GITHUB_SHA)         |         |
// | workflow_run, any other conclusion/event  | false |                                   |         |
// | workflow_run, main has since moved on by  | false | the newer commit's CI publishes;  |         |
// | a change that deploys                     |       | it contains this one              |         |
// | schedule, newest green commit is new      | true  | refs/heads/main / that commit     | nightly |
// | schedule, nightly already at that commit  | false |                                   |         |
// | schedule, a scheduled nightly went out    | false | an earlier slot already published |         |
// | earlier the same UTC day                  |       | today's nightly                   |         |
// | workflow_dispatch channel=nightly on main | true  | refs/heads/main / newest green    | nightly |
// |                                           |       | commit, even if unchanged         |         |
// | tag push, pull_request, other dispatch    | true  | GITHUB_REF / GITHUB_SHA           | edge*   |
//
// * release-channel.mjs ignores the channel for tags (they are stable or beta) and other branches.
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
// Fails toward NOT publishing on any doubt under workflow_run (the next green merge publishes) and
// schedule (tomorrow's nightly tries again); toward running for every other trigger, which behaves
// exactly as before.

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeployPath } from './docs-only.mjs';

const SHA40 = /^[0-9a-f]{40}$/;

/**
 * @param {{ eventName: string, ref: string, sha: string, repository: string,
 *           workflowRun?: { conclusion?: string, event?: string, head_branch?: string,
 *                           head_sha?: string, head_repository?: { full_name?: string } },
 *           mainTip?: string, changedSinceTested?: string[],
 *           requestedChannel?: string, newestGreen?: string, nightlyAt?: string,
 *           nightlyTaggedAt?: number, nightlyTrigger?: string, now?: number }} input
 *   requestedChannel: workflow_dispatch's `channel` input. newestGreen: head_sha of the newest
 *   successful CI push run on main. nightlyAt: the commit the `nightly` git tag points at, if any.
 *   nightlyTaggedAt (epoch ms) and nightlyTrigger (the event name in the tag's message): when and by
 *   what the last nightly was published; unset for a lightweight tag. now: epoch ms.
 * @returns {{ run: boolean, ref: string, sha: string, channel: string, reason: string }}
 */
export function publishGate({
  eventName, ref, sha, repository, workflowRun, mainTip, changedSinceTested, requestedChannel, newestGreen, nightlyAt,
  nightlyTaggedAt, nightlyTrigger, now = Date.now(),
}) {
  const no = (reason) => ({ run: false, ref: '', sha: '', channel: '', reason });
  const nightly = eventName === 'schedule' || (eventName === 'workflow_dispatch' && requestedChannel === 'nightly');
  if (nightly) {
    if (eventName === 'workflow_dispatch' && ref !== 'refs/heads/main') return no(`a nightly is built from main, not ${ref}`);
    if (!newestGreen || !SHA40.test(newestGreen)) return no('found no commit on main whose CI passed');
    const short = newestGreen.slice(0, 7);
    if (eventName === 'schedule' && nightlyAt === newestGreen) return no(`nightly is already ${short}; nothing new on main passed CI since`);
    if (eventName === 'schedule' && nightlyTrigger === 'schedule' && Number.isFinite(nightlyTaggedAt)
        && utcDay(nightlyTaggedAt) === utcDay(now)) {
      return no(`a scheduled nightly already went out today (${new Date(nightlyTaggedAt).toISOString()})`);
    }
    return { run: true, ref: 'refs/heads/main', sha: newestGreen, channel: 'nightly', reason: `nightly of ${short} (${eventName})` };
  }
  if (eventName !== 'workflow_run') return { run: true, ref, sha, channel: 'edge', reason: `${eventName} on ${ref}` };

  const wr = workflowRun ?? {};
  if (wr.event !== 'push') return no(`CI ran for a ${wr.event ?? 'unknown'} event, not a push to main`);
  if (wr.head_branch !== 'main') return no(`CI ran on ${wr.head_branch ?? 'an unknown branch'}, not main`);
  if (wr.head_repository?.full_name !== repository) return no('CI ran for another repository');
  if (wr.conclusion !== 'success') return no(`CI concluded ${wr.conclusion ?? 'unknown'}; not publishing a red main`);
  const tested = wr.head_sha ?? '';
  if (!SHA40.test(tested)) return no(`CI head_sha "${tested}" is not a commit`);

  if (mainTip && mainTip !== tested) {
    if (!changedSinceTested) return no(`main moved to ${mainTip.slice(0, 7)} and the diff is unknown`);
    const deploying = changedSinceTested.find(isDeployPath);
    if (deploying) {
      return no(`main moved to ${mainTip.slice(0, 7)} with deployable changes (e.g. ${deploying}); its CI run publishes`);
    }
  }
  return { run: true, ref: 'refs/heads/main', sha: tested, channel: 'edge', reason: `CI passed on ${tested.slice(0, 7)}` };
}

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** head_sha of the newest successful ci.yml run for a push to main, via the Actions API. */
async function newestGreenOnMain(repository) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set');
  const url = `https://api.github.com/repos/${repository}/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`Actions API answered ${res.status}`);
  const body = await res.json();
  return body.workflow_runs?.[0]?.head_sha ?? '';
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

async function main() {
  const eventName = process.env.GITHUB_EVENT_NAME ?? '';
  const input = {
    eventName,
    ref: process.env.GITHUB_REF ?? '',
    sha: process.env.GITHUB_SHA ?? '',
    repository: process.env.GITHUB_REPOSITORY ?? '',
    requestedChannel: process.env.REQUESTED_CHANNEL ?? '',
  };
  if (eventName === 'schedule' || (eventName === 'workflow_dispatch' && input.requestedChannel === 'nightly')) {
    input.newestGreen = await newestGreenOnMain(input.repository);
    try {
      input.nightlyAt = git(['rev-parse', '--verify', '--quiet', 'refs/tags/nightly^{commit}']);
      // "tag <unix seconds> <subject>" for an annotated tag; a lightweight one prints "commit  ".
      const [type, seconds, ...subject] = git(['for-each-ref', '--format=%(objecttype) %(taggerdate:unix) %(contents:subject)', 'refs/tags/nightly']).split(' ');
      if (type === 'tag' && /^\d+$/.test(seconds)) {
        input.nightlyTaggedAt = Number(seconds) * 1000;
        input.nightlyTrigger = subject.join(' ').match(/\((\w+)\)$/)?.[1];
      }
    } catch {
      // No nightly yet: the first one builds.
    }
  } else if (eventName === 'workflow_run') {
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
  const lines = [`run=${result.run}`, `ref=${result.ref}`, `sha=${result.sha}`, `channel=${result.channel}`, `reason=${result.reason}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${result.run ? '📦 Publishing' : '⏭️ Not publishing'}: ${result.reason}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  let result;
  try {
    result = await main();
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).split('\n')[0];
    const event = process.env.GITHUB_EVENT_NAME;
    const nightly = event === 'schedule' || (event === 'workflow_dispatch' && process.env.REQUESTED_CHANNEL === 'nightly');
    result = event === 'workflow_run' || nightly
      ? { run: false, ref: '', sha: '', channel: '', reason: `could not read the CI runs (${message})` }
      : { run: true, ref: process.env.GITHUB_REF ?? '', sha: process.env.GITHUB_SHA ?? '', channel: 'edge', reason: 'gate error; behaving as before' };
  }
  output(result);
}
