-- Migration: 225_app_version_history
-- Created: 2026-11-17
--
-- PLX-366: a record of which app version last ran against this database and
-- the newest migration it had applied. run-unified-migrations.js writes a row
-- whenever either changes, and reads it back to explain a refused downgrade:
-- which version the database needs, and which automatic backup (taken just
-- before that upgrade migrated it) to restore instead.
--
-- Written only by the migration runner. Rows are never updated.

-- UP migration
CREATE TABLE IF NOT EXISTS app_version_history (
  id SERIAL PRIMARY KEY,
  app_version TEXT NOT NULL,
  git_sha TEXT,
  newest_migration TEXT NOT NULL,
  backup_file TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- DOWN migration (rollback)
-- DROP TABLE IF EXISTS app_version_history;
