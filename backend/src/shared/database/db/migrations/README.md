# Migrations

## How a database gets its schema

- **Fresh database** (no migrations recorded): `run-unified-migrations.js` applies
  [`../baseline.sql`](../baseline.sql) in one transaction, then every migration in
  this folder. The baseline is exactly what running all migrations up to 203 in order
  produced, and it records each of them in `pgmigrations` so none of them run again.
- **Existing database**: only migrations in this folder that `pgmigrations` doesn't
  list yet run. Databases migrated before the squash never touch the baseline.
- **Existing database that stopped before 203**: the runner refuses to start. Those
  migrations now live only in the baseline, so it can't finish them, and running the
  newer ones on a half-migrated schema would quietly break it. Bring the database up
  to 203 first (replay the missing files from `f131269`, or upgrade through an image
  from before the squash), or start from an empty database.

The migrations up to 203 were squashed into the baseline on 2026-11-13. Their files
are in git history (the last commit with them is `f131269`).

- **Database newer than the image** (it has recorded a migration numbered above the
  highest one this image ships): the runner refuses to start, names the version that
  migrated it (from `app_version_history`) and the automatic backup taken just before
  that upgrade. See "Upgrades and downgrades" below.

## Adding a migration

1. Copy `template.sql` to the next free number (204 onwards), e.g. `204_add_thing.sql`.
2. Write idempotent SQL (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`).
3. Never edit or delete a migration once it has merged, and never edit `baseline.sql`.
   `tools/ci/validate-migrations.sh` enforces both.
4. Follow expand/contract (below).

## Expand/contract: every migration must be safe under the previous release

A migration has to work with the code of the release **before** it, not just the code
it ships with. While a new image starts, while someone runs a channel behind `main`,
and after a rollback that keeps the data, the old code runs on the new schema. So a
schema change is split across releases:

- **Expand (this release):** only add. New tables, new nullable columns or columns with
  a default, new indexes, new settings rows. Old code ignores them.
- **Migrate (same or next release):** the new code writes both the old and the new shape,
  or backfills the new one.
- **Contract (a later release, once nothing reads the old shape):** drop the old column,
  table or setting.

Not allowed in one step: dropping or renaming a column or table that the previous
release reads, making a column `NOT NULL` that the previous release doesn't write,
changing a column's type in a way old code can't read, or changing what an existing
value means. A rename is three releases: add the new column and write both, read the
new one, then drop the old one.

This is what lets the guard below be strict only about *unknown* migrations: within the
expand/contract rule, the release before is always safe to run.

## Upgrades and downgrades (PLX-366)

`run-unified-migrations.js` also:

- **Records versions.** After every start it adds a row to `app_version_history`
  (`APP_VERSION`, `GIT_SHA`, newest migration, and the backup taken, if any) when one of
  those changed.
- **Backs up before migrating.** When `DB_BACKUP_DIR` is set and there are pending
  migrations on a non-empty database, it writes `pg_dump --format=custom` there first,
  keeps the newest `DB_BACKUP_KEEP` (default 3), and refuses to migrate if the dump
  fails (`DB_BACKUP_BEFORE_MIGRATE=false` skips it). Only the single app image sets
  `DB_BACKUP_DIR` (`/backups`); the maintainer's prod deploy takes its own dumps.
- **Refuses downgrades.** "Newer" is decided by migration number, not version string:
  `edge`/`nightly`/`dev` don't compare, and a release with no new migration is safe to
  go back from. Legacy names below the baseline never trip it.
  `ALLOW_DATABASE_DOWNGRADE=true` overrides it with a warning.

## Checks

- `tools/ci/validate-migrations.sh`: numbering, no edits to applied migrations or
  the baseline, idempotency of new files.
- `tools/db/check-migration-baseline.sh <admin-db-url>`: builds one database the old
  way (every pre-squash migration, then the newer ones) and one from the baseline, and
  fails if their schema or default rows differ. Runs in CI's Integration Tests job.
- `tools/db/generate-migration-baseline.sh <db-url>`: how `baseline.sql` was made.

```bash
npm run migrate:status   # list applied migrations
npm run migrate          # apply pending ones
```
