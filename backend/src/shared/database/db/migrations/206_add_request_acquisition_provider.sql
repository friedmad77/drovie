-- Migration: 206_add_request_acquisition_provider
-- Created: 2026-11-14
--
-- Record which download provider owns each request (PLX-218). put.io is the
-- only provider today; Radarr and Sonarr follow. Storing the owner per row
-- means a later change of provider setting never orphans a request that is
-- already in flight.
--
--   acquisition_provider  'putio' (later 'radarr' / 'sonarr'); NULL until a
--                         download has been started for the request.
--   provider_item_id      the provider's own id for the item (Radarr movie id,
--                         Sonarr episode id). Unused by put.io, which keeps its
--                         transfer in putio_transfer_id.
--
-- Rows that already have a put.io transfer are put.io's.

-- UP migration
ALTER TABLE requests ADD COLUMN IF NOT EXISTS acquisition_provider TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_item_id TEXT;

UPDATE requests
   SET acquisition_provider = 'putio'
 WHERE acquisition_provider IS NULL
   AND putio_transfer_id IS NOT NULL;

-- DOWN migration (rollback)
-- ALTER TABLE requests DROP COLUMN IF EXISTS provider_item_id;
-- ALTER TABLE requests DROP COLUMN IF EXISTS acquisition_provider;
