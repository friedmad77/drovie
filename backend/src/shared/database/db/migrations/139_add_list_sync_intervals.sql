-- Migration: Add per-list sync intervals for automatic curated list syncing
-- Allows each list to have its own sync frequency (daily, weekly, monthly, or never)

-- Sync interval in hours (NULL = never auto-sync, number = hours between syncs)
ALTER TABLE curated_lists ADD COLUMN IF NOT EXISTS sync_interval_hours INTEGER DEFAULT NULL;

-- Next scheduled sync time (NULL = not scheduled for auto-sync)
ALTER TABLE curated_lists ADD COLUMN IF NOT EXISTS next_sync_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

-- Index for efficient scheduler queries - only index rows that are scheduled for sync
CREATE INDEX IF NOT EXISTS idx_curated_lists_next_sync ON curated_lists(next_sync_at)
WHERE next_sync_at IS NOT NULL AND is_active = true;

-- Add comment for documentation
COMMENT ON COLUMN curated_lists.sync_interval_hours IS 'Hours between automatic syncs. NULL means manual sync only.';
COMMENT ON COLUMN curated_lists.next_sync_at IS 'When this list should next be automatically synced. NULL if auto-sync disabled.';
