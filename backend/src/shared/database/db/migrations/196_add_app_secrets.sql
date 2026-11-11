-- Migration: 196_add_app_secrets
-- Secrets the server generates for itself on first boot (PLX-214).
--
-- Kept out of `settings` on purpose: the admin settings API returns raw
-- setting values, and nothing should ever serve these. Only start.sh reads
-- this table, before the app starts.
--
-- jwt_secret  Used when the JWT_SECRET env var is unset, so a self-hosted
--             install needs no hand-made secret. An env JWT_SECRET always
--             wins, so existing deployments are unaffected.

CREATE TABLE IF NOT EXISTS app_secrets (
  key        VARCHAR(100) PRIMARY KEY,
  value      TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
