import { describe, it, expect } from 'vitest';
import type { Setting } from '../../../../shared/types/settings';
import { buildSearchIndex, searchSettings, searchEntryPath, settingAnchorId } from '../settingsSearch';

const s = (key: string, category: string, description = ''): Setting =>
  ({ key, value: '', category, description, is_sensitive: false } as unknown as Setting);

const settings = [
  s('plex_token', 'plex', 'Token used to talk to your Plex server'),
  s('smtp_host', 'email', 'Outgoing mail server'),
  s('torrent_min_seeders', 'torrent', 'Skip releases with fewer seeders'),
  s('newsletter_last_sent_at', 'newsletter'),
  s('section_title_trending', 'section_config'),
];

describe('settings search', () => {
  const index = buildSearchIndex(settings);

  it('leaves out bookkeeping keys and shelf titles', () => {
    const keys = index.map(e => e.key);
    expect(keys).not.toContain('newsletter_last_sent_at');
    expect(keys).not.toContain('section_title_trending');
  });

  it('finds a setting by its label and links to its anchor', () => {
    const [first] = searchSettings(index, 'smtp');
    expect(first.key).toBe('smtp_host');
    expect(searchEntryPath(first)).toMatch(new RegExp(`#${settingAnchorId('smtp_host')}$`));
  });

  it('matches descriptions too', () => {
    expect(searchSettings(index, 'outgoing mail').map(e => e.key)).toContain('smtp_host');
  });

  it('lists pages ahead of fields with the same prefix', () => {
    const results = searchSettings(index, 'plex');
    expect(results[0].key).toBeNull();
    expect(results.some(e => e.key === 'plex_token')).toBe(true);
  });

  it('needs at least two characters', () => {
    expect(searchSettings(index, 'p')).toEqual([]);
  });
});
