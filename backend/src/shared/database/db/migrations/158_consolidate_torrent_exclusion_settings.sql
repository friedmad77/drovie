-- Consolidate torrent_exclude_types and torrent_exclude_keywords into a single setting
-- Both fields used identical filtering logic (word-boundary regex matching), so they're redundant

-- Step 1: Create the new consolidated setting by merging unique values from both existing settings
INSERT INTO settings (key, value, description, category, is_sensitive)
SELECT
  'torrent_exclude_terms',
  COALESCE(
    (
      SELECT string_agg(DISTINCT LOWER(TRIM(term)), ',' ORDER BY LOWER(TRIM(term)))
      FROM (
        SELECT unnest(string_to_array(COALESCE((SELECT value FROM settings WHERE key = 'torrent_exclude_types'), ''), ',')) as term
        UNION
        SELECT unnest(string_to_array(COALESCE((SELECT value FROM settings WHERE key = 'torrent_exclude_keywords'), ''), ',')) as term
      ) all_terms
      WHERE TRIM(term) != ''
    ),
    ''
  ),
  'Comma-separated list of terms to exclude from torrent searches (e.g., cam,ts,tc,hdts,telesync,french,dubbed). Uses word-boundary matching.',
  'torrent_config',
  false
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description;

-- Step 2: Remove the old settings
DELETE FROM settings WHERE key IN ('torrent_exclude_types', 'torrent_exclude_keywords');
