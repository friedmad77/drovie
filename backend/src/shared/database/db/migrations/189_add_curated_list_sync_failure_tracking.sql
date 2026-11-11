-- Track consecutive sync failures per curated list so syncDueLists can back off.
--
-- Why: syncDueLists deliberately did not advance next_sync_at on failure, so a
-- list would retry on the very next scheduler run. That is right for a
-- transient blip and pathological for a persistent one. When Trakt's Cloudflare
-- edge began returning 403 (Aug 2026), five production lists retried every hour
-- for days, each failure emitting three full AxiosError stack dumps.
--
-- With a failure count we can space retries exponentially (1h, 2h, 4h, 8h, 16h,
-- capped at 24h) while still recovering automatically once Trakt returns.
--
-- Idempotent: safe to re-run.

ALTER TABLE curated_lists
  ADD COLUMN IF NOT EXISTS sync_failure_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE curated_lists
  ADD COLUMN IF NOT EXISTS last_sync_error TEXT;

ALTER TABLE curated_lists
  ADD COLUMN IF NOT EXISTS last_sync_error_at TIMESTAMP WITH TIME ZONE;

COMMENT ON COLUMN curated_lists.sync_failure_count IS
  'Consecutive failed sync attempts. Reset to 0 on success; drives exponential retry backoff in traktService.syncDueLists.';

COMMENT ON COLUMN curated_lists.last_sync_error IS
  'One-line description of the most recent sync failure (see describeTraktError). NULL once a sync succeeds.';
