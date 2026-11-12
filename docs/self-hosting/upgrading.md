# Upgrading

```bash
cd drovie
docker compose exec -T db pg_dump -U drovie -d drovie -Fc > drovie-$(date +%F).dump   # backup first
docker compose pull
docker compose up -d
docker compose logs -f app   # watch the migrations, then Ctrl-C
```

Database migrations run automatically every time the app starts. Each one runs
in a transaction, so a failed migration leaves the database as it was and the
app refuses to start (the logs say which migration failed).

## Choosing a version

`DROVIE_VERSION` in `.env` picks the image tag:

- `latest`: the newest release. `docker compose pull` moves you to it.
- `0.3` or `0.3.1`: stay on a release line or an exact version until you
  change it.
- `edge`: built from the main branch on every change. Expect rough edges.

While Drovie is pre-1.0, a patch release (`0.3.0` → `0.3.1`) only fixes
things. A minor release (`0.3.1` → `0.4.0`) can change setup, settings or the
compose file, so read its release notes before you pull it. See
[Releasing](../releasing.md) for how versions are chosen.

## Rolling back

Migrations only move forward, so an older image may not run against a database
a newer one has migrated. To go back, restore the backup you took before
upgrading, then pin the old version:

```bash
# in .env: DROVIE_VERSION=<previous version>
docker compose stop app
docker compose exec -T db dropdb -U drovie drovie
docker compose exec -T db createdb -U drovie drovie
docker compose exec -T db pg_restore -U drovie -d drovie --no-owner < drovie-YYYY-MM-DD.dump
docker compose up -d
```

## Postgres major versions

The compose file uses `postgres:17-alpine`. Postgres can't open a data directory
from a different major version, so never change that tag on an existing
install without migrating the data: take a `pg_dump` as above, start the new
version on a fresh volume, and restore into it ([Backups and restore](backups.md)).
