-- Migration 190: Track the last *full* Plex scan separately from the last sync.
--
-- shouldPerformFullScan() used to measure the full-scan interval against
-- 'plex_sync_last_run', which every hourly incremental sync rewrites. The
-- elapsed time was therefore always ~1 hour and the 24h full scan could never
-- come due, so full scans stopped happening after the very first one.
--
-- Seeded empty on purpose: an empty value reads as "never completed a full
-- scan", so the first sync after deploy runs a full scan and repopulates
-- plex_movies / plex_tv_shows.
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
    'plex_sync_last_full_run',
    '',
    'ISO timestamp of the last completed full Plex library scan (drives the full-scan interval)',
    'plex_config',
    false
)
ON CONFLICT (key) DO NOTHING;
