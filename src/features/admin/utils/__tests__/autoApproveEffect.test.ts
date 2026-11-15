import { describe, it, expect } from 'vitest';
import { autoApproveEffect } from '../autoApproveEffect';
import type { Setting } from '../../../../shared/types/settings';

const settings = (values: Record<string, string>): Setting[] =>
  Object.entries(values).map(([key, value], id) => ({ id, key, value, description: null, category: 'x', is_sensitive: false }) as unknown as Setting);

describe('autoApproveEffect (PLX-250)', () => {
  it('applies when Radarr or Sonarr downloads that type', () => {
    const s = settings({ download_provider_movies: 'radarr', download_provider_tv: 'sonarr' });
    expect(autoApproveEffect(s, 'movies')).toMatchObject({ applies: true, explanation: expect.stringContaining('Radarr') });
    expect(autoApproveEffect(s, 'tv')).toMatchObject({ applies: true, explanation: expect.stringContaining('Sonarr') });
  });

  it('applies with put.io only when auto-pick is set to auto-approved users', () => {
    const on = settings({ download_provider_movies: 'putio', torrent_auto_pick_movies: 'auto_approved' });
    expect(autoApproveEffect(on, 'movies').applies).toBe(true);
  });

  it('does nothing with put.io when auto-pick is off or on for everyone, and points at Release rules', () => {
    const off = settings({ download_provider_tv: 'putio', torrent_auto_pick_tv: 'off' });
    expect(autoApproveEffect(off, 'tv')).toMatchObject({ applies: false, fix: 'release_rules', explanation: expect.stringContaining('auto-pick is off') });
    const everyone = settings({ download_provider_tv: 'putio', torrent_auto_pick_tv: 'everyone' });
    expect(autoApproveEffect(everyone, 'tv')).toMatchObject({ applies: false, fix: 'release_rules' });
    const unset = settings({ download_provider_tv: 'putio' });
    expect(autoApproveEffect(unset, 'tv')).toMatchObject({ applies: false, fix: 'release_rules' });
  });

  it('does nothing when Download with is Off, and points at Download client', () => {
    expect(autoApproveEffect(settings({ download_provider_movies: 'none' }), 'movies'))
      .toMatchObject({ applies: false, fix: 'download_client' });
  });
});
