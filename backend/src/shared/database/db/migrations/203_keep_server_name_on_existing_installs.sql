-- The default server name changes from "Plex Request" to "Drovie".
-- Installs that finished setup before the rename and never saved a name of
-- their own keep the name their users already know. Fresh installs are
-- untouched and fall back to the new default.
UPDATE settings
SET value = 'Plex Request', updated_at = CURRENT_TIMESTAMP
WHERE key = 'server_name'
  AND COALESCE(TRIM(value), '') = ''
  AND EXISTS (SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true');
