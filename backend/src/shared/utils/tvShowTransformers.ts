/**
 * TV Show Data Transformation Utilities for Backend
 *
 * This module consolidates all TV show data transformation logic to eliminate duplication
 * and ensure consistent data handling across the backend application.
 */

// ============================================================================
// Episode Grouping Utilities
// ============================================================================

/**
 * Groups episodes by season number from a flat array
 * @param episodes - Array of episode objects with season and episode numbers
 * @returns Object with season numbers as keys and arrays of episode numbers as values
 */
export function groupEpisodesBySeasonNumber(
  episodes: Array<{ season: number; episode: number }>
): Record<number, number[]> {
  return episodes.reduce((acc, ep) => {
    if (!acc[ep.season]) {
      acc[ep.season] = [];
    }
    if (!acc[ep.season].includes(ep.episode)) {
      acc[ep.season].push(ep.episode);
    }
    return acc;
  }, {} as Record<number, number[]>);
}

/**
 * Flattens grouped episodes back to a flat array
 * @param groupedEpisodes - Object with season numbers as keys and episode arrays as values
 * @returns Array of episode objects with season and episode numbers
 */
export function flattenGroupedEpisodes(
  groupedEpisodes: Record<string | number, number[] | 'all'>
): Array<{ season: number; episode: number }> {
  const episodes: Array<{ season: number; episode: number }> = [];

  Object.entries(groupedEpisodes).forEach(([season, episodeNums]) => {
    if (episodeNums !== 'all' && Array.isArray(episodeNums)) {
      episodeNums.forEach(episode => {
        episodes.push({
          season: parseInt(season, 10),
          episode
        });
      });
    }
  });

  return episodes;
}

/**
 * Counts total episodes from grouped episodes
 * @param groupedEpisodes - Object with season numbers as keys and episode arrays as values
 * @returns Total count of episodes
 */
export function countGroupedEpisodes(
  groupedEpisodes: Record<string | number, number[] | 'all'>
): number {
  return Object.values(groupedEpisodes).reduce((total, episodes) => {
    if (episodes === 'all') return total; // Can't count 'all'
    return total + (Array.isArray(episodes) ? episodes.length : 0);
  }, 0);
}

/**
 * Formats episode list for display (e.g., "S01E01, S01E02, S02E05")
 * @param episodes - Grouped episodes object
 * @returns Formatted string of episode identifiers
 */
export function formatEpisodeList(
  episodes: Record<string | number, number[] | 'all'>
): string {
  const formatted: string[] = [];

  Object.entries(episodes)
    .sort(([a], [b]) => parseInt(a, 10) - parseInt(b, 10))
    .forEach(([season, episodeNums]) => {
      const seasonNum = parseInt(season, 10);
      if (episodeNums === 'all') {
        formatted.push(`S${String(seasonNum).padStart(2, '0')} (all)`);
      } else if (Array.isArray(episodeNums)) {
        episodeNums.sort((a, b) => a - b).forEach(ep => {
          formatted.push(`S${String(seasonNum).padStart(2, '0')}E${String(ep).padStart(2, '0')}`);
        });
      }
    });

  return formatted.join(', ');
}