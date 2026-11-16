-- Migration: 223_push_relay_opt_in
-- Created: 2026-11-16
--
-- The Drovie push relay becomes opt-in (PLX-240). Migration 222 seeded
-- apns_relay_enabled as 'true', so every server without an Apple key would have
-- used push.drovie.app without being asked. The setup wizard now asks, and
-- Settings › Push has a switch; the server reads only an explicit 'true'.
--
-- A server that has already registered with the relay (it has an install id)
-- keeps its setting. Every other server is switched off until an admin opts in.

-- UP migration
UPDATE settings
   SET value = 'false', updated_at = CURRENT_TIMESTAMP
 WHERE key = 'apns_relay_enabled'
   AND NOT EXISTS (
     SELECT 1 FROM settings s
      WHERE s.key = 'apns_relay_install_id' AND COALESCE(s.value, '') <> ''
   );

UPDATE settings
   SET description = 'Send iOS pushes through the Drovie push relay (push.drovie.app) when this server has no Apple key of its own. Off until an admin turns it on.'
 WHERE key = 'apns_relay_enabled';

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('apns_relay_enabled', 'false', 'Send iOS pushes through the Drovie push relay (push.drovie.app) when this server has no Apple key of its own. Off until an admin turns it on.', 'push', false)
ON CONFLICT (key) DO NOTHING;

-- DOWN migration (rollback)
-- UPDATE settings SET value = 'true' WHERE key = 'apns_relay_enabled';
