-- Migration 191: Guarantee the full-scan interval setting exists.
--
-- plexSyncService.getFullScanInterval() reads 'plex_sync_full_scan_hours', but
-- that key was only ever seeded by a legacy migration, so it may be absent. The
-- admin panel meanwhile read and wrote 'plex_sync_interval_hours', which
-- migration 141 deleted as an unused duplicate — so the Full Scan Interval field
-- displayed a hardcoded 24, changing it did nothing, and saving the panel threw
-- "Setting not found" (settingsService.updateSetting does not insert).
--
-- The panel now uses the key the backend reads; this makes sure there is a row
-- behind it. ON CONFLICT DO NOTHING so an existing configured value survives.
--
-- Category 'plex' matches the legacy seeding and the 'plex_sync' section in the
-- frontend's settings-search category map.
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
    'plex_sync_full_scan_hours',
    '24',
    'Interval in hours between full Plex library scans (minimum 12 hours)',
    'plex',
    false
)
ON CONFLICT (key) DO NOTHING;

-- Carry over any value the admin had set on the old key before it was deleted,
-- in case this database still has it (migration 141 ran only where it applied).
UPDATE settings AS target
   SET value = source.value
  FROM settings AS source
 WHERE target.key = 'plex_sync_full_scan_hours'
   AND source.key = 'plex_sync_interval_hours'
   AND target.value = '24'
   AND source.value IS NOT NULL
   AND source.value <> '';
