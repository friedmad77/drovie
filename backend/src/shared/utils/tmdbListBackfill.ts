/**
 * Paged TMDB list fetch with notability backfill.
 *
 * The trending / now-playing list endpoints don't support discover's filters,
 * so when a post-fetch filter (the notability gate) will drop some items we
 * page through the (cheap) list endpoint and accumulate results until we have
 * enough *passing* titles to fill the shelf after filtering — then the caller
 * slices to the shelf size and enriches only those, keeping the expensive
 * per-item enrichment cost flat.
 *
 * Pass a `passes` predicate (e.g. the notability gate) to enable backfill. With
 * no predicate, only the first page is fetched (original behavior). The
 * predicate must agree with the filter the caller applies afterward so the
 * backfill target and the eventual filter count the same items.
 */

import { tmdbGet } from '../tmdb/tmdbClient';
import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('TMDBListBackfill');

interface BackfillOptions<T> {
  target: number;
  maxPages: number;
  passes?: (item: T) => boolean;
  timeout?: number;
}

export async function fetchTmdbListWithBackfill<T>(
  url: string,
  params: Record<string, unknown>,
  options: BackfillOptions<T>,
): Promise<T[]> {
  const { target, maxPages, passes, timeout = 10000 } = options;

  const combined: T[] = [];
  let passingCount = 0;
  const pages = passes ? Math.max(1, maxPages) : 1;

  for (let page = 1; page <= pages; page++) {
    let results: T[];
    try {
      const resp = await tmdbGet<{ results?: T[] }>(url, { params: { ...params, page }, timeout });
      results = (resp.data?.results || []);
    } catch (error) {
      // A later page failing shouldn't sink the shelf — serve what we have.
      logger.warn(`TMDB list fetch failed for ${url} (page ${page}):`, (error as Error).message);
      break;
    }
    if (results.length === 0) break;
    combined.push(...results);

    if (!passes) break;
    passingCount += results.filter(passes).length;
    if (passingCount >= target) break;
  }

  return combined;
}
