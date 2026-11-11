import { pool } from '../../../shared/database/db';

/** A sync that would shrink a list below this fraction of its current size is refused. */
export const LIST_SHRINK_ABORT_RATIO = 0.7;

export class ListShrinkRefusedError extends Error {
  readonly listId: number;
  readonly previousCount: number;
  readonly incomingCount: number;

  constructor(listId: number, listName: string, previousCount: number, incomingCount: number, floor: number) {
    super(
      `Refusing to sync list ${listId} (${listName}): upstream returned ${incomingCount} items but the list ` +
      `currently holds ${previousCount} (below the ${Math.round(LIST_SHRINK_ABORT_RATIO * 100)}% ` +
      `floor of ${floor}). Existing items left untouched - re-run the sync with force if the list genuinely shrank.`
    );
    this.name = 'ListShrinkRefusedError';
    this.listId = listId;
    this.previousCount = previousCount;
    this.incomingCount = incomingCount;
  }
}

/**
 * Refuse a sync that would materially shrink a curated list.
 *
 * Both sync paths - traktService.syncCuratedList and tmdbListService.syncTMDBList -
 * DELETE every row for the list before reinserting, so a short but
 * otherwise-successful fetch (a degraded upstream, or a pagination walk that ended
 * early) would commit the truncation and stand until the next scheduled sync: hours,
 * or never for a list with no sync_interval_hours. Throwing here leaves the previous
 * items untouched, and syncDueLists deliberately does not advance next_sync_at on
 * failure, so the list retries on the next tick.
 *
 * Lives in its own module rather than on either service because traktService already
 * imports tmdbListService - putting it on the former would make the dependency
 * circular the moment the latter needed it.
 *
 * A first sync (no existing rows) is always allowed, as is a genuine shrink via the
 * allowShrink escape hatch.
 */
export async function assertNoMaterialShrink(
  listId: number,
  listName: string,
  incomingCount: number,
  options: { allowShrink?: boolean } = {}
): Promise<void> {
  if (options.allowShrink) {
    return;
  }

  const existing = await pool.query(
    'SELECT COUNT(*)::int AS count FROM list_items WHERE list_id = $1',
    [listId]
  );

  const previousCount: number = existing?.rows?.[0]?.count ?? 0;
  if (previousCount === 0) {
    return;
  }

  const floor = Math.floor(previousCount * LIST_SHRINK_ABORT_RATIO);
  if (incomingCount >= floor) {
    return;
  }

  throw new ListShrinkRefusedError(listId, listName, previousCount, incomingCount, floor);
}
