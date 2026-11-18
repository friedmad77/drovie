import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { publishGate } from '../publish-gate.mjs';

const repository = 'friedmad77/drovie';
const tested = 'a'.repeat(40);
const newer = 'b'.repeat(40);
const ciRun = (over: Record<string, unknown> = {}) => ({
  conclusion: 'success',
  event: 'push',
  head_branch: 'main',
  head_sha: tested,
  head_repository: { full_name: repository },
  ...over,
});
const fromCi = (workflowRun: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  publishGate({ eventName: 'workflow_run', ref: 'refs/heads/main', sha: newer, repository, workflowRun, ...extra });

describe('publishGate (PLX-373)', () => {
  it('publishes the commit CI tested, not GITHUB_SHA', () => {
    expect(fromCi(ciRun(), { mainTip: tested })).toMatchObject({ run: true, ref: 'refs/heads/main', sha: tested });
  });

  it.each(['failure', 'cancelled', 'timed_out', 'skipped', 'action_required', undefined])(
    'does not publish when CI concluded %s',
    (conclusion) => {
      expect(fromCi(ciRun({ conclusion }), { mainTip: tested }).run).toBe(false);
    },
  );

  it('ignores CI runs that were not a push to main in this repository', () => {
    expect(fromCi(ciRun({ event: 'pull_request' })).run).toBe(false);
    expect(fromCi(ciRun({ event: 'workflow_dispatch' })).run).toBe(false);
    expect(fromCi(ciRun({ head_branch: 'feature' })).run).toBe(false);
    expect(fromCi(ciRun({ head_repository: { full_name: 'someone/drovie' } })).run).toBe(false);
    expect(fromCi(ciRun({ head_sha: 'nope' })).run).toBe(false);
  });

  it('skips an older completion when main has since moved by a deployable change', () => {
    const result = fromCi(ciRun(), { mainTip: newer, changedSinceTested: ['README.md', 'src/App.tsx'] });
    expect(result.run).toBe(false);
    expect(result.reason).toContain('src/App.tsx');
  });

  it('still publishes when main moved only by docs or the drovie.app site (no CI run will follow)', () => {
    const result = fromCi(ciRun(), { mainTip: newer, changedSinceTested: ['README.md', 'site/build.sh', 'docs/x.md'] });
    expect(result).toMatchObject({ run: true, sha: tested });
  });

  it('declines when main moved and the diff is unknown', () => {
    expect(fromCi(ciRun(), { mainTip: newer }).run).toBe(false);
  });

  it.each(['push', 'pull_request', 'workflow_dispatch'])('passes %s through unchanged', (eventName) => {
    expect(publishGate({ eventName, ref: 'refs/tags/v1.0.0', sha: newer, repository })).toMatchObject({
      run: true,
      ref: 'refs/tags/v1.0.0',
      sha: newer,
    });
  });
});

describe('publishGate: edge and nightly (PLX-382)', () => {
  it('a green merge publishes edge', () => {
    expect(fromCi(ciRun(), { mainTip: tested }).channel).toBe('edge');
  });

  const scheduled = (extra: Record<string, unknown>) =>
    publishGate({ eventName: 'schedule', ref: 'refs/heads/main', sha: newer, repository, ...extra });

  it('the schedule builds the newest green commit on main as nightly, not GITHUB_SHA', () => {
    expect(scheduled({ newestGreen: tested, nightlyAt: 'c'.repeat(40) })).toMatchObject({
      run: true, ref: 'refs/heads/main', sha: tested, channel: 'nightly',
    });
  });

  it('the first nightly builds even with no nightly tag yet', () => {
    expect(scheduled({ newestGreen: tested }).run).toBe(true);
  });

  it('skips the day when nightly already points at the newest green commit', () => {
    const result = scheduled({ newestGreen: tested, nightlyAt: tested });
    expect(result.run).toBe(false);
    expect(result.reason).toContain('already');
  });

  it('declines when no green commit is known', () => {
    expect(scheduled({ newestGreen: '' }).run).toBe(false);
    expect(scheduled({ newestGreen: 'nope' }).run).toBe(false);
  });

  it('a manual nightly rebuilds even when unchanged, but only from main', () => {
    const manual = (ref: string) => publishGate({
      eventName: 'workflow_dispatch', ref, sha: newer, repository,
      requestedChannel: 'nightly', newestGreen: tested, nightlyAt: tested,
    });
    expect(manual('refs/heads/main')).toMatchObject({ run: true, sha: tested, channel: 'nightly' });
    expect(manual('refs/heads/feature').run).toBe(false);
  });

  it('a manual edge run builds the dispatched commit, as before', () => {
    expect(publishGate({
      eventName: 'workflow_dispatch', ref: 'refs/heads/main', sha: newer, repository, requestedChannel: 'edge',
    })).toMatchObject({ run: true, sha: newer, channel: 'edge' });
  });
});

describe('publish-image.yml wiring', () => {
  const wf = parse(readFileSync(path.resolve(__dirname, '../../../.github/workflows/publish-image.yml'), 'utf8'));
  const text = readFileSync(path.resolve(__dirname, '../../../.github/workflows/publish-image.yml'), 'utf8');

  it('every build waits on the gate', () => {
    expect(wf.jobs.build.needs).toBe('gate');
    expect(wf.jobs.build.if).toBe("needs.gate.outputs.run == 'true'");
    expect(wf.jobs.merge.needs).toEqual(['gate', 'build']);
  });

  it('runs a nightly on a schedule and passes the gate\'s channel to release-channel.mjs', () => {
    expect(wf.on.schedule?.[0]?.cron).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(wf.on.workflow_dispatch.inputs.channel.options).toEqual(['nightly', 'edge']);
    expect(text).toContain('RELEASE_CHANNEL: ${{ needs.gate.outputs.channel }}');
  });

  it('never builds or labels from github.sha, which is not the tested commit under workflow_run', () => {
    expect(text).not.toMatch(/github\.sha|\$GITHUB_SHA/);
  });
});
