import { describe, it, expect } from 'vitest';
import type { UpdatesOverview } from '../../../../shared/utils/apiTypes';
import { buildNotesUrl, composeCommands, describeBuild, notesLabel, pendingSwitch, pinForRunningBuild, updateState } from '../updates';

const version = (v: string, channel: 'stable' | 'beta' | 'nightly' | 'edge' | 'dev', commit: string | null = null) => ({
  name: 'Drovie', version: v, channel, commit, apiVersion: 1, features: [], latest: null, updateAvailable: false,
});

const overview = (over: Partial<UpdatesOverview> = {}): UpdatesOverview => ({
  current: version('0.8.0', 'stable'),
  desired: { channel: null, pin: null, effectiveChannel: 'stable', target: 'stable' },
  appliedBy: null,
  checkEnabled: true,
  repo: 'friedmad77/drovie',
  check: {
    channel: 'stable', checkedAt: '2026-11-17T00:00:00Z', error: null, updateAvailable: false,
    latest: { version: '0.8.0', commit: null, publishedAt: null, url: '', notes: '' },
    releases: [], nightlyCommits: [], behindBy: null,
  },
  ...over,
});

describe('updates helpers', () => {
  it('pins the running build by version, or by commit on edge and nightly', () => {
    expect(pinForRunningBuild(version('0.8.0', 'stable'))).toBe('0.8.0');
    expect(pinForRunningBuild(version('0.9.0-beta.1', 'beta'))).toBe('0.9.0-beta.1');
    expect(pinForRunningBuild(version('edge', 'edge', '95c4a4d1234'))).toBe('sha-95c4a4d');
    // A per-merge build from before PLX-382 was published as "nightly" but is an edge image.
    expect(pinForRunningBuild(version('edge', 'nightly', '95c4a4d1234'))).toBe('sha-95c4a4d');
    expect(pinForRunningBuild(version('nightly', 'nightly', '95c4a4d1234'))).toBe('nightly-95c4a4d');
    expect(pinForRunningBuild(version('nightly', 'nightly'))).toBeNull();
    expect(pinForRunningBuild(version('dev', 'dev'))).toBeNull();
    expect(describeBuild(version('edge', 'edge', '95c4a4d1234'))).toBe('edge (95c4a4d)');
    expect(describeBuild(version('nightly', 'nightly', '95c4a4d1234'))).toBe('nightly (95c4a4d)');
  });

  it('reads the check', () => {
    expect(updateState(overview()).kind).toBe('current');
    expect(updateState(overview({ checkEnabled: false })).kind).toBe('off');
    expect(updateState(overview({ check: null })).kind).toBe('unchecked');
    const o = overview();
    o.check!.updateAvailable = true;
    o.check!.latest!.version = '0.9.0';
    expect(updateState(o)).toEqual({ kind: 'available', latest: 'Drovie 0.9.0' });
  });

  it('a failed check with nothing known is an error; with a known release it is not', () => {
    const o = overview();
    o.check = { ...o.check!, error: 'rate limited', latest: null };
    expect(updateState(o)).toEqual({ kind: 'error', message: 'rate limited' });
  });

  it('nightly and edge read as a count of changes', () => {
    const o = overview({ current: version('nightly', 'nightly', 'abc1234'), desired: { channel: null, pin: null, effectiveChannel: 'nightly', target: 'nightly' } });
    o.check = { ...o.check!, channel: 'nightly', updateAvailable: true, behindBy: 3, latest: { version: 'nightly', commit: 'def5678', publishedAt: null, url: '', notes: '' } };
    expect(updateState(o)).toEqual({ kind: 'available', latest: '3 changes on nightly' });
    o.check = { ...o.check!, channel: 'edge', behindBy: 1, latest: { version: 'edge', commit: 'def5678', publishedAt: null, url: '', notes: '' } };
    expect(updateState(o)).toEqual({ kind: 'available', latest: '1 change on edge' });
  });

  it('knows when the running image has not caught up', () => {
    expect(pendingSwitch(overview())).toBeNull();
    expect(pendingSwitch(overview({ desired: { channel: 'beta', pin: null, effectiveChannel: 'beta', target: 'beta' } }))).toBe('beta');
    expect(pendingSwitch(overview({ desired: { channel: null, pin: '0.8.0', effectiveChannel: 'stable', target: '0.8.0' } }))).toBeNull();
    expect(pendingSwitch(overview({ desired: { channel: null, pin: '0.8.1', effectiveChannel: 'stable', target: '0.8.1' } }))).toBe('0.8.1');
  });

  it('gives self-hosters the compose commands for the target', () => {
    expect(composeCommands('beta')).toContain('DROVIE_VERSION=beta');
    expect(composeCommands('beta')).toContain('docker compose pull && docker compose up -d');
  });

  it('links a release to its tag page and a nightly or edge build to its commit history', () => {
    const v = { name: 'Drovie', apiVersion: 1, features: [], latest: null, updateAvailable: false };
    const repo = 'friedmad77/drovie';
    expect(buildNotesUrl({ ...v, version: '0.9.0-beta.2', channel: 'beta', commit: null }, repo))
      .toBe('https://github.com/friedmad77/drovie/releases/tag/v0.9.0-beta.2');
    expect(buildNotesUrl({ ...v, version: 'edge', channel: 'edge', commit: '95c4a4d0000' }, repo))
      .toBe('https://github.com/friedmad77/drovie/commits/95c4a4d0000');
    expect(buildNotesUrl({ ...v, version: 'nightly', channel: 'nightly', commit: null }, repo)).toBeNull();
    expect(buildNotesUrl({ ...v, version: 'dev', channel: 'dev', commit: 'abc1234' }, repo)).toBeNull();
    expect(notesLabel('0.8.0')).toBe('Release notes');
    expect(notesLabel('edge')).toBe('Changes');
  });
});
