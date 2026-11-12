import { describe, it, expect } from 'vitest';
import {
  categories,
  LEGACY_SECTION_ROUTES,
  getSectionForSetting,
  getSectionById,
  sectionPath,
} from '../categories';

describe('settings categories', () => {
  const sections = categories.flatMap(c => c.sections);

  it('has the six groups in setup order', () => {
    expect(categories.map(c => c.id)).toEqual([
      'general', 'connections', 'downloads', 'discover', 'notifications', 'system',
    ]);
  });

  it('gives every page a unique id', () => {
    const ids = sections.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('maps each database category to at most one section', () => {
    // cache_config used to be mapped twice, so the same fields rendered on
    // two different pages.
    const seen = new Map<string, string>();
    for (const section of sections) {
      for (const dbCategory of section.databaseCategories) {
        expect(seen.get(dbCategory), `${dbCategory} is in ${seen.get(dbCategory)} and ${section.id}`).toBeUndefined();
        seen.set(dbCategory, section.id);
      }
    }
  });

  it('claims each key on at most one page', () => {
    const seen = new Map<string, string>();
    for (const section of sections) {
      for (const key of section.keys ?? []) {
        expect(seen.get(key), `${key} is claimed by ${seen.get(key)} and ${section.id}`).toBeUndefined();
        seen.set(key, section.id);
      }
    }
  });

  it('does not surface the dead `system` scheduler keys', () => {
    // scheduler_enabled, scheduler_interval_minutes and
    // availability_service_enabled are never read; the real switch is
    // plex_auto_detection in the `scheduler` category.
    expect(sections.some(s => s.databaseCategories.includes('system'))).toBe(false);
  });

  it('sends a claimed key to its page even when its category maps elsewhere', () => {
    expect(getSectionForSetting('auto_archive_after_hours', 'scheduler')).toBe('requests');
    expect(getSectionForSetting('plex_auto_detection', 'scheduler')).toBe('background_jobs');
    expect(getSectionForSetting('server_name', 'email_config')).toBe('server');
    expect(getSectionForSetting('email_app_url', 'email_config')).toBe('server');
    expect(getSectionForSetting('smtp_host', 'email_config')).toBe('email');
  });

  it('puts the Plex connection, sync and webhook settings on one page', () => {
    expect(getSectionForSetting('plex_server_url', 'plex_config')).toBe('plex');
    expect(getSectionForSetting('plex_sync_enabled', 'plex')).toBe('plex');
    expect(getSectionForSetting('webhook_enabled', 'plex_config')).toBe('plex');
  });

  it('redirects every old page to one that exists, in the right group', () => {
    for (const [old, target] of Object.entries(LEGACY_SECTION_ROUTES)) {
      const category = categories.find(c => c.id === target.category);
      expect(category?.sections.some(s => s.id === target.section), `${old} → ${target.category}/${target.section}`).toBe(true);
    }
  });

  it('builds page URLs', () => {
    expect(sectionPath('system', 'background_jobs')).toBe('/settings/system/background_jobs');
    expect(getSectionById('background_jobs')?.name).toBe('Background jobs');
  });
});
