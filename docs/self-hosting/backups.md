# Backups and restore

Everything Drovie keeps is in Postgres: users, requests, settings (including
your Plex and TMDB configuration), and the generated login secret. The app
container holds no state, so backing up the database backs up Drovie.

The app also backs up the database by itself before an upgrade migrates it,
to the `backups` volume (newest 3 kept), so you can go back a version:
see [Upgrading](upgrading.md#automatic-backup-before-migrating). Those stay on
the same machine, so keep your own as well.

## Back up

```bash
cd drovie
docker compose exec -T db pg_dump -U drovie -d drovie -Fc > drovie-$(date +%F).dump
```

Run it from cron for regular backups, for example nightly at 03:00, keeping 14 days:

```cron
0 3 * * * cd /path/to/drovie && docker compose exec -T db pg_dump -U drovie -d drovie -Fc > backups/drovie-$(date +\%F).dump && find backups -name 'drovie-*.dump' -mtime +14 -delete
```

Copy the dumps somewhere other than the Docker host. If you have a `.env`,
keep a copy of it too: a dump restores fine without the database password,
but if you set `JWT_SECRET` there, a different value signs everyone out.

The dump contains your Plex token and API keys. Store it like a password.

## Restore

Into the same install (replaces all current data):

```bash
docker compose stop app
docker compose exec -T db dropdb -U drovie drovie
docker compose exec -T db createdb -U drovie drovie
docker compose exec -T db pg_restore -U drovie -d drovie --no-owner < drovie-YYYY-MM-DD.dump
docker compose up -d
```

Onto a new machine: download the compose file as in the
[quick start](README.md#quick-start), then run `docker compose up -d db`, restore as
above, and start the app with `docker compose up -d`. Don't sign in before
restoring: on an empty database the first sign-in claims a fresh install.

Restoring a dump from an older Drovie version is fine. The app runs any newer
migrations when it starts.
