-- Consolidate individual quality exclusion toggles into a single comma-separated setting
-- This replaces torrent_exclude_cam, torrent_exclude_tc, torrent_exclude_ts with torrent_exclude_types

-- Create the new consolidated setting based on existing individual toggles
INSERT INTO settings (key, value, description, category, is_sensitive)
SELECT
  'torrent_exclude_types',
  CASE
    WHEN array_length(exclusions, 1) IS NULL THEN ''
    ELSE array_to_string(exclusions, ',')
  END,
  'Comma-separated list of quality types to exclude from torrent searches (e.g., cam,ts,tc,screener)',
  'torrent_config',
  false
FROM (
  SELECT array_agg(quality_type) FILTER (WHERE is_excluded) as exclusions
  FROM (
    SELECT 'cam' as quality_type, (SELECT value = 'true' FROM settings WHERE key = 'torrent_exclude_cam') as is_excluded
    UNION ALL
    SELECT 'ts' as quality_type, (SELECT value = 'true' FROM settings WHERE key = 'torrent_exclude_ts') as is_excluded
    UNION ALL
    SELECT 'tc' as quality_type, (SELECT value = 'true' FROM settings WHERE key = 'torrent_exclude_tc') as is_excluded
  ) quality_checks
) consolidated
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description;

-- Also add the torrent_exclude_keywords setting if it doesn't exist
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('torrent_exclude_keywords', '', 'Comma-separated list of keywords to exclude from torrent searches (e.g., french,spanish,dubbed)', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;

-- Remove the individual toggle settings (they'll be handled by the consolidated setting)
DELETE FROM settings WHERE key IN ('torrent_exclude_cam', 'torrent_exclude_tc', 'torrent_exclude_ts');