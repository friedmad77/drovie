import settingsService from './settingsService';
import traktService from '../../movies/services/traktService';

export interface SectionConfig {
  sectionOrder: string[];
  sectionTitles: Record<string, string>;
  sectionEnabled: Record<string, boolean>;
  pinnedLists: { id: number; name: string; sectionId: string }[];
}

/**
 * Build the section configuration from DB settings + pinned lists.
 * Shared between GET /settings/public and GET /discover/sections.
 */
export async function buildSectionConfig(): Promise<SectionConfig> {
  const settings = await settingsService.getPublicSettings();

  const orderSetting = settings.find(s => s.key === 'homepage_section_order');
  const sectionOrder: string[] = orderSetting ? JSON.parse(orderSetting.value || '[]') : [];

  // Ensure continue-watching is in section order
  if (!sectionOrder.includes('continue-watching')) {
    const userRequestsIndex = sectionOrder.indexOf('user-requests');
    if (userRequestsIndex !== -1) {
      sectionOrder.splice(userRequestsIndex + 1, 0, 'continue-watching');
    } else {
      sectionOrder.push('continue-watching');
    }
  }

  // Ensure for-you is in section order (prepend to the first Discover-page
  // section so it renders at the top of the Discover feed).
  if (!sectionOrder.includes('for-you')) {
    const firstDiscoverIdx = sectionOrder.findIndex((id: string) =>
      ['featured-movies', 'featured-tv', 'popular-people', 'in-theaters',
       'streaming-movies', 'streaming-tv', 'curated-lists-promo'].includes(id)
    );
    if (firstDiscoverIdx !== -1) {
      sectionOrder.splice(firstDiscoverIdx, 0, 'for-you');
    } else {
      sectionOrder.push('for-you');
    }
  }

  const titleSettings = settings.filter(s => s.key.startsWith('section_title_'));
  const sectionTitles = titleSettings.reduce((acc, setting) => {
    const dbSectionId = setting.key.replace('section_title_', '');
    const frontendSectionId = dbSectionId.replace(/_/g, '-');
    acc[frontendSectionId] = setting.value || '';
    return acc;
  }, {} as Record<string, string>);

  const enabledSettings = settings.filter(s =>
    s.key.includes('enable_request_statistics') ||
    s.key.includes('enable_trending_movies') ||
    s.key.includes('enable_featured_tv_shows') ||
    s.key.includes('enable_in_theaters') ||
    s.key.includes('enable_popular_people') ||
    s.key.includes('enable_streaming_movies') ||
    s.key.includes('enable_streaming_tv_shows') ||
    s.key.includes('enable_recently_added_tv_shows') ||
    s.key.includes('enable_recently_added') ||
    s.key.includes('enable_continue_watching') ||
    s.key.includes('enable_for_you') ||
    s.key.includes('enable_curated_lists_promo') ||
    s.key.includes('enable_torrent_search')
  );

  const sectionEnabled = enabledSettings.reduce((acc, setting) => {
    let sectionId = '';
    if (setting.key.includes('enable_request_statistics')) sectionId = 'request-stats';
    else if (setting.key.includes('enable_trending_movies')) sectionId = 'featured-movies';
    else if (setting.key.includes('enable_featured_tv_shows')) sectionId = 'featured-tv';
    else if (setting.key.includes('enable_in_theaters')) sectionId = 'in-theaters';
    else if (setting.key.includes('enable_streaming_movies')) sectionId = 'streaming-movies';
    else if (setting.key.includes('enable_streaming_tv_shows')) sectionId = 'streaming-tv';
    else if (setting.key.includes('enable_recently_added_tv_shows')) sectionId = 'recently-added-tv';
    else if (setting.key.includes('enable_recently_added')) sectionId = 'recently-added-movies';
    else if (setting.key.includes('enable_continue_watching')) sectionId = 'continue-watching';
    else if (setting.key.includes('enable_for_you')) sectionId = 'for-you';
    else if (setting.key.includes('enable_curated_lists_promo')) sectionId = 'curated-lists-promo';
    else if (setting.key.includes('enable_popular_people')) sectionId = 'popular-people';

    if (sectionId) {
      acc[sectionId] = setting.value === 'true';
    }
    return acc;
  }, {} as Record<string, boolean>);

  // Admin sections are always enabled
  sectionEnabled['pending-approvals'] = true;
  sectionEnabled['ready-for-download'] = true;
  sectionEnabled['user-requests'] = true;

  // Default continue-watching to true if not explicitly set
  if (sectionEnabled['continue-watching'] === undefined) {
    sectionEnabled['continue-watching'] = true;
  }
  // Default for-you to true if not explicitly set
  if (sectionEnabled['for-you'] === undefined) {
    sectionEnabled['for-you'] = true;
  }

  // Fetch pinned lists
  const pinnedLists = await traktService.getPinnedLists();
  const pinnedSectionIds = pinnedLists.map(list => `pinned-list-${list.id}`);

  for (const list of pinnedLists) {
    const sectionId = `pinned-list-${list.id}`;
    sectionTitles[sectionId] = list.name;
    sectionEnabled[sectionId] = true;

    if (!sectionOrder.includes(sectionId)) {
      sectionOrder.push(sectionId);
    }
  }

  // Remove unpinned lists from section order
  const filteredSectionOrder = sectionOrder.filter((sectionId: string) => {
    if (sectionId.startsWith('pinned-list-')) {
      return pinnedSectionIds.includes(sectionId);
    }
    return true;
  });

  return {
    sectionOrder: filteredSectionOrder,
    sectionTitles,
    sectionEnabled,
    pinnedLists: pinnedLists.map(list => ({
      id: list.id,
      name: list.name,
      sectionId: `pinned-list-${list.id}`
    }))
  };
}
