import { Router } from 'express';
import { Response } from 'express';
import traktService, { TraktService } from '../../movies/services/traktService';
import tmdbListService from '../../movies/services/tmdbListService';
import settingsService from '../../admin/services/settingsService';
import { resolveListItemsPage } from '../services/listItemsResolver';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';
import auditLogService from '../../admin/services/auditLogService';
import jwt from 'jsonwebtoken';
import { createServiceLogger } from '../../../utils/logger';
import { refreshPlexAvailabilityWithFallback } from '../../../shared/utils/plexAvailabilityRefresh';
import plexSearchService from '../../plex/services/plexSearchService';
import { convertHttpToHttps } from '../../../shared/utils/httpUtils';

const logger = createServiceLogger('Lists');

const router = Router();

// Helper function to handle external API errors consistently
function handleExternalAPIError(error: unknown, res: Response, serviceName: string) {
  logger.error(`Error with ${serviceName}:`, error);
  
  // Handle axios errors with specific status codes
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as { response?: { status?: number; headers?: Record<string, string> } };
    if (axiosError.response?.status === 429) {
      return res.status(429).json({ 
        error: `${serviceName} rate limit exceeded`,
        details: 'Please wait a moment before trying again',
        retryAfter: axiosError.response?.headers?.['retry-after'] || 60
      });
    }
    if (axiosError.response?.status === 401) {
      return res.status(503).json({
        error: `${serviceName} authentication failed`,
        details: `Invalid or expired ${serviceName} API key`
      });
    }
    if (axiosError.response?.status && axiosError.response.status >= 500) {
      return res.status(503).json({
        error: `${serviceName} temporarily unavailable`,
        details: `The ${serviceName.toLowerCase()} service is experiencing issues`
      });
    }
  }
  
  // Handle network/timeout errors
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      return res.status(408).json({
        error: 'Request timeout',
        details: `${serviceName} service did not respond in time`
      });
    }
    if (error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
      return res.status(503).json({
        error: `${serviceName} service unavailable`,
        details: 'Unable to connect to the service'
      });
    }
  }
  
  // Generic error fallback
  return res.status(500).json({
    error: `${serviceName} error`,
    details: 'An unexpected error occurred'
  });
}

// Get all curated lists
router.get('/', async (req, res) => {
  try {
    // Check if curated lists are enabled
    const enabledSetting = await settingsService.getSetting('curated_lists_enabled');
    if (enabledSetting?.value !== 'true') {
      return res.status(404).json({ error: 'Curated lists feature is disabled' });
    }

    // Check if this is an admin request to see all lists (including inactive)
    const showAll = req.query.admin === 'true';
    
    if (showAll) {
      // For admin interface, show all lists (active and inactive)
      const lists = await traktService.getAllCuratedLists();
      return res.json(lists);
    } else {
      // For public interface, show only active lists
      const lists = await traktService.getCuratedLists();
      return res.json(lists);
    }
  } catch (error) {
    logger.error('Error getting curated lists:', error);
    res.status(500).json({ error: 'Failed to get curated lists' });
  }
});

// Get lists containing a specific media item (movie or TV show)
router.get('/by-media', async (req, res) => {
  try {
    const tmdbId = parseInt(req.query.tmdb_id as string);
    const mediaType = req.query.media_type as 'movie' | 'tv';

    if (isNaN(tmdbId) || !['movie', 'tv'].includes(mediaType)) {
      return res.status(400).json({
        error: 'Invalid parameters. Required: tmdb_id (number), media_type (movie|tv)'
      });
    }

    const result = await pool.query(`
      SELECT
        cl.id,
        cl.name,
        cl.description,
        cl.category,
        cl.media_type,
        cl.is_pinned,
        cl.sort_order,
        li.position,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'movie') as movie_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id AND media_type = 'tv') as tv_count,
        (SELECT COUNT(*) FROM list_items WHERE list_id = cl.id) as item_count,
        (
          SELECT json_agg(json_build_object('tmdb_id', sub.tmdb_id, 'media_type', sub.media_type))
          FROM (
            SELECT tmdb_id, media_type
            FROM list_items
            WHERE list_id = cl.id
            ORDER BY position
            LIMIT 4
          ) sub
        ) as sample_items
      FROM list_items li
      JOIN curated_lists cl ON li.list_id = cl.id
      WHERE li.tmdb_id = $1
        AND li.media_type = $2
        AND cl.is_active = true
      ORDER BY cl.sort_order, cl.name
    `, [tmdbId, mediaType]);

    const lists = result.rows.map(row => ({
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category,
      media_type: row.media_type,
      is_pinned: row.is_pinned,
      position: row.position,
      movie_count: parseInt(row.movie_count) || 0,
      tv_count: parseInt(row.tv_count) || 0,
      item_count: parseInt(row.item_count) || 0,
      sample_items: row.sample_items || []
    }));

    logger.debug(`Found ${lists.length} lists containing ${mediaType} ${tmdbId}`);
    res.json({ lists });
  } catch (error) {
    logger.error('Error getting lists by media:', error);
    res.status(500).json({ error: 'Failed to get lists containing this media' });
  }
});

// Get popular lists from Trakt.tv or TMDB (admin only)
router.get('/popular', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const type = req.query.type as string || 'movies';
    const source = req.query.source as string || 'trakt';
    
    if (source === 'tmdb') {
      // Get TMDB popular lists
      const tmdbLists = await tmdbListService.getPopularLists();
      
      // Transform to match frontend expectations
      const suggestions = tmdbLists.map((list) => ({
        name: list.name,
        description: list.description,
        tmdb_list_id: list.id,
        source_type: 'tmdb',
        item_count: list.item_count,
        created_by: list.created_by
      }));
      
      return res.json(suggestions);
    } else {
      // Get Trakt popular lists (existing functionality)
      const popularLists = await traktService.getPopularLists(type);
      
      // Transform the data to include the information we need
      // Handle potential nesting - popular lists might have list data nested
       
      const suggestions = popularLists.map((item: any) => {
         
        const list = (item as any).list || item; // Handle if the list data is nested under 'list'
        return {
          name: list.name || 'Untitled List',
          description: list.description || '',
          slug: list.ids?.slug || '',
          username: list.user?.username || list.user?.ids?.slug || 'unknown',
          source_type: 'trakt',
          item_count: list.item_count || 0,
          comment_count: list.comment_count || 0,
          like_count: list.likes || 0,
          privacy: list.privacy || 'public',
          display_numbers: list.display_numbers,
          allow_comments: list.allow_comments,
          sort_by: list.sort_by,
          sort_how: list.sort_how,
          updated_at: list.updated_at
        };
      });

      return res.json(suggestions);
    }
  } catch (error) {
    logger.error('Error fetching popular lists:', error);
    if (error && typeof error === 'object' && 'response' in error) {
      return handleExternalAPIError(error, res, 'Trakt.tv');
    }
    res.status(500).json({ error: 'Failed to fetch popular lists' });
  }
});

// Search lists by query (admin only)
router.get('/search', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const query = req.query.q as string;
    const type = req.query.type as string || 'movies';
    const source = req.query.source as string || 'trakt';
    
    if (!query || query.trim().length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters long' });
    }
    
    if (source === 'tmdb') {
      // For TMDB, filter the popular lists by query
      const tmdbLists = await tmdbListService.getPopularLists();
      const searchTerm = query.toLowerCase();
      
      const filtered = tmdbLists.filter(list => 
        list.name.toLowerCase().includes(searchTerm) ||
        list.description.toLowerCase().includes(searchTerm) ||
        list.created_by.toLowerCase().includes(searchTerm)
      );
      
      const suggestions = filtered.map((list) => ({
        name: list.name,
        description: list.description,
        tmdb_list_id: list.id,
        source_type: 'tmdb',
        item_count: list.item_count,
        created_by: list.created_by
      }));
      
      return res.json(suggestions);
    } else {
      // Search Trakt lists
      const searchResults = await traktService.searchLists(query, type);
      
      // Transform the data similar to popular lists
       
      const suggestions = searchResults.map((item: any) => {
         
        const list = (item as any).list || item;
        return {
          name: list.name || 'Untitled List',
          description: list.description || '',
          slug: list.ids?.slug || '',
          username: list.user?.username || list.user?.ids?.slug || 'unknown',
          source_type: 'trakt',
          item_count: list.item_count || 0,
          comment_count: list.comment_count || 0,
          like_count: list.likes || 0,
          privacy: list.privacy || 'public',
          updated_at: list.updated_at
        };
      });

      return res.json(suggestions);
    }
  } catch (error) {
    logger.error('Error searching lists:', error);
    res.status(500).json({ error: 'Failed to search lists' });
  }
});

// Get all pinned lists (for discover page sections)
router.get('/pinned', async (_req, res) => {
  try {
    const pinnedLists = await traktService.getPinnedLists();
    return res.json(pinnedLists);
  } catch (error) {
    logger.error('Error getting pinned lists:', error);
    res.status(500).json({ error: 'Failed to get pinned lists' });
  }
});

// Get specific list details
router.get('/:id', async (req, res) => {
  try {
    // Check if curated lists are enabled
    const enabledSetting = await settingsService.getSetting('curated_lists_enabled');
    if (enabledSetting?.value !== 'true') {
      return res.status(404).json({ error: 'Curated lists feature is disabled' });
    }

    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    const list = await traktService.getListById(listId);
    if (!list) {
      return res.status(404).json({ error: 'List not found' });
    }

    // Log list browsing event if user is authenticated
    const authHeader = req.headers.authorization;
    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; username: string };
        const requestContext = auditLogService.extractRequestContext(req);
        
        await auditLogService.logEventDirect({
          user_id: decoded.userId,
          username: decoded.username,
          event_type: 'list_browse',
          event_category: 'content',
          event_data: {
            list_id: listId,
            list_name: list.name,
            list_type: list.tmdb_list_id ? 'tmdb' : 'trakt'
          },
          ...requestContext
        });
      } catch {
        // JWT verification failed, skip audit logging
      }
    }

    res.json(list);
  } catch (error) {
    logger.error('Error getting list details:', error);
    res.status(500).json({ error: 'Failed to get list details' });
  }
});

// Legacy route for backward compatibility - redirects to items endpoint
router.get('/:id/movies', async (req, _res, next) => {
  req.url = req.url.replace('/movies', '/items');
  next();
});

// Get items (movies or TV shows) in a specific list
router.get('/:id/items', async (req, res) => {
  try {
    // Check if curated lists are enabled
    const enabledSetting = await settingsService.getSetting('curated_lists_enabled');
    if (enabledSetting?.value !== 'true') {
      return res.status(404).json({ error: 'Curated lists feature is disabled' });
    }

    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    // Parse pagination parameters. Per-page can be overridden by ?per_page=
    // (callers like the Discover batch endpoint pick a larger first page to
    // amortize), otherwise falls back to the admin-configured setting.
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const perPageQuery = parseInt(req.query.per_page as string);
    const perPageSetting = await settingsService.getSetting('curated_lists_per_page');
    const perPageRaw = Number.isFinite(perPageQuery) && perPageQuery > 0
      ? perPageQuery
      : parseInt(perPageSetting?.value || '20');
    const perPage = Math.min(100, Math.max(1, perPageRaw));

    // Prefer an explicit ?offset= cursor (returned as next_offset on the
    // previous response) over the page-derived offset. This lets clients
    // resume exactly where the resolver left off after refill-on-shortage,
    // avoiding both duplicates and silently-stranded items when TMDB is
    // degraded. Page-only clients still work — they just may see a small
    // duplicate window between adjacent pages during a TMDB outage.
    const offsetQuery = parseInt(req.query.offset as string);
    const startOffset = Number.isFinite(offsetQuery) && offsetQuery >= 0
      ? offsetQuery
      : (page - 1) * perPage;

    // Check if refresh is requested (bypasses TMDB cache)
    const forceRefresh = req.query.refresh === 'true';

    const resolved = await resolveListItemsPage(listId, startOffset, perPage, {
      forceRefresh,
      blockedBySource: 'api-serving',
    });

    const itemsWithDetails: Array<Record<string, unknown> & {
      id: number;
      title: string;
      media_type: 'movie' | 'tv';
      list_position: number;
      request_status: string | undefined;
      request_id: number | undefined;
    }> = resolved.items.map(({ listItem, cached }) => {
      const tmdbData = cached.tmdb_response as Record<string, unknown> & { id: number; title: string };
      return {
        ...tmdbData,
        media_type: listItem.media_type,
        list_position: listItem.position,
        request_status: listItem.request_status,
        request_id: listItem.request_id,
      };
    });

    const itemsToBlock = resolved.itemsToBlock;
    for (const blocked of itemsToBlock) {
      logger.info(
        `🚫 Blocking invalid TMDB ID ${blocked.tmdb_id} (${blocked.media_type}) — confirmed 404 during API serving`
      );
    }

    // Batch insert blocked items (async, don't wait)
    if (itemsToBlock.length > 0) {
      pool
        .query(
          `
        INSERT INTO blocked_media (tmdb_id, media_type, title, reason, blocked_by)
        VALUES ${itemsToBlock.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`).join(', ')}
        ON CONFLICT (tmdb_id, media_type) DO NOTHING
      `,
          itemsToBlock.flatMap((item) => [
            item.tmdb_id,
            item.media_type,
            'Unknown Title',
            item.reason,
            item.blocked_by,
          ])
        )
        .catch((err) => logger.error('Failed to batch insert blocked items:', err));
    }

    // Enrich items with Plex availability
    const movieItems = itemsWithDetails.filter(item => item.media_type === 'movie');
    const tvItems = itemsWithDetails.filter(item => item.media_type === 'tv');

    // Movies: DB check + Plex API fallback for availability
    const enrichedMovies = movieItems.length > 0
      ? await refreshPlexAvailabilityWithFallback(movieItems)
      : [];

    // TV shows: check Plex availability in parallel
    const tvPlexResults = await Promise.all(
      tvItems.map(async (item) => {
        try {
          const showName = (item.name as string) || item.title;
          const firstAirDate = (item.first_air_date as string | undefined);
          const year = firstAirDate ? new Date(firstAirDate).getFullYear() : undefined;
          const isAvailable = await plexSearchService.isTVShowAvailable(showName, year);
          return { ...item, isAvailableOnPlex: isAvailable, isManualOverride: false };
        } catch {
          return item;
        }
      })
    );

    // Merge back in original order using list_position
    const enrichedItems = [...enrichedMovies, ...tvPlexResults]
      .sort((a, b) => (a.list_position ?? 0) - (b.list_position ?? 0));

    // Override poster_path with the Plex thumb URL for items the admin has
    // selected via the artwork picker. Without this, list shelves keep
    // serving the static TMDB poster even after the admin changes the Plex
    // coverPoster. Mirrors the same fix in /movies/plex/recently-added.
    //
    // Gate on `ratingKey` rather than `isAvailableOnPlex` — the two flags are
    // populated independently by refreshPlexAvailabilityWithFallback (one
    // checks an overrides table, the other a ratingKey map). An item can
    // have ratingKey set while isAvailableOnPlex is still false, and we
    // want the override to fire whenever Plex has a synced thumb.
    const onPlexTmdbIds = enrichedItems
      .filter((it): it is typeof it & { ratingKey: string; id: number } =>
        typeof (it as { ratingKey?: unknown }).ratingKey === 'string' && typeof it.id === 'number')
      .map(it => it.id);
    if (onPlexTmdbIds.length > 0) {
      try {
        const requestHost = req.get('host');
        const movieThumbs = await pool.query(
          'SELECT tmdb_id, thumb_url FROM plex_movies WHERE tmdb_id = ANY($1::int[]) AND is_active = true',
          [onPlexTmdbIds]
        );
        const tvThumbs = await pool.query(
          'SELECT tmdb_id, thumb_url FROM plex_tv_shows WHERE tmdb_id = ANY($1::int[]) AND is_active = true',
          [onPlexTmdbIds]
        );
        const thumbsByTmdb = new Map<number, string>();
        for (const row of [...movieThumbs.rows, ...tvThumbs.rows]) {
          const proxied = convertHttpToHttps(row.thumb_url ?? null, requestHost);
          if (proxied) thumbsByTmdb.set(row.tmdb_id, proxied);
        }
        for (const item of enrichedItems) {
          const t = thumbsByTmdb.get(item.id as number);
          if (t) (item as Record<string, unknown>).poster_path = t;
        }
      } catch (error) {
        logger.warn('Failed to override list poster_path with Plex thumb:', error);
      }
    }

    // Get total count for pagination, excluding blocked items
    const countResult = await pool.query(`
      SELECT COUNT(*) FROM list_items li
      LEFT JOIN blocked_media bm ON li.tmdb_id = bm.tmdb_id AND li.media_type = bm.media_type
      WHERE li.list_id = $1 AND bm.tmdb_id IS NULL
    `, [listId]);
    const totalCount = parseInt(countResult.rows[0].count);
    const totalPages = Math.ceil(totalCount / perPage);

    res.json({
      items: enrichedItems,
      pagination: {
        page,
        per_page: perPage,
        total_count: totalCount,
        total_pages: totalPages,
        // has_next combines two checks:
        //   - resolver didn't exhaust the source (or is mid-retry on a transient)
        //   - we haven't already delivered every row past the current cursor
        // The second bound keeps page-only clients that iterate `?page=N` and
        // ignore `next_offset` from walking past total_pages forever during a
        // sustained TMDB outage — they terminate when their derived offset
        // exceeds the unblocked rowcount.
        has_next: !resolved.exhausted && (resolved.nextOffset < totalCount),
        has_prev: startOffset > 0,
        // Cursor for the next request. Page-based clients can keep ignoring
        // this; cursor-aware clients pass it back as ?offset=… to resume
        // exactly where we left off.
        next_offset: resolved.nextOffset,
      }
    });
  } catch (error) {
    logger.error('Error getting list movies:', error);
    if (error && typeof error === 'object' && 'response' in error) {
      return handleExternalAPIError(error, res, 'TMDB');
    }
    res.status(500).json({ error: 'Failed to get list movies' });
  }
});

// Toggle pin status for a list (admin only)
router.patch('/:id/pin', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    const { is_pinned } = req.body;
    if (typeof is_pinned !== 'boolean') {
      return res.status(400).json({ error: 'is_pinned must be a boolean' });
    }

    const result = await traktService.toggleListPin(listId, is_pinned);

    logger.info(`List ${listId} ${is_pinned ? 'pinned' : 'unpinned'} by admin ${req.user?.username}`);

    return res.json({
      success: true,
      is_pinned: result.is_pinned,
      pinned_at: result.pinned_at
    });
  } catch (error) {
    logger.error('Error toggling list pin status:', error);
    if (error instanceof Error && error.message.includes('not found')) {
      return res.status(404).json({ error: 'List not found' });
    }
    res.status(500).json({ error: 'Failed to toggle pin status' });
  }
});

// Sync a specific list (admin only)
router.post('/:id/sync', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    // Get list details to determine source type
    const listResult = await pool.query('SELECT source_type FROM curated_lists WHERE id = $1', [listId]);
    if (listResult.rows.length === 0) {
      return res.status(404).json({ error: 'List not found' });
    }
    
    const sourceType = listResult.rows[0].source_type;
    
    // Check if the appropriate service is configured
    if (sourceType === 'tmdb') {
      if (!await tmdbListService.isConfigured()) {
        return res.status(503).json({ error: 'TMDB API not configured' });
      }
    } else {
      if (!await traktService.isConfigured()) {
        return res.status(503).json({ error: 'Trakt.tv integration not configured' });
      }
    }

    // A sync refuses to materially shrink a list (see assertNoMaterialShrink).
    // force=true is the escape hatch for a list that genuinely got smaller upstream.
    const force = req.query.force === 'true' || req.body?.force === true;

    await traktService.syncCuratedList(listId, { allowShrink: force });
    res.json({ message: 'List synced successfully' });
  } catch (error) {
    logger.error('Error syncing list:', error);
    if (error && typeof error === 'object' && 'response' in error) {
      return handleExternalAPIError(error, res, 'Trakt.tv');
    }
    res.status(500).json({ error: 'Failed to sync list' });
  }
});

// Sync all lists (admin only)
router.post('/sync', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    // Check if Trakt is configured
    if (!await traktService.isConfigured()) {
      return res.status(503).json({ error: 'Trakt.tv integration not configured' });
    }

    await traktService.syncAllActiveLists();
    res.json({ message: 'All lists synced successfully' });
  } catch (error) {
    logger.error('Error syncing all lists:', error);
    if (error && typeof error === 'object' && 'response' in error) {
      return handleExternalAPIError(error, res, 'Trakt.tv');
    }
    res.status(500).json({ error: 'Failed to sync lists' });
  }
});

// Parse and validate Trakt URL/input (admin only)
router.post('/parse-trakt', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { input } = req.body;
    
    if (!input || typeof input !== 'string') {
      return res.status(400).json({ error: 'Input is required' });
    }

    const parsed = TraktService.parseTraktInput(input);
    
    if (!parsed) {
      return res.status(400).json({ 
        error: 'Invalid Trakt URL or format. Expected formats:\n' +
               '• https://trakt.tv/users/username/lists/list-name\n' +
               '• username/list-name\n' +
               '• list-name (for official lists)'
      });
    }

    // Validate the list exists. This reads the total from Trakt's pagination header
    // in a single request rather than walking every page - the count is all this
    // route needs, and a full walk of a large list can outlive nginx's API timeout.
    try {
      const meta = await traktService.getTraktListMeta(parsed.slug, parsed.username);

      if (!meta.exists) {
        return res.json({
          username: parsed.username,
          slug: parsed.slug,
          trakt_slug: parsed.traktSlug,
          valid: false,
          warning: 'Could not verify list exists or may be private'
        });
      }

      res.json({
        username: parsed.username,
        slug: parsed.slug,
        trakt_slug: parsed.traktSlug,
        // null means Trakt didn't report a total; 0 keeps the field a number for
        // existing clients, and the warning says why it can't be trusted.
        item_count: meta.itemCount ?? 0,
        valid: true,
        ...(meta.itemCount === null
          ? { warning: 'List is valid, but Trakt did not report an item count' }
          : {})
      });
    } catch (error) {
      // List might not exist or be private
      logger.warn(`List ${parsed.traktSlug} could not be accessed:`, error);
      res.json({
        username: parsed.username,
        slug: parsed.slug,
        trakt_slug: parsed.traktSlug,
        valid: false,
        warning: 'Could not verify list exists or may be private'
      });
    }
  } catch (error) {
    logger.error('Error parsing Trakt input:', error);
    res.status(500).json({ error: 'Failed to parse Trakt input' });
  }
});

// Create new list (admin only)
router.post('/', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { name, description, category, media_type, source_type, trakt_slug, tmdb_list_id, is_active } = req.body;

    if (!name || !category) {
      return res.status(400).json({ error: 'Name and category are required' });
    }
    
    // Validate source type
    const sourceType = source_type || 'trakt';
    if (!['trakt', 'tmdb'].includes(sourceType)) {
      return res.status(400).json({ error: 'Source type must be either "trakt" or "tmdb"' });
    }
    
    // Validate that the appropriate identifier is provided
    if (sourceType === 'trakt' && !trakt_slug) {
      return res.status(400).json({ error: 'Trakt slug is required for Trakt lists' });
    }
    if (sourceType === 'tmdb' && !tmdb_list_id) {
      return res.status(400).json({ error: 'TMDB list ID is required for TMDB lists' });
    }

    // Check for existing list with same identifier
    let existingCheck;
    if (sourceType === 'trakt') {
      existingCheck = await pool.query(
        'SELECT id, name FROM curated_lists WHERE trakt_slug = $1',
        [trakt_slug]
      );
      if (existingCheck.rows.length > 0) {
        return res.status(409).json({ 
          error: `A list with Trakt slug "${trakt_slug}" already exists: "${existingCheck.rows[0].name}"` 
        });
      }
    } else if (sourceType === 'tmdb') {
      existingCheck = await pool.query(
        'SELECT id, name FROM curated_lists WHERE tmdb_list_id = $1',
        [tmdb_list_id]
      );
      if (existingCheck.rows.length > 0) {
        return res.status(409).json({ 
          error: `A list with TMDB ID ${tmdb_list_id} already exists: "${existingCheck.rows[0].name}"` 
        });
      }
    }
    
    // Validate media_type
    const validMediaTypes = ['movie', 'tv', 'mixed'];
    const mediaTypeValue = media_type || 'movie'; // Default to movie for backward compatibility
    if (!validMediaTypes.includes(mediaTypeValue)) {
      return res.status(400).json({ error: 'Media type must be one of: movie, tv, mixed' });
    }

    const result = await pool.query(`
      INSERT INTO curated_lists (name, description, category, media_type, source_type, trakt_slug, tmdb_list_id, is_active, sort_order, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE((SELECT MAX(sort_order) + 1 FROM curated_lists), 1), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING *
    `, [name, description, category, mediaTypeValue, sourceType, trakt_slug || null, tmdb_list_id || null, is_active || false]);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    logger.error('Error creating list:', error);
    
    // Handle specific database errors
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === '23505') { // Unique constraint violation
        if ('detail' in error && typeof error.detail === 'string') {
          if (error.detail.includes('trakt_slug')) {
            return res.status(400).json({ 
              error: 'A list with this Trakt.tv slug already exists',
              details: 'Please use a different Trakt.tv slug or leave it empty'
            });
          }
          if (error.detail.includes('tmdb_list_id')) {
            return res.status(400).json({ 
              error: 'A list with this TMDB list ID already exists',
              details: 'Please use a different TMDB list ID'
            });
          }
        }
        return res.status(400).json({ 
          error: 'A list with these details already exists',
          details: 'Please check that the name or Trakt.tv slug is unique'
        });
      }
    }
    
    res.status(500).json({ error: 'Failed to create list' });
  }
});

// Update existing list (admin only)
router.patch('/:id', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    const { name, description, category, media_type, source_type, trakt_slug, tmdb_list_id, is_active, sync_interval_hours } = req.body;
    const updates = [];
    const values = [];
    let valueIndex = 1;

    if (name !== undefined) {
      updates.push(`name = $${valueIndex++}`);
      values.push(name);
    }
    if (description !== undefined) {
      updates.push(`description = $${valueIndex++}`);
      values.push(description);
    }
    if (category !== undefined) {
      updates.push(`category = $${valueIndex++}`);
      values.push(category);
    }
    if (media_type !== undefined) {
      // Validate media_type
      const validMediaTypes = ['movie', 'tv', 'mixed'];
      if (!validMediaTypes.includes(media_type)) {
        return res.status(400).json({ error: 'Media type must be one of: movie, tv, mixed' });
      }
      updates.push(`media_type = $${valueIndex++}`);
      values.push(media_type);
    }
    if (source_type !== undefined) {
      updates.push(`source_type = $${valueIndex++}`);
      values.push(source_type);
    }
    if (trakt_slug !== undefined) {
      updates.push(`trakt_slug = $${valueIndex++}`);
      values.push(trakt_slug || null);
    }
    if (tmdb_list_id !== undefined) {
      updates.push(`tmdb_list_id = $${valueIndex++}`);
      values.push(tmdb_list_id || null);
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${valueIndex++}`);
      values.push(is_active);
    }
    // Handle sync interval updates for automatic list syncing
    if (sync_interval_hours !== undefined) {
      // Validate sync_interval_hours if provided
      if (sync_interval_hours !== null) {
        const validIntervals = [24, 168, 720]; // Daily, Weekly, Monthly
        if (!validIntervals.includes(sync_interval_hours)) {
          return res.status(400).json({
            error: 'Sync interval must be one of: 24 (daily), 168 (weekly), 720 (monthly), or null (never)'
          });
        }
      }
      updates.push(`sync_interval_hours = $${valueIndex++}`);
      values.push(sync_interval_hours);

      // Calculate next_sync_at based on the interval
      if (sync_interval_hours !== null) {
        // Schedule next sync from now + interval
        updates.push(`next_sync_at = NOW() + make_interval(hours => $${valueIndex++})`);
        values.push(sync_interval_hours);
      } else {
        // Disable auto-sync by setting next_sync_at to null
        updates.push(`next_sync_at = NULL`);
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No fields to update' });
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(listId);

    const result = await pool.query(`
      UPDATE curated_lists 
      SET ${updates.join(', ')}
      WHERE id = $${valueIndex}
      RETURNING *
    `, values);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'List not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    logger.error('Error updating list:', error);
    res.status(500).json({ error: 'Failed to update list' });
  }
});

// Delete list (admin only)
router.delete('/:id', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const listId = parseInt(req.params.id);
    if (isNaN(listId)) {
      return res.status(400).json({ error: 'Invalid list ID' });
    }

    // Start transaction to delete list and associated movies
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Delete associated items first
      await client.query('DELETE FROM list_items WHERE list_id = $1', [listId]);
      
      // Delete the list
      const result = await client.query('DELETE FROM curated_lists WHERE id = $1 RETURNING *', [listId]);
      
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'List not found' });
      }
      
      await client.query('COMMIT');
      res.json({ message: 'List deleted successfully', list: result.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    logger.error('Error deleting list:', error);
    res.status(500).json({ error: 'Failed to delete list' });
  }
});


// Test Trakt connection (admin only)
router.get('/test/connection', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const isConnected = await traktService.testConnection();
    res.json({ 
      connected: isConnected,
      message: isConnected ? 'Trakt.tv connection successful' : 'Trakt.tv connection failed'
    });
  } catch (error) {
    logger.error('Error testing Trakt connection:', error);
    res.status(500).json({ error: 'Failed to test Trakt connection' });
  }
});

export default router;
