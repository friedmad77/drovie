import { describe, it, expect } from 'vitest';
import { settingLabel } from '../settingLabel';

describe('settingLabel', () => {
  it('derives sentence case and keeps acronyms', () => {
    expect(settingLabel('torrent_min_seeders')).toBe('Minimum seeders to show in search'); // override
    expect(settingLabel('push_app_name')).toBe('Push app name');
    expect(settingLabel('push_enable_vibration')).toBe('Push enable vibration');
    expect(settingLabel('newsletter_max_tv_shows')).toBe('Newsletter max TV shows');
  });

  it('moves a trailing unit into brackets', () => {
    expect(settingLabel('push_auto_cleanup_interval_hours')).toBe('Push auto cleanup interval (hours)');
    expect(settingLabel('torrent_movie_max_size_gb')).toBe('Movie maximum'); // override
    expect(settingLabel('nas_storage_size_gb')).toBe('NAS storage size (GB)');
    expect(settingLabel('newsletter_frequency_days')).toBe('Newsletter frequency (days)');
  });

  it('uses the override where the key reads badly', () => {
    expect(settingLabel('email_app_url')).toBe('Public address');
    expect(settingLabel('plex_check_delay_ms')).toBe('Plex check delay (ms)');
  });
});
