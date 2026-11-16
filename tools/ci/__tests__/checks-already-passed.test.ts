import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  artifactName,
  CI_WORKFLOW_PATH,
  provingRun,
} from '../checks-already-passed.mjs';

const TREE = 'a'.repeat(40);
const REPO_ID = 1;

const passingRun = {
  id: 10,
  event: 'pull_request',
  path: CI_WORKFLOW_PATH,
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://example.test/runs/10',
};

const artifact = (overrides: Record<string, unknown> = {}) => ({
  id: 99,
  name: artifactName(TREE),
  expired: false,
  workflow_run: { id: 10, repository_id: REPO_ID, head_repository_id: REPO_ID },
  ...overrides,
});

const lookup = (artifacts: unknown[], run: Record<string, unknown> = passingRun) =>
  provingRun({ tree: TREE, artifacts: artifacts as never, runOf: () => run as never });

describe('provingRun', () => {
  it('accepts a completed, successful pull_request run of ci.yml from this repo', () => {
    expect(lookup([artifact()])).toEqual(passingRun);
  });

  it('accepts a run path carrying an @ref suffix', () => {
    expect(lookup([artifact()], { ...passingRun, path: `${CI_WORKFLOW_PATH}@refs/pull/1/merge` })).not.toBeNull();
  });

  it('rejects when there is no artifact', () => {
    expect(lookup([])).toBeNull();
  });

  it('rejects an artifact for a different tree', () => {
    expect(lookup([artifact({ name: artifactName('b'.repeat(40)) })])).toBeNull();
  });

  it('rejects an expired artifact', () => {
    expect(lookup([artifact({ expired: true })])).toBeNull();
  });

  it('rejects an artifact uploaded by a fork', () => {
    expect(lookup([artifact({ workflow_run: { id: 10, repository_id: REPO_ID, head_repository_id: 2 } })])).toBeNull();
  });

  it('rejects an artifact with no originating run', () => {
    expect(lookup([artifact({ workflow_run: null })])).toBeNull();
  });

  it.each([
    ['a push run', { event: 'push' }],
    ['another workflow', { path: '.github/workflows/other.yml' }],
    ['a run still in progress', { status: 'in_progress', conclusion: null }],
    ['a failed run', { conclusion: 'failure' }],
    ['a cancelled run', { conclusion: 'cancelled' }],
  ])('rejects %s', (_label, overrides) => {
    expect(lookup([artifact()], { ...passingRun, ...overrides })).toBeNull();
  });

  it('rejects a malformed tree hash even if an artifact matches it', () => {
    expect(
      provingRun({
        tree: 'not-a-tree',
        artifacts: [artifact({ name: artifactName('not-a-tree') })] as never,
        runOf: () => passingRun as never,
      }),
    ).toBeNull();
  });
});

// The skip is only sound if it is all-or-nothing and the marker covers every gate. These pin the
// wiring in ci.yml so a job added later cannot silently fall outside either rule.
describe('ci.yml skip wiring', () => {
  const workflow = parse(readFileSync(path.resolve(__dirname, '../../../', CI_WORKFLOW_PATH), 'utf8'));
  const jobs: Record<string, { needs?: string | string[]; if?: string }> = workflow.jobs;
  const needsOf = (name: string) => [jobs[name].needs ?? []].flat();

  // Jobs that are not gates: the lookup itself, the marker writer, and the deploy.
  const NOT_GATES = new Set(['prior-pass', 'record-pass', 'deploy']);
  const gates = Object.keys(jobs).filter((name) => !NOT_GATES.has(name));

  // The public snapshot (tools/release/public-snapshot.sh) strips both tools/release/ and the
  // self-hosted deploy job, so a checkout without the former must not have the latter either.
  const isPublicSnapshot = !existsSync(path.resolve(__dirname, '../../release'));

  it('has the jobs this test reasons about', () => {
    for (const name of ['prior-pass', 'record-pass', 'frontend-test', 'backend-test', 'integration-test']) {
      expect(jobs[name], name).toBeDefined();
    }
    if (isPublicSnapshot) expect(jobs.deploy, 'deploy (public snapshot)').toBeUndefined();
    else expect(jobs.deploy, 'deploy').toBeDefined();
  });

  it('record-pass needs every gate job', () => {
    expect(needsOf('record-pass').sort()).toEqual([...gates, 'prior-pass'].sort());
  });

  it('every gate either skips on a verified tree or never runs on push', () => {
    for (const name of gates) {
      const cond = jobs[name].if ?? '';
      const skipsWhenVerified = cond.includes("needs.prior-pass.outputs.verified != 'true'");
      const prOnly = cond.trim().startsWith("github.event_name == 'pull_request'");
      expect(skipsWhenVerified || prOnly, `${name} if: "${cond}"`).toBe(true);
      if (skipsWhenVerified) expect(needsOf(name), name).toContain('prior-pass');
    }
  });

  // tools/ci/docs-only.mjs: a docs-only PR skips every gate (record-pass then skips with them, so no
  // pass marker is written for a tree whose gates never ran).
  it('every gate skips on a docs-only pull request', () => {
    for (const name of gates) {
      expect(jobs[name].if ?? '', name).toContain("needs.prior-pass.outputs.docs_only != 'true'");
      expect(needsOf(name), name).toContain('prior-pass');
    }
    expect(jobs['record-pass'].if ?? '').not.toContain('always()');
  });

  it.skipIf(isPublicSnapshot)('deploy only proceeds past skipped gates when the tree was verified', () => {
    const cond = jobs.deploy.if ?? '';
    expect(cond).toContain('!cancelled()');
    expect(cond).toContain("needs.prior-pass.outputs.verified == 'true'");
    expect(cond).toContain("needs.prior-pass.result == 'success'");
  });
});
