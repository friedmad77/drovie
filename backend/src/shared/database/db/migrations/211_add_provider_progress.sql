-- PLX-222: download progress for requests that Radarr (later Sonarr) handles.
-- put.io keeps its own putio_transfer_* columns; these hold the same reading
-- for a provider Drovie polls instead of drives. All nullable: a request with
-- no download under way has none.
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_progress NUMERIC(5,2);
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_status TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_size_bytes BIGINT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_size_left_bytes BIGINT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_eta_seconds INTEGER;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provider_updated_at TIMESTAMPTZ;

-- The monitor reads Radarr-handled rows that are still on their way.
CREATE INDEX IF NOT EXISTS idx_requests_provider_in_flight
  ON requests (acquisition_provider)
  WHERE acquisition_provider IS NOT NULL AND status IN ('wanted', 'acquiring');
