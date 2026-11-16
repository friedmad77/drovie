-- Migration: 222_apns_push_relay
-- Created: 2026-11-16
--
-- iOS push relay for self-hosted servers (PLX-240). A server with no APNS_*
-- key sends iOS pushes through the Drovie push relay. It registers once and
-- keeps the relay's credentials here.
--
--   apns_relay_enabled:    'false' turns relay mode off (iOS push then needs
--                          the APNS_* env vars).
--   apns_relay_install_id: this server's install id on the relay.
--   apns_relay_secret:     its secret. Sensitive: never shown to non-admins.
--
-- apns_subscriptions.encryption_key is the base64 AES-256 key the iOS app
-- generates at subscribe time. In relay mode the real notification is sealed
-- with it, so the relay only sees a generic alert.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('apns_relay_enabled', 'true', 'Send iOS pushes through the Drovie push relay when this server has no APNs key of its own.', 'push', false),
  ('apns_relay_install_id', '', 'This server''s install id on the Drovie push relay. Set automatically.', 'push', true),
  ('apns_relay_secret', '', 'This server''s secret for the Drovie push relay. Set automatically.', 'push', true)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE apns_subscriptions ADD COLUMN IF NOT EXISTS encryption_key TEXT;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE key IN ('apns_relay_enabled', 'apns_relay_install_id', 'apns_relay_secret');
-- ALTER TABLE apns_subscriptions DROP COLUMN IF EXISTS encryption_key;
