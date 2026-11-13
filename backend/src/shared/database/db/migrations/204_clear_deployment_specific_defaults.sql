-- Migration: 204_clear_deployment_specific_defaults
-- Created: 2026-11-13
--
-- Fresh installs inherited a few settings defaults that described the original
-- deployment rather than a generic one: its Jackett container name, a localhost
-- app and Plex address, its NAS size and a put.io staging folder. The setup
-- wizard showed them as values the admin had saved (Jackett appeared as
-- "Saved: http://plex-request-jackett:9117", the public address step was
-- prefilled with http://localhost:3000, storage with 17000 GB), and because the
-- environment only seeds empty settings rows they also stopped JACKETT_URL,
-- APP_URL and PLEX_SERVER_URL from being picked up on first boot.
--
-- Only installs still in first-run setup are touched, and only rows that still
-- hold the exact old default. Anything an admin typed, and every install that
-- finished setup (production included), keeps its values.

-- UP migration
UPDATE settings AS s
   SET value = '', updated_at = CURRENT_TIMESTAMP
  FROM (VALUES
         ('jackett_url', 'http://plex-request-jackett:9117'),
         ('email_app_url', 'http://localhost:3000'),
         ('plex_server_url', 'http://localhost:32400'),
         ('nas_total_capacity_gb', '17000'),
         ('nas_other_exclude_paths', '/media/Put.io Downloads')
       ) AS d(key, old_default)
 WHERE s.key = d.key
   AND s.value = d.old_default
   AND NOT EXISTS (
     SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true'
   );

-- DOWN migration (rollback)
-- None: the old defaults were wrong for every install but the original one.
