import { Router } from 'express';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { buildSectionConfig, SectionConfig } from '../../admin/services/sectionConfigService';
import { internalGet, normalizeItems } from '../../../shared/utils/internalApi';
import { createServiceLogger } from '../../../utils/logger';
import forYouAggregator from '../../personalization/services/forYouAggregator';
import { DEFAULT_FOR_YOU_LIMIT } from '../../personalization/types';

const logger = createServiceLogger('DiscoverBatch');
const router = Router();

/** Map section ID → internal API path (bypasses nginx, hits localhost directly). */
const sectionPathMap: Record<string, { path: string; type: 'media' | 'people' | 'curated-lists' }> = {
  'featured-movies':  { path: '/api/movies/trending/week', type: 'media' },
  'featured-tv':      { path: '/api/tv/trending',          type: 'media' },
  'popular-people':   { path: '/api/movies/person/popular', type: 'people' },
  'in-theaters':      { path: '/api/movies/now-playing',    type: 'media' },
  'streaming-movies': { path: '/api/movies/streaming',      type: 'media' },
  'streaming-tv':     { path: '/api/tv/streaming',          type: 'media' },
  // Promo shelf cards are sourced from /api/lists (same source as web CuratedListsPromo).
  'curated-lists-promo': { path: '/api/lists', type: 'curated-lists' },
};

function getSectionRoute(
  sectionId: string,
  config: SectionConfig
): { path: string; type: 'media' | 'people' | 'curated-lists' } | null {
  if (sectionPathMap[sectionId]) {
    return sectionPathMap[sectionId];
  }
  if (sectionId.startsWith('pinned-list-')) {
    const list = config.pinnedLists.find(l => l.sectionId === sectionId);
    if (list) {
      return { path: `/api/lists/${list.id}/items`, type: 'media' };
    }
  }
  return null;
}

interface BatchSectionPagination {
  page: number;
  per_page: number;
  total_count: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

interface BatchSection {
  id: string;
  title: string;
  type: 'media' | 'people' | 'curated-lists';
  items: unknown[];
  pagination?: BatchSectionPagination;
}

interface CuratedListSampleItem {
  tmdb_id?: number;
  media_type?: 'movie' | 'tv' | string;
}

interface CuratedListPromoItem {
  id?: number | string;
  sample_items?: CuratedListSampleItem[];
  [key: string]: unknown;
}

interface DiscoverMediaSummary {
  poster_path?: string | null;
  backdrop_path?: string | null;
}

function extractPagination(data: unknown): BatchSectionPagination | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const raw = (data as { pagination?: unknown }).pagination;
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  const page = num(p.page);
  const perPage = num(p.per_page);
  const totalCount = num(p.total_count);
  const totalPages = num(p.total_pages);
  const hasNext = bool(p.has_next);
  const hasPrev = bool(p.has_prev);
  if (page === undefined || perPage === undefined || totalCount === undefined
      || totalPages === undefined || hasNext === undefined || hasPrev === undefined) {
    return undefined;
  }
  return { page, per_page: perPage, total_count: totalCount, total_pages: totalPages, has_next: hasNext, has_prev: hasPrev };
}

async function enrichCuratedListItems(items: unknown[], authHeader: string | undefined): Promise<unknown[]> {
  const curatedItems = items as CuratedListPromoItem[];
  return Promise.all(curatedItems.map(async (item) => {
    const first = item.sample_items?.[0];
    const tmdbId = first?.tmdb_id;
    const mediaType = first?.media_type === 'tv' ? 'tv' : 'movie';
    if (!tmdbId || typeof tmdbId !== 'number') return item;
    const summary = await internalGet<DiscoverMediaSummary>(
      mediaType === 'tv' ? `/api/tv/${tmdbId}` : `/api/movies/${tmdbId}`,
      {},
      authHeader
    );
    if (!summary) return item;
    return {
      ...item,
      posterPath: summary.poster_path ?? null,
      backdropPath: summary.backdrop_path ?? null,
    };
  }));
}

/**
 * GET /sections — single batch endpoint that returns config + all discover sections.
 * Replaces 13+ sequential requests with one round-trip.
 */
router.get('/sections', authenticateToken, async (req: AuthenticatedRequest, res) => {
  const start = Date.now();
  try {
    const config = await buildSectionConfig();
    const authHeader = req.headers.authorization;

    const enabledSections = config.sectionOrder.filter(id => {
      if (config.sectionEnabled[id] === false) return false;
      return getSectionRoute(id, config) !== null;
    });

    const results = await Promise.allSettled(
      enabledSections.map(async (sectionId): Promise<BatchSection | null> => {
        const route = getSectionRoute(sectionId, config)!;
        const title = config.sectionTitles[sectionId] || sectionId;
        // Pinned-list paths are themselves authenticated; pass the bearer
        // through. Public discovery paths don't need it.
        const needsAuth = sectionId.startsWith('pinned-list-');
        // Pinned-list shelves paginate client-side. Bump the first page from
        // the route's default (20) to 50 so users see a meaningful initial
        // window before prefetch fires.
        const params = sectionId.startsWith('pinned-list-') ? { per_page: 50 } : {};

        const data = await internalGet(route.path, params, needsAuth ? authHeader : undefined);
        if (data == null) return null;
        const normalized = normalizeItems(data);
        const items = sectionId === 'curated-lists-promo'
          ? await enrichCuratedListItems(normalized.slice(0, 15), authHeader)
          : normalized;
        if (items.length === 0) {
          logger.debug(`[${sectionId}] empty response`);
          return null;
        }
        const pagination = extractPagination(data);
        return { id: sectionId, title, type: route.type, items, ...(pagination ? { pagination } : {}) };
      })
    );

    // Collect successful, non-null sections in order
    const sections: BatchSection[] = [];
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        sections.push(result.value);
      }
    }

    const elapsed = Date.now() - start;
    logger.info(`[batch] Loaded ${sections.length} sections in ${elapsed}ms`);

    res.json({ config, sections });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[batch] Failed: ${message}`);
    res.status(500).json({ error: 'Failed to load discover sections' });
  }
});

/**
 * GET /for-you — Band-2 personalized shelves derived from the user's taste
 * vector. See features/personalization/services/forYouAggregator.ts for the
 * generator pipeline. Lives in this file so it sits next to /sections in
 * the discoverBatch router (both mounted under /api/discover).
 */
router.get('/for-you', authenticateToken, async (req: AuthenticatedRequest, res) => {
  const start = Date.now();
  try {
    const userId = req.user!.id;
    const limitParam = req.query.limit;
    const limit = typeof limitParam === 'string'
      ? Math.max(1, Math.min(50, Number.parseInt(limitParam, 10) || DEFAULT_FOR_YOU_LIMIT))
      : DEFAULT_FOR_YOU_LIMIT;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const response = await forYouAggregator.getForYou(userId, limit, req.headers.authorization, { forceRefresh });
    const elapsed = Date.now() - start;
    logger.info(`[for-you] user=${userId} sections=${response.sections.length} promptSurvey=${response.promptSurvey} force=${forceRefresh} ${elapsed}ms`);
    res.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[for-you] Failed: ${message}`);
    res.status(500).json({ error: 'Failed to load for-you sections' });
  }
});

export default router;
