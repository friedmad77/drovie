import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import settingsService from '../../admin/services/settingsService';
import tmdbListService from './tmdbListService';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { assertNoMaterialShrink } from './curatedListShrinkGuard';
import {
  traktGet,
  isTraktBlockedError,
  isTraktRateLimitError,
  describeTraktError,
} from '../../../shared/trakt/traktClient';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('Trakt');

/**
 * Exponential retry spacing, in hours, for a list whose sync keeps failing.
 *
 * 1h, 2h, 4h, 8h, 16h, then capped at 24h. The cap keeps a list recovering
 * automatically (roughly daily) once the upstream cause clears, without the
 * hourly retry storm that a persistent failure used to produce.
 *
 * Exported for direct testing: the schedule is the whole point of the change,
 * and asserting it through the DB layer only would leave it implicit.
 */
export function syncRetryBackoffHours(consecutiveFailures: number): number {
  // A zero/negative count would otherwise compute a 0-hour delay, rescheduling
  // into the past and reproducing the every-tick retry this exists to stop.
  const failures = Math.max(1, Math.trunc(consecutiveFailures));
  return Math.min(2 ** (failures - 1), MAX_SYNC_BACKOFF_HOURS);
}

/** Ceiling on retry spacing, so a failing list still retries about once a day. */
const MAX_SYNC_BACKOFF_HOURS = 24;

/**
 * Operational bookkeeping that must not ride along on public list responses.
 *
 * `GET /api/lists` and `GET /api/lists/:id` are open to every signed-in user (PLX-398)
 * and their queries project `SELECT cl.*`, so any column added to
 * `curated_lists` is published to every user by default. These three
 * describe which upstream is failing and why — useful to an operator, nobody
 * else's business. Strip them at the service boundary rather than enumerating
 * every other column, so the default for a *future* column stays "hidden".
 */
const SYNC_DIAGNOSTIC_COLUMNS = ['sync_failure_count', 'last_sync_error', 'last_sync_error_at'] as const;

function stripSyncDiagnostics<T extends object>(row: T): T {
  const copy = { ...row } as Record<string, unknown>;
  for (const column of SYNC_DIAGNOSTIC_COLUMNS) {
    delete copy[column];
  }
  return copy as T;
}

interface TraktMovie {
  title: string;
  year: number;
  ids: {
    trakt: number;
    slug: string;
    tmdb?: number;
    imdb?: string;
  };
}

interface TraktShow {
  title: string;
  year: number;
  ids: {
    trakt: number;
    slug: string;
    tmdb?: number;
    imdb?: string;
    tvdb?: number;
  };
}

interface TraktListItem {
  movie?: TraktMovie;
  show?: TraktShow;
  rank?: number;
}

interface CuratedList {
  id: number;
  name: string;
  description: string;
  category: string;
  media_type: 'movie' | 'tv' | 'mixed';
  source_type: 'trakt' | 'tmdb';
  trakt_list_id?: string;
  trakt_slug?: string;
  tmdb_list_id?: number;
  last_synced: Date | null;
  is_active: boolean;
  sort_order: number;
  is_pinned: boolean;
  pinned_at: Date | null;
  sync_interval_hours: number | null;
  next_sync_at: Date | null;
}

interface TMDBListItem {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  overview: string;
  poster_path: string;
  backdrop_path: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
}

interface ListMovie {
  id: number;
  list_id: number;
  tmdb_id: number;
  trakt_id?: number;
  media_type: 'movie' | 'tv';
  title?: string;
  position: number;
  added_at: string;
  request_status?: string;
  request_id?: number;
}

interface TMDBList {
  id: number;
  name: string;
  description: string;
  item_count: number;
  items: TMDBListItem[];
}


class TraktService {
  private baseUrl = 'https://api.trakt.tv';
  private clientId: string | null = null;

  /** Trakt's own default page size for list items. */
  private static readonly LIST_ITEMS_PAGE_SIZE = 100;
  /** Hard stop so a bad/absurd page-count header can't loop forever (50 × 100 = 5,000 items). */
  private static readonly LIST_ITEMS_MAX_PAGES = 50;
  /**
   * Pacing between page requests. Trakt allows ~1,000 GETs per 5 minutes; 400ms is
   * ~2.5/s, well inside that, while keeping a full 50-page walk short enough to
   * finish inside nginx's 30s API read timeout.
   */
  private static readonly LIST_ITEMS_PAGE_DELAY_MS = 400;
  /**
   * Wall-clock ceiling for one full pagination walk. nginx cuts /api/ requests at
   * 30s and the admin sync routes await this inline, so a walk that would outlive
   * the response has to fail loudly rather than leave the client with a 504 while
   * the backend keeps working on an abandoned request.
   */
  private static readonly LIST_ITEMS_TOTAL_BUDGET_MS = 25000;
  /** Per-response ceiling. The page bound caps request count, not bytes. */
  private static readonly LIST_ITEMS_MAX_RESPONSE_BYTES = 20 * 1024 * 1024;

  private async delay(ms: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, ms));
  }

  /** Case-insensitive numeric header read; null when absent or unparseable. */
  private static readNumericHeader(headers: unknown, name: string): number | null {
    if (!headers || typeof headers !== 'object') {
      return null;
    }

    const entry = Object.entries(headers as Record<string, unknown>)
      .find(([key]) => key.toLowerCase() === name);
    if (!entry) {
      return null;
    }

    const raw = Array.isArray(entry[1]) ? entry[1][0] : entry[1];
    // Number('') is 0, which would read as a real value - an empty Retry-After
    // would then mean "retry immediately", removing all pacing during a throttle.
    if (raw === '' || raw === null || raw === undefined) {
      return null;
    }

    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  /**
   * Read Trakt's X-Pagination-Page-Count header. Returns null when the header is
   * absent or unparseable so the caller can fall back to full-page detection.
   */
  private static parsePageCount(headers: unknown): number | null {
    const value = TraktService.readNumericHeader(headers, 'x-pagination-page-count');
    return value !== null && Number.isInteger(value) && value > 0 ? value : null;
  }

  /**
   * Build a list-items URL with every path segment percent-encoded.
   *
   * `username`/`slug` arrive from admin input (POST /api/lists/parse-trakt) and from
   * curated_lists rows. Raw interpolation let a `..` segment retarget the request at
   * another api.trakt.tv path, and a `?` or `#` mangle the pagination params. Slugs
   * may legitimately contain `/` (parseTraktInput preserves it), so encode per
   * segment rather than whole-string, and reject relative segments outright.
   */
  private buildListItemsUrl(username: string, slug: string, mediaType: 'movies' | 'shows' | 'all'): string {
    const encodePath = (value: string): string =>
      value
        .split('/')
        .filter(segment => segment.length > 0)
        .map(segment => {
          if (segment === '.' || segment === '..') {
            throw new Error(`Invalid Trakt list reference "${username}/${slug}": relative path segment`);
          }
          return encodeURIComponent(segment);
        })
        .join('/');

    const encodedUser = encodePath(username);
    const encodedSlug = encodePath(slug);

    if (!encodedUser || !encodedSlug) {
      throw new Error(`Invalid Trakt list reference "${username}/${slug}": empty username or slug`);
    }

    const url = `${this.baseUrl}/users/${encodedUser}/lists/${encodedSlug}/items`;
    return mediaType === 'all' ? url : `${url}/${mediaType}`;
  }

  /**
   * GET a Trakt list-items URL through the shared client.
   *
   * 429 retry (and the identifying headers, including the User-Agent that
   * Trakt's Cloudflare rules require) live in `shared/trakt/traktClient` — that
   * is the only retry layer for Trakt. Do not add a second one here: it would
   * multiply attempts during exactly the throttle it exists to survive, the
   * same rule the TMDB client documents.
   */
  private async getListItemsPage(url: string, params: Record<string, unknown>) {
    return traktGet(url, {
      clientId: this.clientId,
      params,
      maxContentLength: TraktService.LIST_ITEMS_MAX_RESPONSE_BYTES,
      maxBodyLength: TraktService.LIST_ITEMS_MAX_RESPONSE_BYTES,
    });
  }

  async initialize(): Promise<boolean> {
    try {
      const traktClientId = await settingsService.getSetting('trakt_client_id');
      this.clientId = traktClientId?.value || null;
      return !!this.clientId;
    } catch (error) {
      logger.error('Failed to initialize Trakt service:', error);
      return false;
    }
  }

  async testConnection(): Promise<boolean> {
    if (!await this.initialize()) {
      return false;
    }

    try {
      const response = await traktGet(`${this.baseUrl}/movies/trending`, {
        clientId: this.clientId,
        timeout: 10000,
        // Awaited inline by an admin route; nginx cuts /api/ at 30s.
        retries: 0,
        params: { limit: 1 }
      });
      return response.status === 200;
    } catch (error) {
      logger.error('Trakt connection test failed:', error);
      return false;
    }
  }

  async getPopularLists(type: string = 'movies', limit: number = 50): Promise<unknown[]> {
    if (!await this.initialize()) {
      throw new Error('Trakt service not configured');
    }

    try {
      const response = await traktGet(`${this.baseUrl}/lists/popular/${type}`, {
        clientId: this.clientId,
        timeout: 15000,
        retries: 0,
        params: { limit }
      });

      return response.data || [];
    } catch (error) {
      logger.error('Failed to get popular lists from Trakt:', error);
      throw error;
    }
  }

  async searchLists(query: string, type: string = 'movies'): Promise<unknown[]> {
    if (!await this.initialize()) {
      throw new Error('Trakt service not configured');
    }

    try {
      // Trakt doesn't have a direct list search endpoint, so we'll:
      // 1. Get more popular lists (up to 200) to have a larger pool
      // 2. Filter them by the search query on name/description
      const response = await traktGet(`${this.baseUrl}/lists/popular/${type}`, {
        clientId: this.clientId,
        timeout: 20000,
        retries: 0,
        params: { limit: 500 } // Get more lists for better search results
      });

      const allLists = response.data || [];
      
      // Filter lists based on search query
      const searchTerm = query.toLowerCase();
       
      const filteredLists = allLists.filter((item: any) => {
         
        const list = (item as any).list || item;
        const name = (list.name || '').toLowerCase();
        const description = (list.description || '').toLowerCase();
        const username = (list.user?.username || list.user?.ids?.slug || '').toLowerCase();
        
        return name.includes(searchTerm) || 
               description.includes(searchTerm) || 
               username.includes(searchTerm);
      });

      return filteredLists;
    } catch (error) {
      logger.error('Failed to search lists from Trakt:', error);
      throw error;
    }
  }

  async getTraktListItems(slug: string, username: string = 'official', mediaType: 'movies' | 'shows' | 'all' = 'all'): Promise<TraktListItem[]> {
    if (!await this.initialize()) {
      throw new Error('Trakt service not configured');
    }

    try {
      const endpoint = this.buildListItemsUrl(username, slug, mediaType);

      // Trakt paginates this endpoint with a default page size of 100 and only
      // reports the total in headers, so an unpaginated request silently returns
      // the first 100 items. Walk every page or long lists get tail-truncated.
      const pageSize = TraktService.LIST_ITEMS_PAGE_SIZE;
      const startedAt = Date.now();
      const collected: TraktListItem[] = [];
      let pageCount: number | null = null;
      let page = 1;

      while (page <= TraktService.LIST_ITEMS_MAX_PAGES) {
        // Pace requests to stay friendly to Trakt's rate limits.
        if (page > 1) {
          await this.delay(TraktService.LIST_ITEMS_PAGE_DELAY_MS);
        }

        const response = await this.getListItemsPage(endpoint, {
          extended: 'full',
          limit: pageSize,
          page
        });

        const pageItems: TraktListItem[] = Array.isArray(response.data) ? response.data : [];
        // Pushed one by one rather than spread: a degraded upstream ignoring `limit`
        // could return an array large enough to blow the call stack via `push(...)`.
        for (const item of pageItems) {
          collected.push(item);
        }

        if (page === 1) {
          pageCount = TraktService.parsePageCount(response.headers);
        }

        // On the type-filtered endpoints (/items/movies, /items/shows) the
        // pagination headers describe the *unfiltered* list, so page-count can
        // overshoot the filtered result set - an empty page means we're done.
        if (pageItems.length === 0) {
          break;
        }

        const hasMorePages = pageCount !== null
          ? page < pageCount
          : pageItems.length === pageSize; // No usable header: a short page is the end.

        if (!hasMorePages) {
          break;
        }

        // A truncated walk must never look like a complete one: syncCuratedList
        // deletes every row before reinserting, so returning a partial list here
        // would commit the truncation. Fail instead and let the caller retry.
        const elapsed = Date.now() - startedAt;
        if (elapsed >= TraktService.LIST_ITEMS_TOTAL_BUDGET_MS) {
          throw new Error(
            `Timed out paginating ${username}/${slug} after ${elapsed}ms and ${page} pages ` +
            `(${collected.length} items so far, header page count: ${pageCount ?? 'missing'})`
          );
        }

        page++;
      }

      if (page > TraktService.LIST_ITEMS_MAX_PAGES) {
        throw new Error(
          `Hit the ${TraktService.LIST_ITEMS_MAX_PAGES}-page safety bound paginating ${username}/${slug} ` +
          `(${collected.length} items, header page count: ${pageCount ?? 'missing'}) - refusing to return a partial list`
        );
      }

      return collected;
    } catch (error) {
      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { status?: number } };
        if (axiosError.response?.status === 404) {
          logger.warn(`List not found: ${username}/${slug} (404) - skipping`);
          return [];
        }
      }
      // A blocked/throttled Trakt is self-describing and repeats every tick.
      // syncDueLists logs the actionable summary; a stack dump here (and in
      // syncCuratedList) tripled the noise without adding information.
      if (isTraktBlockedError(error) || isTraktRateLimitError(error)) {
        logger.debug(`Failed to get list items for ${slug}: ${describeTraktError(error)}`);
      } else {
        logger.error(`Failed to get list items for ${slug}:`, error);
      }
      throw error;
    }
  }

  /**
   * Cheap existence + size check for a list: one request, no walk.
   *
   * Trakt reports the total in X-Pagination-Item-Count, so `limit=1` answers "does
   * this list exist and how big is it" without paginating. Used by the interactive
   * admin validate route, which only ever needed the count - walking a large list
   * there could outlive nginx's 30s API timeout.
   *
   * Note the count is exact only for mediaType 'all'; on the type-filtered
   * endpoints Trakt reports the *unfiltered* total.
   */
  async getTraktListMeta(
    slug: string,
    username: string = 'official',
    mediaType: 'movies' | 'shows' | 'all' = 'all'
  ): Promise<{ exists: boolean; itemCount: number | null }> {
    if (!await this.initialize()) {
      throw new Error('Trakt service not configured');
    }

    try {
      // One full page rather than limit=1: if the header is ever missing, the page
      // length is the only fallback available, and a limit=1 request would cap that
      // fallback at 1 - reporting "1 item" for a list of any size.
      const pageSize = TraktService.LIST_ITEMS_PAGE_SIZE;
      const endpoint = this.buildListItemsUrl(username, slug, mediaType);
      const response = await this.getListItemsPage(endpoint, { limit: pageSize, page: 1 });

      const itemCount = TraktService.readNumericHeader(response.headers, 'x-pagination-item-count');
      if (itemCount !== null) {
        return { exists: true, itemCount: Math.trunc(itemCount) };
      }

      // No usable header. A short page is the whole list; a full one means there are
      // more pages and no way to know how many, so report unknown rather than a
      // number the caller would take at face value.
      const returned = Array.isArray(response.data) ? response.data.length : 0;
      return { exists: true, itemCount: returned < pageSize ? returned : null };
    } catch (error) {
      if (error && typeof error === 'object' && 'response' in error) {
        const axiosError = error as { response?: { status?: number } };
        if (axiosError.response?.status === 404) {
          logger.warn(`List not found: ${username}/${slug} (404)`);
          return { exists: false, itemCount: null };
        }
      }
      logger.error(`Failed to get list metadata for ${slug}:`, error);
      throw error;
    }
  }

  async getTMDBList(listId: number): Promise<TMDBList> {
    const tmdbApiKey = await settingsService.getSetting('tmdb_api_key');
    if (!tmdbApiKey?.value) {
      throw new Error('TMDB API key not configured');
    }

    try {
      const response = await tmdbGet(`/list/${listId}`, {
        params: {
          api_key: tmdbApiKey.value,
          language: 'en-US'
        },
        timeout: 15000
      });

      return response.data;
    } catch (error) {
      logger.error('Failed to get TMDB list:', error);
      throw error;
    }
  }

  /*
  private async _syncTMDBList(list: CuratedList): Promise<void> {
    if (!list.tmdb_list_id) {
      logger.debug(`List ${list.id} (${list.name}) has no TMDB list ID configured - skipping sync`);
      return;
    }

    logger.debug(`Syncing TMDB list: ${list.name} (ID: ${list.tmdb_list_id})`);

    try {
      // Get list data from TMDB
      const tmdbList = await this.getTMDBList(list.tmdb_list_id);
      
      if (!tmdbList.items || tmdbList.items.length === 0) {
        logger.debug(`No movies found in TMDB list ${list.name}`);
        return;
      }

      const candidateMovies = tmdbList.items.map((item, index) => ({
        tmdb_id: item.id,
        trakt_id: null, // TMDB lists don't have Trakt IDs
        position: index + 1,
        title: item.title || item.original_title,
        year: item.release_date ? new Date(item.release_date).getFullYear() : 0
      }));

      // Skip validation during sync - we'll validate lazily when serving API requests  
      // This prevents excessive TMDB API calls during sync operations
      const movies = candidateMovies.map(m => ({ 
        tmdb_id: m.tmdb_id, 
        trakt_id: m.trakt_id, 
        position: m.position 
      }));

      // Start transaction
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Clear existing movies for this list
        await client.query('DELETE FROM list_movies WHERE list_id = $1', [list.id]);

        // Insert new movies
        for (const movie of movies) {
          await client.query(
            'INSERT INTO list_movies (list_id, tmdb_id, trakt_id, position) VALUES ($1, $2, $3, $4)',
            [list.id, movie.tmdb_id, movie.trakt_id, movie.position]
          );
        }

        // Update last_synced timestamp
        await client.query(
          'UPDATE curated_lists SET last_synced = CURRENT_TIMESTAMP WHERE id = $1',
          [list.id]
        );

        await client.query('COMMIT');
        logger.debug(`✅ Synced ${movies.length} movies for TMDB list: ${list.name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      logger.error(`Failed to sync TMDB list ${list.id}:`, error);
      throw error;
    }
  }
  */

  /*
  private async _syncTraktList(list: CuratedList): Promise<void> {
    if (!list.trakt_slug) {
      logger.debug(`List ${list.id} (${list.name}) has no Trakt slug configured - skipping sync`);
      return;
    }
  }
  */

  async syncCuratedList(listId: number, options: { allowShrink?: boolean } = {}): Promise<void> {
    try {
      // Get list details from database
      const listResult = await pool.query(
        'SELECT * FROM curated_lists WHERE id = $1 AND is_active = true',
        [listId]
      );

      if (listResult.rows.length === 0) {
        throw new Error(`List ${listId} not found or inactive`);
      }

      const list: CuratedList = listResult.rows[0];
      
      // Route to appropriate sync method based on source type. `options` must be
      // forwarded: the TMDB path runs the same shrink guard, so dropping it here
      // would make ?force=true a silent no-op for TMDB-sourced lists.
      if (list.source_type === 'tmdb') {
        return await tmdbListService.syncTMDBList(list, options);
      }
      
      if (!list.trakt_slug) {
        logger.debug(`List ${listId} (${list.name}) has no Trakt slug configured - skipping sync`);
        return;
      }

      logger.debug(`Syncing Trakt list: ${list.name} (${list.trakt_slug})`);

      // Parse trakt_slug to extract username and slug
      // Format: "username/slug-name" or just "slug-name" for official lists
      let username = 'official';
      let slug = list.trakt_slug;
      
      if (list.trakt_slug.includes('/')) {
        const parts = list.trakt_slug.split('/');
        username = parts[0];
        slug = parts.slice(1).join('/'); // Handle cases with multiple slashes
      }

      // Get items from Trakt - use appropriate endpoint based on media_type
      const mediaTypeParam = list.media_type === 'mixed' ? 'all' :
                             list.media_type === 'tv' ? 'shows' : 'movies';
      const listItems = await this.getTraktListItems(slug, username, mediaTypeParam);

      // Process items based on media type
      const candidateItems = listItems
        .map((item, index) => {
          // Handle movies
          if (item.movie && item.movie.ids.tmdb) {
            return {
              tmdb_id: item.movie.ids.tmdb,
              trakt_id: item.movie.ids.trakt,
              media_type: 'movie' as const,
              position: item.rank || index + 1,
              title: item.movie.title,
              year: item.movie.year
            };
          }
          // Handle TV shows
          if (item.show && item.show.ids.tmdb) {
            return {
              tmdb_id: item.show.ids.tmdb,
              trakt_id: item.show.ids.trakt,
              media_type: 'tv' as const,
              position: item.rank || index + 1,
              title: item.show.title,
              year: item.show.year
            };
          }
          return null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      // Filter based on list media type
      const items = candidateItems.filter(item => {
        if (list.media_type === 'mixed') return true;
        return item.media_type === list.media_type;
      });

      // De-duplicate by (media_type, tmdb_id) while preserving list order.
      // Trakt lists (and some imported sources) can occasionally contain duplicates.
      const uniqueByKey = new Map<string, (typeof items)[number]>();
      for (const item of items) {
        const key = `${item.media_type}:${item.tmdb_id}`;
        const existing = uniqueByKey.get(key);
        // Keep the earliest occurrence (lowest position) for stable ordering
        if (!existing || item.position < existing.position) {
          uniqueByKey.set(key, item);
        }
      }

      const dedupedItems = Array.from(uniqueByKey.values()).sort((a, b) => {
        if (a.position !== b.position) return a.position - b.position;
        if (a.tmdb_id !== b.tmdb_id) return a.tmdb_id - b.tmdb_id;
        return a.media_type.localeCompare(b.media_type);
      });

      if (items.length === 0) {
        logger.debug(`No items with TMDB IDs found for list ${list.name}`);
        return;
      }

      // Skip validation during sync - we'll validate lazily when serving API requests
      // This prevents excessive TMDB API calls during sync operations
      const processedItems = dedupedItems.map((item, index) => ({
        tmdb_id: item.tmdb_id,
        trakt_id: item.trakt_id,
        media_type: item.media_type,
        // Re-number positions to keep a stable, gap-free ordering after de-dupe
        position: index + 1
      }));

      // Refuse a materially truncated result before anything is deleted.
      await assertNoMaterialShrink(listId, list.name, processedItems.length, options);

      // Start transaction
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Clear existing items for this list
        await client.query('DELETE FROM list_items WHERE list_id = $1', [listId]);

        // Insert new items
        for (const item of processedItems) {
          await client.query(`
            INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (list_id, tmdb_id, media_type) DO UPDATE SET
              trakt_id = EXCLUDED.trakt_id,
              position = EXCLUDED.position,
              added_at = CURRENT_TIMESTAMP
          `, [listId, item.tmdb_id, item.media_type, item.trakt_id, item.position]);
        }

        // Update last synced timestamp
        await client.query(`
          UPDATE curated_lists 
          SET last_synced = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [listId]);

        await client.query('COMMIT');
        logger.debug(`✅ Synced ${processedItems.length} items (${list.media_type}) for list: ${list.name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      if (isTraktBlockedError(error) || isTraktRateLimitError(error)) {
        logger.debug(`Failed to sync curated list ${listId}: ${describeTraktError(error)}`);
      } else {
        logger.error(`Failed to sync curated list ${listId}:`, error);
      }
      throw error;
    }
  }


  async syncAllActiveLists(): Promise<void> {
    try {
      // Get all active lists with either trakt_slug or tmdb_list_id configured
      const result = await pool.query(
        'SELECT id FROM curated_lists WHERE is_active = true AND (trakt_slug IS NOT NULL OR tmdb_list_id IS NOT NULL) ORDER BY sort_order'
      );

      const listIds = result.rows.map(row => row.id);
      logger.debug(`Starting sync for ${listIds.length} curated lists`);

      for (const listId of listIds) {
        try {
          await this.syncCuratedList(listId);
          // Small delay between syncs to be respectful to Trakt API
          await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
          logger.error(`Failed to sync list ${listId}:`, error);
          // Continue with other lists even if one fails
        }
      }

      logger.debug('✅ Completed sync for all active curated lists');
    } catch (error) {
      logger.error('Failed to sync curated lists:', error);
      throw error;
    }
  }

  /**
   * Sync lists that are due for automatic sync based on their individual intervals.
   * Called by the scheduler service periodically.
   */
  async syncDueLists(): Promise<{ synced: number; errors: number }> {
    let synced = 0;
    let errors = 0;

    try {
      // Get lists where:
      // - is_active = true
      // - sync_interval_hours is set (not null)
      // - next_sync_at is either null (never synced with interval) or <= now
      const result = await pool.query(`
        SELECT id, name, sync_interval_hours, COALESCE(sync_failure_count, 0) AS sync_failure_count
        FROM curated_lists
        WHERE is_active = true
          AND sync_interval_hours IS NOT NULL
          AND (next_sync_at IS NULL OR next_sync_at <= NOW())
          AND (trakt_slug IS NOT NULL OR tmdb_list_id IS NOT NULL)
        ORDER BY next_sync_at NULLS FIRST, sort_order
      `);

      const dueLists = result.rows;

      if (dueLists.length === 0) {
        return { synced: 0, errors: 0 };
      }

      logger.info(`Starting scheduled sync for ${dueLists.length} curated list(s)`);

      for (const list of dueLists) {
        try {
          await this.syncCuratedList(list.id);

          // A success clears the backoff state and restores the list's own cadence.
          await pool.query(`
            UPDATE curated_lists
            SET next_sync_at = NOW() + INTERVAL '1 hour' * $1,
                sync_failure_count = 0,
                last_sync_error = NULL,
                last_sync_error_at = NULL
            WHERE id = $2
          `, [list.sync_interval_hours, list.id]);

          synced++;
          logger.debug(`✅ Scheduled sync complete for list: ${list.name}`);

          // Rate limiting: 1 second delay between syncs
          await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
          errors++;

          const failureCount = Number(list.sync_failure_count ?? 0) + 1;
          const backoffHours = syncRetryBackoffHours(failureCount);
          const description = describeTraktError(error);
          const summary =
            `Sync failed for list ${list.id} (${list.name}): ${description} - ` +
            `retrying in ${backoffHours}h (consecutive failures: ${failureCount})`;

          // A blocked or throttled Trakt is a known, self-describing condition
          // that repeats every tick: one line carries strictly more signal than
          // three stack dumps. Anything else may be a real bug, so keep the full
          // error attached for it.
          if (isTraktBlockedError(error) || isTraktRateLimitError(error)) {
            logger.warn(summary);
          } else {
            logger.error(summary, error);
          }

          // Space out the retry. Leaving next_sync_at untouched (the previous
          // behaviour) meant a persistently failing list retried every single
          // scheduler run - hourly, indefinitely.
          await pool.query(`
            UPDATE curated_lists
            SET sync_failure_count = $1,
                next_sync_at = NOW() + INTERVAL '1 hour' * $2,
                last_sync_error = $3,
                last_sync_error_at = NOW()
            WHERE id = $4
          `, [failureCount, backoffHours, description, list.id]);
          // Continue with other lists even if one fails
        }
      }

      if (synced > 0 || errors > 0) {
        logger.info(`Scheduled list sync complete: ${synced} synced, ${errors} errors`);
      }

      return { synced, errors };
    } catch (error) {
      logger.error('Failed to sync due curated lists:', error);
      throw error;
    }
  }

  /**
   * Update the sync interval for a list and calculate next sync time.
   */
  async updateListSyncInterval(listId: number, intervalHours: number | null): Promise<void> {
    try {
      if (intervalHours === null) {
        // Disable auto-sync
        await pool.query(`
          UPDATE curated_lists
          SET sync_interval_hours = NULL, next_sync_at = NULL
          WHERE id = $1
        `, [listId]);
        logger.debug(`Auto-sync disabled for list ${listId}`);
      } else {
        // Enable auto-sync with specified interval
        // Set next_sync_at to now + interval (first sync will happen on next scheduler run)
        await pool.query(`
          UPDATE curated_lists
          SET sync_interval_hours = $1, next_sync_at = NOW() + INTERVAL '1 hour' * $1
          WHERE id = $2
        `, [intervalHours, listId]);
        logger.debug(`Auto-sync enabled for list ${listId}: every ${intervalHours} hours`);
      }
    } catch (error) {
      logger.error(`Failed to update sync interval for list ${listId}:`, error);
      throw error;
    }
  }

  async getCuratedLists(): Promise<CuratedList[]> {
    try {
      const result = await pool.query(`
        SELECT
          cl.*,
          COUNT(li.id) as item_count,
          COUNT(CASE WHEN li.media_type = 'movie' THEN 1 END) as movie_count,
          COUNT(CASE WHEN li.media_type = 'tv' THEN 1 END) as tv_count
        FROM curated_lists cl
        LEFT JOIN list_items li ON cl.id = li.list_id
        WHERE cl.is_active = true
        GROUP BY cl.id
        ORDER BY cl.sort_order, cl.name
      `);

      // Get sample item posters for each list (first 4 items)
      const listsWithPosters = await Promise.all(
        result.rows.map(async (list) => {
          try {
            const itemResult = await pool.query(`
              SELECT li.tmdb_id, li.media_type
              FROM list_items li
              WHERE li.list_id = $1
              ORDER BY li.position, li.id
              LIMIT 4
            `, [list.id]);

            return {
              ...stripSyncDiagnostics(list),
              sample_items: itemResult.rows.map(row => ({
                tmdb_id: row.tmdb_id,
                media_type: row.media_type
              }))
            };
          } catch (error) {
            logger.error(`Failed to get posters for list ${list.id}:`, error);
            return {
              ...stripSyncDiagnostics(list),
              sample_items: []
            };
          }
        })
      );

      return listsWithPosters;
    } catch (error) {
      logger.error('Failed to get curated lists:', error);
      throw error;
    }
  }

  // Get all curated lists (including inactive ones) - for admin interface
  async getAllCuratedLists(): Promise<CuratedList[]> {
    try {
      const result = await pool.query(`
        SELECT
          cl.*,
          COUNT(li.id) as item_count,
          COUNT(CASE WHEN li.media_type = 'movie' THEN 1 END) as movie_count,
          COUNT(CASE WHEN li.media_type = 'tv' THEN 1 END) as tv_count
        FROM curated_lists cl
        LEFT JOIN list_items li ON cl.id = li.list_id
        GROUP BY cl.id
        ORDER BY cl.sort_order, cl.name
      `);

      return result.rows.map(stripSyncDiagnostics);
    } catch (error) {
      logger.error('Failed to get all curated lists:', error);
      throw error;
    }
  }

  // Get list items (movies or TV shows)
  async getListItems(listId: number, offset = 0, limit = 20): Promise<ListMovie[]> {
    try {
      const result = await pool.query(`
        SELECT
          li.*,
          CASE
            WHEN li.media_type = 'movie' THEN req.status
            WHEN li.media_type = 'tv' THEN NULL -- TODO: Add TV request status
          END as request_status,
          CASE
            WHEN li.media_type = 'movie' THEN req.id
            WHEN li.media_type = 'tv' THEN NULL -- TODO: Add TV request ID
          END as request_id
        FROM list_items li
        -- Avoid duplicate rows when multiple users requested the same TMDB id:
        -- pick the most recent active (non-archived) request for display purposes.
        LEFT JOIN LATERAL (
          SELECT r.id, r.status
          FROM requests r
          WHERE r.tmdb_id = li.tmdb_id
            AND r.archived_at IS NULL
          ORDER BY r.requested_at DESC, r.id DESC
          LIMIT 1
        ) req ON li.media_type = 'movie'
        LEFT JOIN blocked_media bm ON li.tmdb_id = bm.tmdb_id AND li.media_type = bm.media_type
        WHERE li.list_id = $1 AND bm.tmdb_id IS NULL
        ORDER BY li.position
        LIMIT $2 OFFSET $3
      `, [listId, limit, offset]);

      return result.rows;
    } catch (error) {
      logger.error(`Failed to get items for list ${listId}:`, error);
      throw error;
    }
  }

  // Legacy method for backward compatibility - redirects to getListItems
  async getListMovies(listId: number, offset = 0, limit = 20): Promise<ListMovie[]> {
    return this.getListItems(listId, offset, limit);
  }

  async getListById(listId: number): Promise<CuratedList | null> {
    try {
      const result = await pool.query(`
        SELECT
          cl.*,
          COUNT(li.id) as item_count,
          COUNT(CASE WHEN li.media_type = 'movie' THEN 1 END) as movie_count,
          COUNT(CASE WHEN li.media_type = 'tv' THEN 1 END) as tv_count
        FROM curated_lists cl
        LEFT JOIN list_items li ON cl.id = li.list_id
        WHERE cl.id = $1 AND cl.is_active = true
        GROUP BY cl.id
      `, [listId]);

      return result.rows[0] ? stripSyncDiagnostics(result.rows[0]) : null;
    } catch (error) {
      logger.error(`Failed to get list ${listId}:`, error);
      throw error;
    }
  }

  // Get all pinned lists ordered by pin date (for discover page sections)
  async getPinnedLists(): Promise<CuratedList[]> {
    try {
      const result = await pool.query(`
        SELECT
          cl.*,
          COUNT(li.id) as item_count,
          COUNT(CASE WHEN li.media_type = 'movie' THEN 1 END) as movie_count,
          COUNT(CASE WHEN li.media_type = 'tv' THEN 1 END) as tv_count
        FROM curated_lists cl
        LEFT JOIN list_items li ON cl.id = li.list_id
        WHERE cl.is_active = true AND cl.is_pinned = true
        GROUP BY cl.id
        ORDER BY cl.pinned_at DESC
      `);

      return result.rows.map(stripSyncDiagnostics);
    } catch (error) {
      logger.error('Failed to get pinned lists:', error);
      throw error;
    }
  }

  // Toggle pin status for a list (admin only)
  async toggleListPin(listId: number, isPinned: boolean): Promise<{ is_pinned: boolean; pinned_at: Date | null }> {
    try {
      const pinnedAt = isPinned ? new Date() : null;

      const result = await pool.query(`
        UPDATE curated_lists
        SET is_pinned = $1, pinned_at = $2
        WHERE id = $3
        RETURNING is_pinned, pinned_at
      `, [isPinned, pinnedAt, listId]);

      if (result.rows.length === 0) {
        throw new Error(`List with ID ${listId} not found`);
      }

      logger.info(`List ${listId} ${isPinned ? 'pinned' : 'unpinned'} successfully`);
      return result.rows[0];
    } catch (error) {
      logger.error(`Failed to toggle pin for list ${listId}:`, error);
      throw error;
    }
  }

  async isConfigured(): Promise<boolean> {
    return await this.initialize();
  }

  // Parse Trakt URL to extract username and slug
  static parseTraktUrl(url: string): { username: string; slug: string } | null {
    try {
      // Remove any trailing slashes and normalize the URL
      const normalizedUrl = stripTrailingSlashes(url.trim());
      
      // Support various Trakt URL formats:
      // https://trakt.tv/users/username/lists/list-name
      // http://trakt.tv/users/username/lists/list-name
      // trakt.tv/users/username/lists/list-name
      // https://trakt.tv/users/official/lists/imdb-top-250
      
      const patterns = [
        // Standard format: https://trakt.tv/users/username/lists/list-name
        /(?:https?:\/\/)?(?:www\.)?trakt\.tv\/users\/([^/]+)\/lists\/([^/?#]+)/i,
        // Alternative format without 'users': trakt.tv/username/lists/list-name (less common)
        /(?:https?:\/\/)?(?:www\.)?trakt\.tv\/([^/]+)\/lists\/([^/?#]+)/i
      ];

      for (const pattern of patterns) {
        const match = normalizedUrl.match(pattern);
        if (match) {
          const username = match[1];
          const slug = match[2];
          
          // Validate username and slug
          if (username && slug && username !== 'lists') {
            return { username, slug };
          }
        }
      }
      
      return null;
    } catch (error) {
      logger.error('Error parsing Trakt URL:', error);
      return null;
    }
  }

  // Helper method to validate and parse Trakt input (URL or slug format)
  static parseTraktInput(input: string): { username: string; slug: string; traktSlug: string } | null {
    const trimmedInput = input.trim();
    
    // First try to parse as URL
    if (trimmedInput.includes('trakt.tv') || trimmedInput.startsWith('http')) {
      const parsed = this.parseTraktUrl(trimmedInput);
      if (parsed) {
        return {
          username: parsed.username,
          slug: parsed.slug,
          traktSlug: `${parsed.username}/${parsed.slug}`
        };
      }
    }
    
    // If not a URL, try to parse as direct slug format (username/slug)
    if (trimmedInput.includes('/')) {
      const parts = trimmedInput.split('/');
      if (parts.length >= 2) {
        const username = parts[0];
        const slug = parts.slice(1).join('/'); // Handle cases with multiple slashes
        
        if (username && slug) {
          return {
            username,
            slug,
            traktSlug: trimmedInput
          };
        }
      }
    }
    
    // If no username provided, assume it's an official list
    if (trimmedInput && !trimmedInput.includes('/')) {
      return {
        username: 'official',
        slug: trimmedInput,
        traktSlug: `official/${trimmedInput}`
      };
    }
    
    return null;
  }
}

export default new TraktService();
export { TraktService, ListMovie };