-- Migration: 228_drop_trakt_client_secret
-- Created: 2026-11-19
--
-- Drovie only reads public Trakt lists, which need the app's client ID (sent
-- as `trakt-api-key`) and nothing else. The client secret was asked for in
-- Settings and the setup wizard but never read, and Trakt's app page no
-- longer shows it to everyone, so testers were stuck on a field that did
-- nothing. Same treatment as the other dead keys (migration 199).

-- UP migration
DELETE FROM settings WHERE key = 'trakt_client_secret';

-- DOWN migration (rollback)
-- INSERT INTO settings (key, value, description, category, is_sensitive)
-- VALUES ('trakt_client_secret', '', 'From the same Trakt app as the client ID.', 'api_config', true)
-- ON CONFLICT (key) DO NOTHING;
