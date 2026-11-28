-- Migration: 230_add_plex_mismatch_notified_at
-- Created: 2026-11-27
--
-- When Plex indexes a download as a different movie (Runner landing as
-- "The Runner"), admins are told once. This column records that the alert went
-- out, so overlapping sweeps or a restart never send it twice. See
-- features/external-services/services/plexMismatchSweep.ts.

-- UP migration
ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS plex_mismatch_notified_at TIMESTAMPTZ;

-- DOWN migration (rollback)
-- ALTER TABLE requests DROP COLUMN IF EXISTS plex_mismatch_notified_at;
