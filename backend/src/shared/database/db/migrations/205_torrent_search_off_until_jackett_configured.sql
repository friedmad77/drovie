-- Migration: 205_torrent_search_off_until_jackett_configured
-- Created: 2026-11-13
--
-- enable_torrent_search was seeded 'true', so a fresh install showed Jackett
-- as enabled before anyone set it up, and as disconnected once it had the old
-- seeded address (cleared by 204). Torrent search now starts off; the setup
-- wizard, or JACKETT_URL plus JACKETT_API_KEY in the environment, turns it on
-- once Jackett has both an address and a key.
--
-- Only installs still in first-run setup are touched, and only while Jackett
-- lacks an address or a key. Finished installs (production included) keep
-- whatever they have.

-- UP migration
UPDATE settings
   SET value = 'false', updated_at = CURRENT_TIMESTAMP
 WHERE key = 'enable_torrent_search'
   AND value = 'true'
   AND (SELECT COUNT(*) FROM settings
         WHERE key IN ('jackett_url', 'jackett_api_key')
           AND COALESCE(TRIM(value), '') <> '') < 2
   AND NOT EXISTS (
     SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true'
   );

-- DOWN migration (rollback)
-- None.
