-- Migration 192: Consume putio-plex-processor's status API for final-mile progress.
--
-- The processor identifies transfers by FILENAME; plex-request keys on
-- putio_transfer_id. putio_transfer_name is the join key between them.
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS putio_transfer_name text;

-- Kill switch. Setting this false reverts every processor-driven behaviour,
-- INCLUDING the delayed status flip, to the pre-integration status quo.
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
    'processor_status_enabled',
    'true',
    'Consume the put.io processor status API for final-mile download progress and the delayed availability flip',
    'putio_config',
    false
)
ON CONFLICT (key) DO NOTHING;

-- Safety valve. The processor daemon is OPTIONAL: if it is down, wedged, or
-- never installed, downloads still work. So a request must never wait on it
-- forever. After this many minutes past put.io COMPLETED, flip anyway.
-- Flipping early degrades to exactly the pre-integration behaviour, so this
-- valve can never make things worse than before the feature existed.
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
    'processor_landing_timeout_minutes',
    '30',
    'Minutes after put.io reports COMPLETED before a request flips to available without processor confirmation',
    'putio_config',
    false
)
ON CONFLICT (key) DO NOTHING;
