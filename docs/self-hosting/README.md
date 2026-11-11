# Self-hosting Drovie

Drovie runs as one container (the web app and API) next to Postgres. You need a
machine with Docker and Docker Compose that can reach your Plex Media Server,
and the Plex account that owns that server.

- [Quick start](#quick-start)
- [Reverse proxy and HTTPS](reverse-proxy.md)
- [Upgrading](upgrading.md)
- [Backups and restore](backups.md)
- [Troubleshooting](troubleshooting.md)

## Quick start

1. Get the compose file and the settings template:

   ```bash
   mkdir drovie && cd drovie
   curl -fsSLO https://raw.githubusercontent.com/friedmad77/drovie/main/docker-compose.yml
   curl -fsSL  https://raw.githubusercontent.com/friedmad77/drovie/main/.env.example -o .env
   ```

2. Set a database password in `.env`:

   ```bash
   sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
   ```

   That is the only required value. Everything else in `.env` is optional.

3. Start it:

   ```bash
   docker compose up -d
   docker compose logs -f app   # wait for "Server running", then Ctrl-C
   ```

4. Open `http://<this-machine>:3001` and **sign in with the Plex account that
   owns your server.** On a fresh install the first sign-in becomes the admin
   and opens the setup wizard:

   - **Plex server**: pick your server from the list. Drovie checks it can
     reach it from the container.
   - **TMDB key**: a free API key from
     [themoviedb.org](https://www.themoviedb.org/settings/api), used for search
     and artwork.
   - **Public address**: the URL people use to open Drovie, used in email and
     push notification links.
   - **Email**: optional, configurable later in Settings.
   - **Extras**: optional. Plex library sync (on by default) and keys for OMDb
     (Rotten Tomatoes scores), Fanart.tv (logos and backgrounds), Trakt
     (curated lists), Anthropic (taste summaries), Jackett (release search) and
     put.io (downloads). Each card says what it adds and where to get a key.

   Once you finish, the wizard locks. Anyone else who signs in must have access
   to your Plex server.

To put Drovie on a domain with HTTPS, see [Reverse proxy and HTTPS](reverse-proxy.md).

## What you get

| | |
|---|---|
| Image | `ghcr.io/friedmad77/drovie`, for linux/amd64 and linux/arm64 |
| Tags | `latest` (newest release), `X.Y.Z` / `X.Y` (pinned), `edge` (main branch, may be unstable) |
| Port | `3001` (change the host side with `DROVIE_PORT`) |
| Data | Postgres in the `db-data` volume. The app container keeps no state. |
| Health check | `GET /health` |

## Settings

All settings live in `.env` next to `docker-compose.yml`. See the comments in
[`.env.example`](../../.env.example) for each one.

| Variable | Required | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | yes | Password for the bundled database. |
| `JWT_SECRET` | no | Signs login sessions. When unset, Drovie generates one on first boot and keeps it in the database. If you set it, use at least 32 random characters; changing it signs everyone out. |
| `DROVIE_VERSION` | no | Image tag. Default `latest`. |
| `DROVIE_PORT` | no | Host port. Default `3001`. |
| `TZ` | no | Time zone for logs and scheduled jobs. Default `UTC`. |
| `CORS_ORIGINS` | no | Only for other sites calling the API from a browser. The bundled web app does not need it. |
| `OMDB_API_KEY` | no | Rotten Tomatoes ratings. |
| `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET` | no | Trakt lists. |

## Running under a sub-path

The published image serves Drovie at the root of a host (`https://requests.example.com/`).
To serve it under a path such as `https://example.com/drovie/`, build the image
yourself with that base path, because the web app's paths are fixed at build time:

```bash
git clone https://github.com/friedmad77/drovie && cd drovie
docker build --build-arg VITE_BASE_PATH=/drovie/ -t drovie:subpath .
```

Then set `image: drovie:subpath` in `docker-compose.yml`, and see the sub-path
notes in [Reverse proxy and HTTPS](reverse-proxy.md#serving-under-a-sub-path).
