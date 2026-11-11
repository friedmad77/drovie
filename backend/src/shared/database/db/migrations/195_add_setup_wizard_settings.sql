-- Migration: 195_add_setup_wizard_settings
-- First-run setup wizard (PLX-212).
--
-- setup_completed  'true' once the owner finishes the wizard. While it is not
--                  'true', /api/setup/* stays open to the owner and the web
--                  client shows the wizard instead of the app.
-- plex_owner_id    plex.tv account id of the server owner. Recorded when the
--                  first Plex account signs in to a fresh install (the claim).
--                  That account is admin; PLEX_SERVER_OWNER_EMAIL/_USERNAME
--                  remain as an override.

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('setup_completed', 'false', 'First-run setup wizard has been completed', 'setup', false),
  ('plex_owner_id', '', 'plex.tv account id of the server owner (claimed on first sign-in)', 'setup', false)
ON CONFLICT (key) DO NOTHING;

-- An install that already has users was set up before the wizard existed.
-- Mark it complete so it never offers the owner claim to a new sign-in.
UPDATE settings
SET value = 'true', updated_at = CURRENT_TIMESTAMP
WHERE key = 'setup_completed'
  AND value <> 'true'
  AND EXISTS (SELECT 1 FROM users);
