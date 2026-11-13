import { Setting } from '../../../shared/types/settings';
import { categories, CategoryId, SectionId, getSectionForSetting, sectionPath } from '../config/categories';
import { settingLabel } from './settingLabel';

export interface SearchEntry {
  /** A setting key, or null for a whole page. */
  key: string | null;
  label: string;
  detail: string;
  categoryId: CategoryId;
  sectionId: SectionId;
  /** "Connections › Plex" */
  where: string;
}

/** Bookkeeping rows the app writes itself; nothing to set. */
const INTERNAL = /(_last_run|_last_full_run|_last_sent_at|_machine_id|_owner_id|^setup_completed$|^homepage_section_order$|^torrent_trackers_configured$)/;

/** The anchor a field renders with, so search can scroll to it. */
export const settingAnchorId = (key: string): string => `setting-${key}`;

/** Where a search result goes: the page, plus the field's anchor. */
export const searchEntryPath = (entry: SearchEntry): string =>
  sectionPath(entry.categoryId, entry.sectionId) + (entry.key ? `#${settingAnchorId(entry.key)}` : '');

export function buildSearchIndex(settings: Setting[]): SearchEntry[] {
  const entries: SearchEntry[] = [];
  const whereFor = (sectionId: SectionId) => {
    for (const category of categories) {
      const section = category.sections.find(s => s.id === sectionId);
      if (section) return { category, section };
    }
    return null;
  };

  for (const category of categories) {
    for (const section of category.sections) {
      entries.push({
        key: null,
        label: section.name,
        detail: section.description,
        categoryId: category.id,
        sectionId: section.id,
        where: category.name,
      });
    }
  }

  for (const setting of settings) {
    if (INTERNAL.test(setting.key) || setting.key.startsWith('section_title_')) continue;
    const sectionId = getSectionForSetting(setting.key, setting.category);
    const place = sectionId ? whereFor(sectionId) : null;
    if (!place) continue;
    entries.push({
      key: setting.key,
      label: settingLabel(setting.key),
      detail: setting.description || '',
      categoryId: place.category.id,
      sectionId: place.section.id,
      where: `${place.category.name} › ${place.section.name}`,
    });
  }
  return entries;
}

/** Best matches first: label prefix, then label, then description, then key. */
export function searchSettings(index: SearchEntry[], query: string, limit = 8): SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const score = (e: SearchEntry): number => {
    const label = e.label.toLowerCase();
    if (label.startsWith(q)) return e.key ? 4 : 5;
    if (label.includes(q)) return 3;
    if (e.detail.toLowerCase().includes(q)) return 2;
    if (e.key && e.key.replace(/_/g, ' ').includes(q)) return 1;
    return 0;
  };
  return index
    .map(entry => ({ entry, s: score(entry) }))
    .filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s || a.entry.label.localeCompare(b.entry.label))
    .slice(0, limit)
    .map(r => r.entry);
}
