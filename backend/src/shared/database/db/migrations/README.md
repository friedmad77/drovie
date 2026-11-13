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

## Adding a migration

1. Copy `template.sql` to the next free number (204 onwards), e.g. `204_add_thing.sql`.
2. Write idempotent SQL (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`).
3. Never edit or delete a migration once it has merged, and never edit `baseline.sql`.
   `tools/ci/validate-migrations.sh` enforces both.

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
