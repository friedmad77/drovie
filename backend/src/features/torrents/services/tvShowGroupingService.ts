import { createServiceLogger } from '../../../utils/logger';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import settingsService from '../../admin/services/settingsService';
import torrentScoringService, { MediaType, TorrentScore } from './torrentScoringService';
import torrentSearchService from './torrentSearchService';
import { FilteringStats, TorrentFilterDecision } from './torrentFilteringService';

const logger = createServiceLogger('TVShowGrouping');

/**
 * Detailed filtering + scoring logs for a season pack search.
 * Mirrors the per-request DetailedSearchLogs shape so the same UI
 * (filtering funnel + scoring breakdown) can render season packs.
 */
export interface SeasonPackDetailedLogs {
  filtering?: {
    jackettResultsCount: number;
    filteringStats: FilteringStats;
    filteringDecisions: TorrentFilterDecision[];
    searchQuery: string;
    /** The show's first-air year the pack titles were checked against. */
    showYear?: number;
    /** Raw results dropped because their title carried a different year. */
    yearRejectedCount?: number;
    error?: string;
  };
  scoring?: {
    scoredTorrents: Array<{
      torrent: {
        title: string;
        downloadUrl?: string;
        size: number;
        seeders: number;
        tracker?: string;
        quality?: string;
        source?: string;
      };
      score: TorrentScore;
    }>;
    selectedIndex: number | null;
  };
}

/**
 * TV show grouping for season pack detection
 */
export interface TVShowGrouping {
  show_name: string;
  tmdb_id: number;
  season: number;
  episodes: Array<{
    id: number;
    type: 'movie' | 'episode';
    tmdb_id: number;
    title: string;
    year?: number;
    imdb_id?: string;
    show_name?: string;
    season_number?: number;
    episode_number?: number;
    episode_title?: string;
    air_date?: string;
    tv_request_id?: number;
  }>;
  searchMode: 'season_pack' | 'individual';
  reason: string;
  allEpisodesAired: boolean;
  latestAirDate?: Date;
  futureEpisodes?: number;
  totalSeasonEpisodes?: number;
  seasonPackResult?: {
    torrents: unknown[];
    selected?: unknown;
    detailedLogs?: SeasonPackDetailedLogs;
  };
  selectedMode?: 'season_pack' | 'individual';
}

/**
 * TV Show Grouping Service
 *
 * Handles TV show season pack detection and management:
 * - Groups TV episodes by show and season
 * - Determines if season packs should be used
 * - Searches for and scores season pack torrents
 * - Checks episode air dates via TMDB API
 */
class TVShowGroupingService {
  /**
   * Detect TV show groupings for season pack searches
   */
  async detectTVShowGroupings(requests: Array<{
    id: number;
    type: 'movie' | 'episode';
    tmdb_id: number;
    title: string;
    year?: number;
    imdb_id?: string;
    show_name?: string;
    season_number?: number;
    episode_number?: number;
    episode_title?: string;
    air_date?: string;
    tv_request_id?: number;
  }>): Promise<Record<string, TVShowGrouping>> {
    const tvRequests = requests.filter(r => r.type === 'episode');
    const groupings: Record<string, TVShowGrouping> = {};

    // Group by show and season
    const grouped = new Map<string, Map<number, typeof tvRequests>>();

    for (const request of tvRequests) {
      const showKey = `${request.show_name}_${request.tmdb_id}`;
      if (!grouped.has(showKey)) {
        grouped.set(showKey, new Map());
      }

      const seasons = grouped.get(showKey)!;
      if (!seasons.has(request.season_number!)) {
        seasons.set(request.season_number!, []);
      }

      seasons.get(request.season_number!)!.push(request);
    }

    // Check if we should use season packs
    const minEpisodesSetting = await settingsService.getSetting('torrent_tv_min_episodes_for_pack');
    const checkAirDatesSetting = await settingsService.getSetting('torrent_tv_check_air_dates');
    const minEpisodes = parseInt(minEpisodesSetting?.value || '3');
    const checkAirDates = checkAirDatesSetting?.value === 'true';

    for (const [showKey, seasons] of grouped) {
      for (const [seasonNum, episodes] of seasons) {
        const [showName, tmdbId] = showKey.split('_');
        const groupKey = `${showName}_S${seasonNum}`;

        // Check episode count
        if (episodes.length < minEpisodes) {
          groupings[groupKey] = {
            show_name: showName,
            tmdb_id: parseInt(tmdbId),
            season: seasonNum,
            episodes,
            searchMode: 'individual',
            reason: 'too_few_episodes',
            allEpisodesAired: true
          };
          continue;
        }

        // Check air dates if enabled
        if (checkAirDates) {
          const allAired = await this.checkAllEpisodesAired(parseInt(tmdbId), seasonNum);

          if (!allAired) {
            groupings[groupKey] = {
              show_name: showName,
              tmdb_id: parseInt(tmdbId),
              season: seasonNum,
              episodes,
              searchMode: 'individual',
              reason: 'still_airing',
              allEpisodesAired: false
            };
            logger.info(`Season ${seasonNum} of ${showName} still airing, using individual searches`);
            continue;
          }
        }

        // Use season pack search
        groupings[groupKey] = {
          show_name: showName,
          tmdb_id: parseInt(tmdbId),
          season: seasonNum,
          episodes,
          searchMode: 'season_pack',
          reason: 'complete_season',
          allEpisodesAired: true
        };
        logger.info(`Season ${seasonNum} of ${showName} complete, will search for season pack`);
      }
    }

    return groupings;
  }

  /**
   * Check if all episodes in a season have aired
   */
  async checkAllEpisodesAired(tmdbId: number, seasonNumber: number): Promise<boolean> {
    try {
      const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
      if (!tmdbApiKey?.value) {
        logger.warn('TMDB API key not configured, assuming all episodes aired');
        return true;
      }

      // Query TMDB for season information, through the shared client so this
      // shares the process-wide TMDB concurrency budget and 429 handling.
      const response = await tmdbGet<{ episodes: Array<{ air_date?: string }> }>(
        `/tv/${tmdbId}/season/${seasonNumber}`,
        { params: { api_key: tmdbApiKey.value } }
      );

      const seasonData = response.data;
      const today = new Date();

      // Check if all episodes have aired
      const allAired = seasonData.episodes.every((episode: { air_date?: string }) => {
        if (!episode.air_date) return false;
        const airDate = new Date(episode.air_date);
        return airDate <= today;
      });

      return allAired;

    } catch (error) {
      logger.error('Error checking air dates:', error);
      return true; // Assume aired on error
    }
  }

  /**
   * Search for season pack torrents for TV show groupings
   */
  async processSeasonPacksForGroupings(
    groupings: Record<string, TVShowGrouping>
  ): Promise<Record<string, TVShowGrouping>> {
    const updatedGroupings = { ...groupings };

    for (const [key, grouping] of Object.entries(groupings)) {
      // Only search for season packs when searchMode is 'season_pack'
      if (grouping.searchMode === 'season_pack') {
        logger.info(`Searching for season pack: ${grouping.show_name} S${String(grouping.season).padStart(2, '0')}`);

        try {
          // Episode `year` is the show's first_air_date year (see bulkOperationRepository)
          const showYear = grouping.episodes.find(ep => ep.year)?.year;
          const searchResult = await torrentSearchService.searchForSeasonPack(
            grouping.show_name,
            grouping.season,
            showYear
          );
          const { torrents, filteringStats, filteringDecisions, searchQuery } = searchResult;
          // What the picker needs to show that the year was used, and how much it cut.
          const yearFilterInfo = showYear
            ? {
                showYear,
                yearRejectedCount: (filteringDecisions || []).filter(decision =>
                  decision.filters.contentMatch?.reason?.includes('Year mismatch')
                ).length
              }
            : {};

          if (torrents.length > 0) {
            // Score and select best season pack using per-episode size
            const scoredTorrents = await torrentScoringService.scoreTorrents(
              torrents.map((t, originalIndex) => ({ ...t, originalIndex })),
              'season' as MediaType,
              grouping.episodes.length, // Pass episode count for per-episode size scoring
              showYear // Bonus for titles that carry the show's year
            );

            // Get all scored torrents for the result

            const allScored = scoredTorrents.map(scored => ({
              title: scored.torrent.title,
              downloadUrl: (scored.torrent as any).downloadUrl,
              size: scored.torrent.size,
              seeders: scored.torrent.seeders,
              quality: scored.torrent.quality,
              source: scored.torrent.source,
              score: scored.score,
              index: (scored.torrent as typeof scored.torrent & { originalIndex: number }).originalIndex
            }));

            // Best torrent is first after sorting
            const selected = allScored.length > 0 ? allScored[0] : undefined;

            // Build detailed logs mirroring the per-request DetailedSearchLogs
            // shape so the bulk UI can show the season pack filtering funnel
            // and full scoring breakdown.
            const detailedLogs: SeasonPackDetailedLogs = {
              filtering: filteringStats
                ? {
                    jackettResultsCount: filteringStats.totalResults,
                    filteringStats,
                    filteringDecisions: filteringDecisions || [],
                    searchQuery,
                    ...yearFilterInfo
                  }
                : undefined,
              scoring: {
                scoredTorrents: scoredTorrents.map(scored => ({
                  torrent: {
                    title: scored.torrent.title,
                    downloadUrl: (scored.torrent as any).downloadUrl,
                    size: scored.torrent.size,
                    seeders: scored.torrent.seeders,
                    tracker: (scored.torrent as any).tracker,
                    quality: scored.torrent.quality,
                    source: scored.torrent.source
                  },
                  score: scored.score
                })),
                // Best torrent is sorted first, so the selected index is 0
                selectedIndex: scoredTorrents.length > 0 ? 0 : null
              }
            };

            updatedGroupings[key] = {
              ...grouping,
              seasonPackResult: {
                torrents: allScored,
                selected,
                detailedLogs
              }
            } as any;


            logger.info(`Found ${torrents.length} season pack torrents for ${grouping.show_name} S${String(grouping.season).padStart(2, '0')}, selected: ${selected?.title || 'none'}`);
          } else {
            // Preserve filtering diagnostics even when nothing survived the
            // pipeline, so the UI can explain why no season pack was found.
            updatedGroupings[key] = {
              ...grouping,
              seasonPackResult: {
                torrents: [],
                selected: undefined,
                detailedLogs: {
                  filtering: filteringStats
                    ? {
                        jackettResultsCount: filteringStats.totalResults,
                        filteringStats,
                        filteringDecisions: filteringDecisions || [],
                        searchQuery,
                        ...yearFilterInfo,
                        error: searchResult.error
                      }
                    : undefined,
                  scoring: { scoredTorrents: [], selectedIndex: null }
                }
              }
            } as any;

            logger.warn(`No season pack torrents found for ${grouping.show_name} S${String(grouping.season).padStart(2, '0')}`);
          }
        } catch (error) {
          logger.error(`Error searching for season pack ${grouping.show_name} S${grouping.season}:`, error);
        }

        // Add delay between season pack searches
        await torrentSearchService.delay();
      }
    }

    return updatedGroupings;
  }
}

// Export singleton instance
export const tvShowGroupingService = new TVShowGroupingService();
export default tvShowGroupingService;
