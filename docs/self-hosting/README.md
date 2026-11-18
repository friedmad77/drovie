# Self-hosting Drovie

Drovie runs as one container (the web app and API) next to Postgres. You need a
machine with Docker and Docker Compose that can reach your Plex Media Server,
and the Plex account that owns that server.

- [Quick start](#quick-start)
- [Optional: bundled Jackett](#optional-bundled-jackett)
- [Optional: NAS storage page](#optional-nas-storage-page)
- [Plex webhook (optional)](plex-webhook.md)
- [Radarr and Sonarr](radarr-sonarr.md)
- [Reverse proxy and HTTPS](reverse-proxy.md)
- [Upgrading](upgrading.md)
- [Backups and restore](backups.md)
- [Troubleshooting](troubleshooting.md)

## Quick start

One command does it all: it makes a `drovie` folder, downloads the compose
file, starts Drovie and prints the address to open.

```bash
curl -fsSL https://raw.githubusercontent.com/friedmad77/drovie/main/install.sh | sh
```

Running it again later updates the install. Set `DROVIE_DIR` or `DROVIE_PORT`
in front of `sh` to change the folder or the port.

Or by hand, which is all the script does:

1. Get the compose file:

   ```bash
   mkdir drovie && cd drovie
   curl -fsSLO https://raw.githubusercontent.com/friedmad77/drovie/main/docker-compose.yml
   ```

   There is nothing to fill in. The database password is generated on the
   first start and kept in a Docker volume. To change a setting such as the
   port, copy
   [`.env.example`](https://github.com/friedmad77/drovie/blob/main/.env.example)
   to `.env` next to the compose file and edit it.

2. Start it:

   ```bash
   docker compose up -d
   docker compose logs -f app   # wait for "Server running", then Ctrl-C
   ```

   `docker compose ps -a` lists a `secrets` container that has exited. That is
   expected: it writes the database password and stops.

3. Open `http://<this-machine>:3001` and **sign in with the Plex account that
   owns your server.** On a fresh install the first sign-in becomes the admin
   and opens the setup wizard. It asks for a one-time **setup code**, which
   the installer prints and the app writes to its log at startup
   (`docker compose logs app | grep 'setup code'`), so nobody who reaches the
   page before you can claim the server:

   - **Plex server**: pick your server from the list. Drovie checks it can
     reach it from the container.
   - **TMDB key**: a free API key from
     [themoviedb.org](https://www.themoviedb.org/settings/api), used for search
     and artwork.
   - **Public address**: the URL people use to open Drovie, used in email and
     push notification links.
   - **Email**: optional. SMTP or Resend, checked with a connection test.
   - **Downloads**: optional. Choose Radarr and Sonarr (recommended) or put.io
     (advanced), then connect them on the same cards as Settings › Downloads.
     Movies and TV can use different clients. See
     [Radarr and Sonarr](radarr-sonarr.md). Without one, requests are kept but
     nothing downloads.
   - **Extras**: optional. Plex library sync (on by default) and keys for OMDb
     (Rotten Tomatoes scores), Fanart.tv (logos and backgrounds), Trakt
     (curated lists), Anthropic (taste summaries) and Jackett (release search,
     which put.io also needs). Each card says what it adds and where to get a key.
     If the [bundled Jackett](#optional-bundled-jackett) is running, its card
     fills in the address and key for you. The NAS storage card needs your
     [media folder mounted](#optional-nas-storage-page) first.

   The address, email, downloads and extras steps can be skipped. Each skipped step
   leaves an orange dot on Settings until you set it up there.

   Once you finish, the wizard locks. Anyone else who signs in must have access
   to your Plex server.

## Optional: bundled Jackett

[Jackett](https://github.com/Jackett/Jackett) searches your torrent indexers.
Drovie uses it for the release search on movie and episode pages, and put.io
uses it to find downloads. The compose file can run it for you:

1. Turn it on, either per command or for good:

   ```bash
   docker compose --profile jackett up -d
   # or add COMPOSE_PROFILES=jackett to .env, then plain `docker compose up -d`
   ```

2. Open Jackett at `http://<this-machine>:9117` (change the port with
   `JACKETT_PORT`), add your indexers, and **set an admin password** at the
   bottom of the page if that port is reachable from outside your network.

3. In the setup wizard's Extras step, the Jackett card says
   **Bundled Jackett found** with its address and API key already filled in, and
   how many indexers it has. Tick it and save. Searches return nothing until at
   least one indexer is added.

Drovie reads Jackett's API key from its config volume, which is mounted
read-only into the app container. Already have a Jackett elsewhere? Leave the
profile off and enter its address and key in the wizard instead.

## Optional: NAS storage page

The NAS Storage page (in the menu) charts how much space your Movies and TV
folders use over time. It is off on a new install, because Drovie can only see
folders that are mounted into its container. Requests, Plex sync and downloads
don't need it.

1. **Running Drovie in a VM?** Mount your NAS share inside the VM first (NFS or
   SMB, usually in `/etc/fstab`) and confirm `ls` shows your Movies and TV
   folders from the VM's shell. Docker can only pass on what the VM can see.

2. In `docker-compose.yml`, uncomment the media line under the `app` service and
   point it at the folder that holds your Movies and TV folders:

   ```yaml
       volumes:
         - jackett-config:/jackett-config:ro
         - /srv/media:/media:ro
   ```

   Read-only (`:ro`) is enough. Drovie never writes there. In a VM, the left
   side is the VM's mount point.

3. `docker compose up -d` to recreate the app with the mount.

4. Turn on **NAS storage monitoring** in the wizard's Extras step, or later in
   **Settings → System → Storage**. The defaults are `/media/Movies` and `/media/TV`; change them if
   your folders are named differently. **Check folders** (in both places) confirms Drovie can
   see them, and saving in the wizard won't switch monitoring on until it can. The drive size
   is filled in from what the container reports, and is used to show free space.

To put Drovie on a domain with HTTPS, see [Reverse proxy and HTTPS](reverse-proxy.md).

## Optional: iPhone notifications

Browser notifications and the in-app inbox work on any server. Apple only
delivers notifications to the Drovie iPhone app from a server that holds
Drovie's Apple key, which a self-hosted server doesn't have. So the setup
wizard asks whether to send them through the **Drovie push relay** at
`push.drovie.app`, which passes them on to Apple. It's off until you say yes,
and you can change it later in **Settings › Notifications › Push**.

- The relay only sees a generic "You have a new notification". Titles, names
  and posters are encrypted on your server so only each phone can read them.
- It keeps an anonymous install ID and a daily send count per server, plus a
  salted hash of your server's IP address for rate limiting. No user names,
  titles or plain IP addresses.
- Your server only contacts it when it has a notification for an iPhone. It
  registers itself the first time, and never at startup.
- **Settings › System › Status** has a Push notifications row that says if the
  relay has switched your server off, can't be reached, or today's limit is
  used up.

## What you get

| | |
|---|---|
| Image | `ghcr.io/friedmad77/drovie`, for linux/amd64 and linux/arm64 |
| Tags | Channels `stable` (= `latest`, releases), `beta` (betas and releases), `nightly` (main branch, once a day, may be unstable), `edge` (main branch on every change, for testing); pinned `X.Y.Z`, `X.Y`, `nightly-<short>`, `sha-<short>`. See [Choosing a version](upgrading.md#choosing-a-version). |
| Port | `3001` (change the host side with `DROVIE_PORT`) |
| Data | Postgres in the `db-data` volume. The app container keeps no state. |
| Health check | `GET /health` |

## Settings

Everything about how Drovie behaves (Plex, API keys, indexer, email, push,
background jobs) is set in the setup wizard and then on the **Settings** page,
and saved in the database. An optional `.env` next to `docker-compose.yml`
holds container settings such as the port, plus a few optional API keys. See the comments in
[`.env.example`](../../.env.example) for each one.

An API key in `.env` (`OMDB_API_KEY`, `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET`)
is copied into Settings on first boot, before the wizard is finished. After
that, a value saved in Settings wins: editing `.env` won't change it, so change it
in Settings instead.

| Variable | Required | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | no | Password for the bundled database. When unset, one is generated on the first start and kept in the `secrets` volume. Installs made before that keep theirs here; don't change or remove it once set, because Postgres only reads it when the database is created. |
| `JWT_SECRET` | no | Signs login sessions. When unset, Drovie generates one on first boot and keeps it in the database. If you set it, use at least 32 random characters; changing it signs everyone out. |
| `DROVIE_VERSION` | no | Image tag: a channel (`stable`, `beta`, `nightly`, `edge`) or a pinned version. Default `latest` (same as `stable`). |
| `DROVIE_PORT` | no | Host port. Default `3001`. |
| `TZ` | no | Time zone for logs and scheduled jobs. Default `UTC`. |
| `BASE_PATH` | no | Serve the web app under a sub-path such as `/drovie`. Default `/`. See [Running under a sub-path](#running-under-a-sub-path). |
| `CORS_ORIGINS` | no | Only for other sites calling the API from a browser. The bundled web app does not need it. |
| `OMDB_API_KEY` | no | Rotten Tomatoes ratings. |
| `TRAKT_CLIENT_ID`, `TRAKT_CLIENT_SECRET` | no | Trakt lists. |
| `COMPOSE_PROFILES` | no | `jackett` runs the bundled Jackett. |
| `JACKETT_PORT` | no | Host port for Jackett's page. Default `9117`. |
| `PUID`, `PGID` | no | User and group the bundled Jackett runs as. Default `1000`. |

## Running under a sub-path

By default Drovie is served at the root of a host (`https://requests.example.com/`).
To serve it under a path such as `https://example.com/drovie/`, set `BASE_PATH`
in `.env` and restart. The published image works under any path; there is
nothing to rebuild:

```bash
BASE_PATH=/drovie
```

Then see the sub-path notes in
[Reverse proxy and HTTPS](reverse-proxy.md#serving-under-a-sub-path).
