import { describe, expect, it } from 'vitest';
import { releaseChannel } from '../release-channel.mjs';

const sha = '3d71842a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e';

describe('releaseChannel', () => {
  it('a release tag is stable, and moves latest and beta with it', () => {
    expect(releaseChannel({ ref: 'refs/tags/v0.8.0', sha })).toEqual({
      channel: 'stable',
      version: '0.8.0',
      tags: ['0.8.0', '0.8', 'latest', 'stable', 'beta'],
    });
  });

  it.each([
    ['v0.8.0-beta.1', '0.8.0-beta.1'],
    ['v0.8.0-rc.2', '0.8.0-rc.2'],
    ['v1.0.0-beta', '1.0.0-beta'],
  ])('prerelease tag %s is beta only', (tag, version) => {
    expect(releaseChannel({ ref: `refs/tags/${tag}`, sha })).toEqual({
      channel: 'beta',
      version,
      tags: [version, 'beta'],
    });
  });

  it('main is edge by default, still reporting "edge" with sha-<short> tags (PLX-382)', () => {
    expect(releaseChannel({ ref: 'refs/heads/main', sha })).toEqual({
      channel: 'edge',
      version: 'edge',
      tags: ['edge', 'sha-3d71842'],
    });
  });

  it('the daily build of main is nightly, with its own version and tags', () => {
    expect(releaseChannel({ ref: 'refs/heads/main', sha, channel: 'nightly' })).toEqual({
      channel: 'nightly',
      version: 'nightly',
      tags: ['nightly', 'nightly-3d71842'],
    });
  });

  it('a channel hint never turns a tag or a branch into nightly', () => {
    expect(releaseChannel({ ref: 'refs/tags/v0.8.0', sha, channel: 'nightly' }).channel).toBe('stable');
    expect(releaseChannel({ ref: 'refs/heads/feature', sha, channel: 'nightly' }).channel).toBe('dev');
  });

  it.each(['refs/pull/12/merge', 'refs/heads/claude/some-branch', ''])('%s publishes nothing', (ref) => {
    expect(releaseChannel({ ref, sha })).toEqual({ channel: 'dev', version: 'dev', tags: [] });
  });

  it.each(['v0.8', '0.8.0', 'v0.8.0-', 'v0.8.0-beta..1', 'release-1', 'v0.8.0+build.1'])(
    'refuses the non-release tag %s',
    (tag) => {
      expect(() => releaseChannel({ ref: `refs/tags/${tag}`, sha })).toThrow(/not a release tag/);
    },
  );

  it('refuses a main build without a commit', () => {
    expect(() => releaseChannel({ ref: 'refs/heads/main', sha: '' })).toThrow(/not a git SHA/);
  });
});
