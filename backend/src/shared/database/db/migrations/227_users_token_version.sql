-- Migration: 227_users_token_version
-- Created: 2026-11-18
--
-- Access-token revocation (PLX-399). Every access token carries the user's
-- token_version as `tv`; the auth middleware refuses a token whose `tv` is
-- older than the row. "Sign out of all devices" bumps it, so tokens already
-- handed out stop working at once instead of living out their day.
-- Tokens issued before this migration have no `tv` and count as 0, so nobody
-- is signed out by the upgrade.

-- UP migration
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

-- DOWN migration (rollback)
-- ALTER TABLE users DROP COLUMN IF EXISTS token_version;
