# Upgrading

```bash
cd drovie
docker compose pull
docker compose up -d
docker compose logs -f app   # watch the backup and migrations, then Ctrl-C
```

Database migrations run automatically every time the app starts. Each one runs
in a transaction, so a failed migration leaves the database as it was and the
app refuses to start (the logs say which migration failed).

## Automatic backup before migrating

When an upgrade brings new migrations, the app first writes a `pg_dump` of the
database to the `backups` volume, named after the version and the first new
migration, for example
`/backups/drovie-20261117T154204Z-0.9.0-before-226_add_thing.dump`. It keeps the
newest 3. A restart with nothing new to migrate takes no backup, and neither
does a fresh install.

If the backup can't be written (a full disk, or a Postgres server newer than
17), the app doesn't migrate and doesn't start, and the log says why. Fix the
cause, or set `DB_BACKUP_BEFORE_MIGRATE=false` in the app's environment to
upgrade without one. `DB_BACKUP_KEEP` changes how many are kept.

These are restore points for going back a version, not a backup plan: they
live on the same machine as the database. Keep your own copies too
([Backups and restore](backups.md)).

## Choosing a version

`DROVIE_VERSION` in `.env` picks the image tag. Set it to a channel to follow
it, or to a version to stay put:

| `DROVIE_VERSION` | What you get | `docker compose pull` moves you |
|---|---|---|
| `stable` or `latest` (default) | Releases | On each new release |
| `beta` | Betas of the next release, and every release | On each beta or release |
| `nightly` | The main branch, built once a day if anything changed. Expect rough edges | At most once a day |
| `edge` | The main branch, built on every change. Meant for testing Drovie itself: several updates a day, and now and then a broken one | On every change |
| `0.3` | One release line | On each patch release in that line |
| `0.3.1`, `0.4.0-beta.2` | One exact version | Never |
| `nightly-3d71842` | One exact nightly build | Never |
| `sha-3d71842` | One exact edge build | Never |

Stay on `stable` unless you want to try changes early. Before PLX-382
(November 2026) `nightly` was built on every change; that is `edge` now.

To switch channel, change `DROVIE_VERSION` and run the upgrade steps above.
Moving to a channel that runs ahead (stable → beta → nightly → edge) is always safe.
Moving back usually means the database is newer than that image knows: the
app then refuses to start and says so, without changing anything. Treat it as
a rollback (below), or stay put until the channel catches up.

### From Settings

**Settings › System › Updates** shows the version you run, and whether a newer
one is out on your channel (the server asks GitHub every six hours; turn
"Check for updates" off to stop it). Admins also see a dot on Settings and on
the server row in the side menu. When an update is out, the page shows the
command that installs it, with notes for Unraid, Portainer and Watchtower.

You can choose the channel or pin an exact version there too. Drovie only
records the choice: it has no access to Docker, so it can't replace its own
container. The page shows the `DROVIE_VERSION` line and the commands that
apply it.

To update without running the commands yourself, run something beside Drovie
that pulls new images: [Watchtower](https://containrrr.dev/watchtower/), or a
scheduled `docker compose pull && docker compose up -d`. Either one follows
whatever `DROVIE_VERSION` says, and the automatic backup above still runs
before any migration.

`GET /api/version` reports the version and channel you are running, for
example `curl -s http://localhost:3001/api/version`.

While Drovie is pre-1.0, a patch release (`0.3.0` → `0.3.1`) only fixes
things. A minor release (`0.3.1` → `0.4.0`) can change setup, settings or the
compose file, so read its release notes before you pull it. See
[Releasing](../releasing.md) for how versions are chosen.

## Rolling back

Migrations only move forward, so an older version can't run on a database a
newer one has migrated. If you start one anyway (say you pin an older
`DROVIE_VERSION`, or move from `nightly` or `edge` back to `stable`), it refuses to start
and the log says which version the database needs and which automatic backup
was taken just before that upgrade:

```
❌ This database has been upgraded by a newer version of Drovie than this one.

  This version:      0.8.0, which knows migrations up to 225_app_version_history
  Database needs:    0.9.0 or newer (it has 1 newer migration, up to 226_add_thing)
...
```

Nothing is changed when it refuses. Either set `DROVIE_VERSION` back to the
version it names, or restore that backup and stay on the older version
(anything changed since the upgrade is lost):

```bash
# in .env: DROVIE_VERSION=<previous version>
docker compose stop app
docker compose exec db dropdb -U drovie drovie
docker compose exec db createdb -U drovie drovie
docker compose exec db pg_restore -U drovie -d drovie --no-owner /backups/<file named in the log>
docker compose up -d
```

To restore a dump you took yourself instead, pipe it in:
`docker compose exec -T db pg_restore -U drovie -d drovie --no-owner < drovie-YYYY-MM-DD.dump`.

A release that added no migrations is never refused, since its database is
the same shape as the one before it.

`ALLOW_DATABASE_DOWNGRADE=true` starts an older version anyway. Only use it if
you know the newer migrations are harmless to the older code.

## Postgres major versions

The compose file uses `postgres:17-alpine`. Postgres can't open a data directory
from a different major version, so never change that tag on an existing
install without migrating the data: take a `pg_dump` as above, start the new
version on a fresh volume, and restore into it ([Backups and restore](backups.md)).
