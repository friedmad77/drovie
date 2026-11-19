/// <reference types="jest" />

/** Update checks and the saved channel/pin (PLX-367, PLX-371). */

const query = jest.fn();
jest.mock('../../../../shared/database/db', () => ({ pool: { query: (...a: unknown[]) => query(...a) } }));

import {
  compareVersions,
  validatePin,
  resolveDesired,
  checkForUpdates,
  appliedBy,
  releasesRepo,
} from '../updateService';

const release = (tag: string, opts: Partial<{ prerelease: boolean; draft: boolean; published_at: string; body: string }> = {}) => ({
  tag_name: tag,
  name: null,
  body: opts.body ?? `notes for ${tag}`,
  draft: opts.draft ?? false,
  prerelease: opts.prerelease ?? false,
  published_at: opts.published_at ?? '2026-11-01T00:00:00Z',
  html_url: `https://github.com/friedmad77/drovie/releases/tag/${tag}`,
});

const commit = (sha: string, message: string, date: string) => ({ sha, commit: { message, committer: { date } } });

function mockGitHub(routes: Record<string, { status?: number; body: unknown }>) {
  const fetchMock = jest.fn(async (url: string) => {
    const path = url.replace('https://api.github.com', '').split('?')[0];
    const hit = routes[path];
    if (!hit) return { ok: false, status: 404, json: async () => ({}) } as unknown as globalThis.Response;
    const status = hit.status ?? 200;
    return { ok: status < 400, status, json: async () => hit.body } as unknown as globalThis.Response;
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

describe('compareVersions', () => {
  it.each([
    ['0.8.0', '0.7.9', 1],
    ['0.7.10', '0.7.9', 1],
    ['1.0.0', '1.0.0-beta.2', 1],
    ['1.0.0-beta.10', '1.0.0-beta.2', 1],
    ['1.0.0-beta.1', '1.0.0-rc.1', -1],
    ['0.8.1', 'v0.8.1', 0],
  ])('%s vs %s', (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b)!)).toBe(sign);
  });

  it('is null for non-versions', () => {
    expect(compareVersions('edge', '0.1.0')).toBeNull();
  });
});

describe('validatePin', () => {
  it('accepts versions and nightly builds', () => {
    expect(validatePin('v0.8.1')).toEqual({ ok: true, pin: '0.8.1' });
    expect(validatePin('0.9.0-beta.2')).toEqual({ ok: true, pin: '0.9.0-beta.2' });
    expect(validatePin('sha-95c4a4d')).toEqual({ ok: true, pin: 'sha-95c4a4d' });
  });

  it.each(['nightly-1a2b3c4', 'sha-1a2b3c4'])('accepts the build pin %p', (pin) => {
    expect(validatePin(pin)).toEqual({ ok: true, pin });
  });

  it.each(['beta', 'latest', 'edge', 'Nightly'])('refuses the moving tag %p', (tag) => {
    expect(validatePin(tag).ok).toBe(false);
  });

  it.each(['', '0.8', 'sha-xyz', '../etc', '0.8.1; rm -rf /'])('refuses %p', (raw) => {
    expect(validatePin(raw).ok).toBe(false);
  });
});

describe('resolveDesired', () => {
  it('follows the build channel when nothing is saved', () => {
    expect(resolveDesired({}, 'nightly')).toEqual({ channel: null, pin: null, effectiveChannel: 'nightly', target: 'nightly' });
  });

  it('a saved channel wins, and a pin wins over the channel', () => {
    expect(resolveDesired({ channel: 'beta' }, 'nightly').target).toBe('beta');
    expect(resolveDesired({ channel: 'beta', pin: '0.9.0' }, 'nightly')).toMatchObject({ effectiveChannel: 'beta', target: '0.9.0' });
  });

  it('ignores garbage in the table', () => {
    expect(resolveDesired({ channel: 'weekly', pin: 'latest' }, 'stable')).toEqual({
      channel: null, pin: null, effectiveChannel: 'stable', target: 'stable',
    });
  });

  it('a dev build with nothing saved has no target', () => {
    expect(resolveDesired({}, 'dev').target).toBeNull();
  });
});

describe('checkForUpdates', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  const releases = [
    release('v0.7.3'),
    release('v0.9.0-beta.1', { prerelease: true, published_at: '2026-11-10T00:00:00Z' }),
    release('v0.8.0', { published_at: '2026-11-05T00:00:00Z' }),
    release('v0.7.4', { published_at: '2026-11-08T00:00:00Z' }), // a backport published after 0.8.0
    release('v1.0.0', { draft: true }),
  ];

  it('stable: newest release by version, prereleases and drafts left out', async () => {
    mockGitHub({ '/repos/friedmad77/drovie/releases': { body: releases } });
    const r = await checkForUpdates('stable', { version: '0.7.3', commit: null }, {});
    expect(r.error).toBeNull();
    expect(r.releases.map((x) => x.version)).toEqual(['0.8.0', '0.7.4', '0.7.3']);
    expect(r.latest).toMatchObject({ version: '0.8.0', notes: 'notes for v0.8.0' });
    expect(r.updateAvailable).toBe(true);
    expect(r.releases.find((x) => x.version === '0.7.3')?.older).toBe(false);
  });

  it('reports the newest build on every channel, not just the followed one (PLX-390)', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/nightly': { body: commit('1111111aaaa', 'nightly tip', '2026-11-18T08:20:00Z') },
      '/repos/friedmad77/drovie/commits/edge': { body: commit('2222222bbbb', 'edge tip', '2026-11-18T15:00:00Z') },
      '/repos/friedmad77/drovie/commits/main': { body: commit('3333333cccc', 'main tip, not published yet', '2026-11-18T16:00:00Z') },
    });
    const r = await checkForUpdates('stable', { version: '0.7.3', commit: null }, {});
    expect(r.channels).toEqual({
      stable: { version: '0.8.0', commit: null, publishedAt: '2026-11-05T00:00:00Z', url: 'https://github.com/friedmad77/drovie/releases/tag/v0.8.0' },
      beta: { version: '0.9.0-beta.1', commit: null, publishedAt: '2026-11-10T00:00:00Z', url: 'https://github.com/friedmad77/drovie/releases/tag/v0.9.0-beta.1' },
      nightly: { version: 'nightly', commit: '1111111', publishedAt: '2026-11-18T08:20:00Z', url: 'https://github.com/friedmad77/drovie/compare/v0.8.0...1111111aaaa' },
      edge: { version: 'edge', commit: '2222222', publishedAt: '2026-11-18T15:00:00Z', url: 'https://github.com/friedmad77/drovie/compare/v0.8.0...2222222bbbb' },
    });
  });

  it('nightly and edge "Changes" compare the running build with the channel tip', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/nightly': { body: commit('1111111aaaa', 'nightly tip', '2026-11-18T08:20:00Z') },
      '/repos/friedmad77/drovie/commits/edge': { body: commit('2222222bbbb', 'edge tip', '2026-11-18T15:00:00Z') },
    });
    const r = await checkForUpdates('stable', { version: '0.7.3', commit: '9999999' }, {});
    expect(r.channels.nightly?.url).toBe('https://github.com/friedmad77/drovie/compare/9999999...1111111aaaa');
    expect(r.channels.edge?.url).toBe('https://github.com/friedmad77/drovie/compare/9999999...2222222bbbb');
    // Releases keep their notes page.
    expect(r.channels.stable?.url).toBe('https://github.com/friedmad77/drovie/releases/tag/v0.8.0');
  });

  it('a server already on the channel tip compares from the newest stable release, not an empty compare', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/nightly': { body: commit('1111111aaaa', 'nightly tip', '2026-11-18T08:20:00Z') },
      '/repos/friedmad77/drovie/commits/edge': { body: commit('2222222bbbb', 'edge tip', '2026-11-18T15:00:00Z') },
    });
    const r = await checkForUpdates('stable', { version: 'edge', commit: '2222222' }, {});
    expect(r.channels.edge?.url).toBe('https://github.com/friedmad77/drovie/compare/v0.8.0...2222222bbbb');
    expect(r.channels.nightly?.url).toBe('https://github.com/friedmad77/drovie/compare/2222222...1111111aaaa');
  });

  it('a build with no recorded commit also compares from stable; no stable release falls back to the history', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/edge': { body: commit('2222222bbbb', 'edge tip', '2026-11-18T15:00:00Z') },
    });
    const r = await checkForUpdates('stable', { version: 'dev', commit: null }, {});
    expect(r.channels.edge?.url).toBe('https://github.com/friedmad77/drovie/compare/v0.8.0...2222222bbbb');

    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: [release('v0.9.0-beta.1', { prerelease: true })] },
      '/repos/friedmad77/drovie/commits/edge': { body: commit('2222222bbbb', 'edge tip', '2026-11-18T15:00:00Z') },
    });
    const r2 = await checkForUpdates('stable', { version: 'dev', commit: null }, {});
    expect(r2.channels.edge?.url).toBe('https://github.com/friedmad77/drovie/commits/2222222bbbb');
  });

  it('edge reads main for its label until the edge tag exists', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/main': { body: commit('3333333cccc', 'main tip', '2026-11-18T16:00:00Z') },
    });
    const r = await checkForUpdates('stable', { version: '0.7.3', commit: null }, {});
    expect(r.channels.edge).toEqual({
      version: 'edge', commit: '3333333', publishedAt: '2026-11-18T16:00:00Z', url: 'https://github.com/friedmad77/drovie/compare/v0.8.0...3333333cccc',
    });
  });

  it('a commit lookup that fails leaves that channel empty and the check intact', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/commits/main': { status: 500, body: {} },
    });
    const r = await checkForUpdates('stable', { version: '0.7.3', commit: null }, {});
    expect(r.error).toBeNull();
    expect(r.updateAvailable).toBe(true);
    expect(r.channels.nightly).toBeNull();
    expect(r.channels.edge).toBeNull();
    expect(r.channels.stable?.version).toBe('0.8.0');
  });

  it('beta includes prereleases', async () => {
    mockGitHub({ '/repos/friedmad77/drovie/releases': { body: releases } });
    const r = await checkForUpdates('beta', { version: '0.8.0', commit: null }, {});
    expect(r.latest?.version).toBe('0.9.0-beta.1');
    expect(r.releases.find((x) => x.version === '0.7.4')?.older).toBe(true);
  });

  it('no update when already on the newest', async () => {
    mockGitHub({ '/repos/friedmad77/drovie/releases': { body: releases } });
    const r = await checkForUpdates('stable', { version: '0.8.0', commit: null }, {});
    expect(r.updateAvailable).toBe(false);
  });

  it('edge compares with the edge tag, so merges with no image yet are not "available" (PLX-390)', async () => {
    const fetchMock = mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: [] },
      '/repos/friedmad77/drovie/compare/abc1234...edge': {
        body: {
          status: 'ahead', ahead_by: 1, html_url: 'https://github.com/friedmad77/drovie/compare/abc1234...edge',
          base_commit: commit('abc1234ffff', 'feat: old', '2026-11-09T00:00:00Z'),
          commits: [commit('ddd4444ffff', 'fix: published (#42)', '2026-11-14T00:00:00Z')],
        },
      },
      // main is further ahead, but those commits have no edge image yet.
      '/repos/friedmad77/drovie/compare/abc1234...main': {
        body: { status: 'ahead', ahead_by: 3, html_url: '', base_commit: commit('abc1234ffff', 'x', '2026-11-09T00:00:00Z'), commits: [] },
      },
    });
    const r = await checkForUpdates('edge', { version: 'edge', commit: 'abc1234' }, {});
    expect(r.behindBy).toBe(1);
    expect(r.latest).toMatchObject({ version: 'edge', commit: 'ddd4444' });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('compare/abc1234...main'))).toBe(false);
  });

  it('edge falls back to main until the first publish has moved the edge tag', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: releases },
      '/repos/friedmad77/drovie/compare/abc1234...main': {
        body: {
          status: 'ahead',
          ahead_by: 2,
          html_url: 'https://github.com/friedmad77/drovie/compare/abc1234...main',
          base_commit: commit('abc1234ffff', 'feat: old', '2026-11-09T00:00:00Z'),
          commits: [
            commit('bbb2222ffff', 'feat: first (#40)\n\nbody', '2026-11-12T00:00:00Z'),
            commit('ccc3333ffff', 'fix: second (#41)', '2026-11-13T00:00:00Z'),
          ],
        },
      },
    });
    const r = await checkForUpdates('edge', { version: 'edge', commit: 'abc1234' }, {});
    expect(r.updateAvailable).toBe(true);
    expect(r.behindBy).toBe(2);
    expect(r.latest).toMatchObject({ version: 'edge', commit: 'ccc3333' });
    expect(r.nightlyCommits.map((c) => c.message)).toEqual(['fix: second (#41)', 'feat: first (#40)']);
    // Releases are placed by date against the build commit: 0.9.0-beta.1 (Nov 10) is newer.
    expect(r.releases.find((x) => x.version === '0.9.0-beta.1')?.older).toBe(false);
    expect(r.releases.find((x) => x.version === '0.8.0')?.older).toBe(true);
  });

  it('edge: identical means up to date', async () => {
    mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: [] },
      '/repos/friedmad77/drovie/compare/abc1234...main': {
        body: { status: 'identical', ahead_by: 0, html_url: '', base_commit: commit('abc1234ffff', 'x', '2026-11-09T00:00:00Z'), commits: [] },
      },
    });
    const r = await checkForUpdates('edge', { version: 'edge', commit: 'abc1234' }, {});
    expect(r.updateAvailable).toBe(false);
    expect(r.behindBy).toBe(0);
  });

  it('nightly compares with the nightly tag, not main, so unpublished merges are not "available" (PLX-382)', async () => {
    const f = mockGitHub({
      '/repos/friedmad77/drovie/releases': { body: [] },
      '/repos/friedmad77/drovie/compare/abc1234...nightly': {
        body: {
          status: 'ahead',
          ahead_by: 1,
          html_url: 'https://github.com/friedmad77/drovie/compare/abc1234...nightly',
          base_commit: commit('abc1234ffff', 'feat: old', '2026-11-09T00:00:00Z'),
          commits: [commit('ddd4444ffff', 'feat: in last night (#42)', '2026-11-12T00:00:00Z')],
        },
      },
    });
    const r = await checkForUpdates('nightly', { version: 'nightly', commit: 'abc1234' }, {});
    expect(r.updateAvailable).toBe(true);
    expect(r.behindBy).toBe(1);
    expect(r.latest).toMatchObject({ version: 'nightly', commit: 'ddd4444' });
    expect(f.mock.calls.map((c) => String(c[0]))).not.toContainEqual(expect.stringContaining('...main'));
  });

  it('nightly before the first nightly tag exists reads as a clear error', async () => {
    mockGitHub({ '/repos/friedmad77/drovie/releases': { body: [] } });
    await expect(checkForUpdates('nightly', { version: 'edge', commit: 'abc1234' }, {})).rejects.toThrow(/first one will fix this/);
  });

  it('a private repository reads as a clear error, not a crash', async () => {
    mockGitHub({});
    await expect(checkForUpdates('stable', { version: '0.7.3', commit: null }, {})).rejects.toThrow(/may not be public yet/);
  });

  it('sends the token when one is set', async () => {
    const f = mockGitHub({ '/repos/friedmad77/drovie/releases': { body: [] } });
    await checkForUpdates('stable', { version: '0.7.3', commit: null }, { DROVIE_RELEASES_TOKEN: 't0k' });
    const [, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers.Authorization).toBe('Bearer t0k');
  });

  it('a dev build checks nothing', async () => {
    const f = mockGitHub({});
    const r = await checkForUpdates(null, { version: 'dev', commit: null }, {});
    expect(r.latest).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});

describe('environment', () => {
  it('appliedBy only knows deploy and updater', () => {
    expect(appliedBy({ DROVIE_UPDATES_APPLIED_BY: 'deploy' })).toBe('deploy');
    expect(appliedBy({ DROVIE_UPDATES_APPLIED_BY: 'watchtower' })).toBeNull();
    expect(appliedBy({})).toBeNull();
  });

  it('releasesRepo falls back on anything that is not owner/name', () => {
    expect(releasesRepo({ DROVIE_RELEASES_REPO: 'someone/fork' })).toBe('someone/fork');
    expect(releasesRepo({ DROVIE_RELEASES_REPO: 'https://evil/x' })).toBe('friedmad77/drovie');
  });
});
