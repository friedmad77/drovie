/**
 * List items resolver — refetch-on-shortage paging
 *
 * Background: the list-items endpoint paginates `list_items` rows via SQL
 * LIMIT/OFFSET, then hydrates each row from `tmdbCacheService.getOrFetchItems`.
 * When TMDB is degraded (429 / 5xx / timeout), individual items return as
 * "transient failure" — they are intentionally not blocked (correct), but they
 * are also dropped from the response. That used to permanently strand them
 * inside a SQL window the client had already paginated past: page N returned
 * a short list and page N+1's offset skipped over them.
 *
 * This helper closes that gap with two coupled behaviours:
 *
 *  1. **Refill-on-shortage.** Inside a single call we keep pulling source
 *     rows past transient skips until the page is full, the source is
 *     exhausted, or we hit a safety cap (`maxScanFactor × perPage`). So a
 *     page is full whenever possible, even during a TMDB outage.
 *
 *  2. **Pinned cursor.** `nextOffset` is the source-row position of the
 *     *first transient skip we saw* in this call, NOT the end of our scan.
 *     The next request resumes at that row — once TMDB recovers it'll
 *     succeed on retry, and we won't have silently abandoned it. Rows
 *     scanned past the first transient that we already delivered may be
 *     re-delivered on the next call; clients dedupe by id (Set keyed on
 *     `tmdb_id` + `media_type`), which is the trade-off we accept to keep
 *     the response shape compatible with page-based PlexDrop.
 *
 * Without the pinned-cursor behaviour, refill alone would just move the
 * "items invisibly stuck" problem to a higher offset — it would no longer
 * leave a short page, but the transient rows would still never be retried.
 */

import traktService from '../../movies/services/traktService';
import tmdbCacheService, {
  type TMDBCacheItem,
} from '../../movies/services/tmdbCacheService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('ListItemsResolver');

export interface DatabaseListItem {
  id: number;
  list_id: number;
  tmdb_id: number;
  media_type: 'movie' | 'tv';
  title: string;
  position: number;
  added_at: string | Date;
  request_status?: string;
  request_id?: number;
}

export interface HydratedListItem {
  listItem: DatabaseListItem;
  cached: TMDBCacheItem;
}

export interface ItemToBlock {
  tmdb_id: number;
  media_type: 'movie' | 'tv';
  reason: string;
  blocked_by: string;
}

export interface ResolveListItemsOptions {
  /**
   * Pass through to tmdbCacheService.getOrFetchItems.forceRefresh — ignores
   * the cache entirely. Use with care; significantly increases TMDB load.
   */
  forceRefresh?: boolean;
  /**
   * Concurrency limit for tmdbCacheService fetches per batch. Default 5.
   */
  concurrency?: number;
  /**
   * Delay between TMDB fetch batches in ms. Default 50.
   */
  delayBetweenBatches?: number;
  /**
   * Safety cap on source rows scanned, as a multiple of perPage. If a single
   * page would require scanning more than this many list_items rows to fill,
   * we stop and return what we have. Prevents runaway during sustained TMDB
   * outages. Default 5.
   */
  maxScanFactor?: number;
  /**
   * Used as the source for `blocked_by` audit context — distinguishes which
   * caller (REST route vs GraphQL resolver) recorded the 404 block.
   */
  blockedBySource: string;
}

export interface ResolveListItemsResult {
  /**
   * Hydrated items, up to `perPage`, in source `position` order. Each entry
   * pairs the raw list_items row with its TMDB cache payload — callers do
   * their own enrichment (Plex availability, poster overrides) on top.
   */
  items: HydratedListItem[];
  /**
   * IDs flagged for the `blocked_media` table (TMDB confirmed-404). The
   * caller is responsible for the actual INSERT, so the route layer can
   * keep its async-write fire-and-forget style.
   */
  itemsToBlock: ItemToBlock[];
  /**
   * Offset to pass back as `?offset=…` on the next request. If any row in
   * this call transient-failed, this is the position of the *first* such
   * row, so the next request retries it (once TMDB has recovered). If
   * everything resolved cleanly, this is the position right after the
   * last scanned row.
   */
  nextOffset: number;
  /**
   * True only when the underlying source yielded zero new rows AND no row
   * in this call was transient-skipped. If transients exist the client
   * still has work to do — drives `pagination.has_next = !exhausted`.
   */
  exhausted: boolean;
  /**
   * How many TMDB lookups silently failed across all batches in this call
   * (i.e. neither cached nor confirmed-404). Logged at the route layer so
   * operators can correlate short pages with TMDB health.
   */
  transientSkips: number;
  /** Source rows actually pulled from list_items across all batches. */
  sourceRowsScanned: number;
}

/**
 * Resolve up to `perPage` hydrated list items starting at `startOffset`,
 * refilling from the source on TMDB transient failure.
 */
export async function resolveListItemsPage(
  listId: number,
  startOffset: number,
  perPage: number,
  options: ResolveListItemsOptions
): Promise<ResolveListItemsResult> {
  const concurrency = options.concurrency ?? 5;
  const delayBetweenBatches = options.delayBetweenBatches ?? 50;
  // forceRefresh disables refill: each iteration would force-fetch every ID
  // from TMDB (cache-bypassed), with a fresh per-call 25s deadline. Looping
  // can blow nginx's 30s proxy_read_timeout and storm a degraded TMDB. Cap
  // refresh requests at one batch — stale items get retried on next click.
  const effectiveScanFactor = options.forceRefresh
    ? 1
    : (options.maxScanFactor ?? 2);
  const maxScanRows = Math.max(perPage, perPage * effectiveScanFactor);

  const items: HydratedListItem[] = [];
  const itemsToBlock: ItemToBlock[] = [];
  let transientSkips = 0;
  let sourceRowsScanned = 0;
  let iterationCount = 0;
  // `scanCursor` is the position we'll fetch from next in this call.
  let scanCursor = startOffset;
  // `firstTransientOffset` is the position of the earliest transient skip
  // we saw in this call (null if no skips). It becomes `nextOffset` so the
  // client retries that row next time.
  let firstTransientOffset: number | null = null;
  let sourceExhausted = false;

  // Track which (tmdb_id, media_type) pairs we've already enqueued so a
  // duplicate row across batches (shouldn't happen given UNIQUE constraint
  // on list_items, but cheap to guard) doesn't double-count toward perPage.
  const seenKeys = new Set<string>();

  while (items.length < perPage && sourceRowsScanned < maxScanRows) {
    const need = perPage - items.length;
    // Over-fetch a bit each iteration so we converge quickly when the
    // failure rate is non-trivial — but cap so we don't pull the whole
    // list in one shot on tiny pages.
    const batchSize = Math.min(
      Math.max(need * 2, perPage),
      maxScanRows - sourceRowsScanned
    );

    const batch = (await traktService.getListItems(
      listId,
      scanCursor,
      batchSize
    )) as DatabaseListItem[];

    if (batch.length === 0) {
      sourceExhausted = true;
      break;
    }

    const queries = batch.map((it) => ({
      tmdb_id: it.tmdb_id,
      media_type: it.media_type,
    }));

    const { cached, notFound } = await tmdbCacheService.getOrFetchItems(queries, {
      concurrency,
      delayBetweenBatches,
      forceRefresh: options.forceRefresh,
    });
    iterationCount += 1;

    // Early bail: if the first batch returned zero useful results, TMDB is
    // effectively dead for this request — keep going and we'd just amplify
    // load. Pin the cursor at the start of this batch so the next call
    // retries the same rows, and let the client back off (it sees a short
    // page and a stable cursor). Only fire on iteration 1 so we don't break
    // out of subsequent refills that ARE making progress.
    if (
      iterationCount === 1 &&
      cached.size === 0 &&
      notFound.size === 0 &&
      batch.length > 0
    ) {
      if (firstTransientOffset === null) firstTransientOffset = scanCursor;
      transientSkips += batch.length;
      sourceRowsScanned += batch.length;
      logger.warn(
        `List ${listId} offset=${startOffset}: first batch fully transient-failed (${batch.length}/${batch.length}); aborting refill to avoid TMDB amplification`
      );
      break;
    }

    let consumedFromBatch = 0;
    for (const row of batch) {
      if (items.length >= perPage) break;

      const rowOffset = scanCursor + consumedFromBatch;
      const key = `${row.media_type}_${row.tmdb_id}`;
      consumedFromBatch += 1;
      sourceRowsScanned += 1;

      if (seenKeys.has(key)) continue;

      const hit = cached.get(key);
      if (hit) {
        seenKeys.add(key);
        items.push({ listItem: row, cached: hit });
        continue;
      }

      if (notFound.has(key)) {
        itemsToBlock.push({
          tmdb_id: row.tmdb_id,
          media_type: row.media_type,
          reason: 'TMDB API returned 404 (confirmed missing)',
          blocked_by: options.blockedBySource,
        });
        continue;
      }

      // Transient TMDB failure. Record the position so the client can
      // retry it on the next request — but keep scanning to fill the page.
      if (firstTransientOffset === null) {
        firstTransientOffset = rowOffset;
      }
      transientSkips += 1;
    }

    scanCursor += consumedFromBatch;

    // Only short-circuit exhaustion if we actually processed every row the
    // source returned. If we broke the inner loop early on items==perPage,
    // the un-processed tail of this batch still belongs to the source — the
    // next call needs a chance to scan it. We let the next loop iteration
    // discover end-of-list naturally by getting batch.length === 0.
    if (batch.length < batchSize && consumedFromBatch === batch.length) {
      sourceExhausted = true;
      break;
    }
  }

  const nextOffset = firstTransientOffset ?? scanCursor;
  const exhausted = sourceExhausted && firstTransientOffset === null;

  if (transientSkips > 0) {
    logger.info(
      `List ${listId} offset=${startOffset} perPage=${perPage}: served ${items.length}/${perPage} items, scanned ${sourceRowsScanned} source rows, ${itemsToBlock.length} blocked as confirmed-404, ${transientSkips} transient TMDB failures (refill attempted; nextOffset pinned to ${nextOffset} for retry)`
    );
  }

  return {
    items,
    itemsToBlock,
    nextOffset,
    exhausted,
    transientSkips,
    sourceRowsScanned,
  };
}
