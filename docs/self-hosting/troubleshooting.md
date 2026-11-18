# Troubleshooting

Start with the logs:

```bash
docker compose logs --tail 200 app
docker compose ps        # both containers should be "healthy"
curl -s http://localhost:3001/health
```

## The app keeps restarting

- **`JWT_SECRET must be at least 32 characters long`**: either remove
  `JWT_SECRET` from `.env` (Drovie then generates one) or set a longer value.
- **`Migrations failed!`**: the line above names the migration and the SQL
  error. Nothing was changed. Open an issue with that output.
- **`Waiting for database...` forever**: the `db` container isn't healthy.
  Check `docker compose logs secrets db`. If you added, changed or removed
  `POSTGRES_PASSWORD` in `.env` after the first start, Postgres still has the
  old one: it is only applied when the database is created. Put the old value
  back.

## I can't sign in

- **"This server is new and has no owner yet"**: expected on a fresh install.
  Enter the setup code from the server log
  (`docker compose logs app | grep 'setup code'`) and sign in with the Plex
  account that **owns** your Plex server. That account becomes the admin. The
  code is printed again on every restart until the server has an owner.
- **Someone else claimed the install first**: only the first sign-in with the
  setup code claims a fresh install. If the wrong account got there first, stop the app,
  delete the database volume (`docker compose down -v`, which erases all data),
  and start again.
- **A user is told they don't have access**: they must have access to the Plex
  server chosen in the wizard (share a library with them in Plex), and sign in
  with that Plex account.

## The setup wizard can't reach my Plex server

The wizard checks the server from inside the Drovie container, not from your
browser. `localhost` inside the container is the container itself.

- If Plex runs on the same machine, Drovie usually reaches it through its LAN
  address (the wizard lists local addresses first).
- If Plex is in Docker on the same host, put both on a shared Docker network,
  or use the host's LAN IP.
- Firewalls must allow the Drovie host to reach Plex on port 32400.

## Live progress doesn't update

Request progress and new-on-Plex updates arrive over a long-lived stream at
`/api/sse/events`. If they only appear after a page reload, a proxy is
buffering or cutting that stream. See [Reverse proxy and HTTPS](reverse-proxy.md):
SSE must be unbuffered and uncached, and on Cloudflare HTTP/3 must be off.

## Trailers don't play in the iOS or tvOS app

The apps play YouTube trailers natively. The server gets the stream with
[yt-dlp](https://github.com/yt-dlp/yt-dlp), which is bundled in the image, and
a trailer that can't be fetched shows as "Video not available". Two usual causes:

- **An older image.** YouTube changes often, and each image carries the yt-dlp
  that was current when it was built. Pull the latest Drovie image (see
  [Upgrading](upgrading.md)).
- **YouTube is blocking the server.** YouTube sometimes asks servers on cloud or
  datacenter IP addresses to sign in to prove they aren't bots. Home
  connections are rarely affected. The app logs show the yt-dlp error.

Trailers on the web use YouTube's own player and aren't affected.

## Links in emails point to the wrong address

Set the public address in **Settings → Email notifications** (the app URL
field) to the URL people actually use, such as `https://requests.example.com`.

## Reporting a problem

Open an issue at https://github.com/friedmad77/drovie/issues with the Drovie
version (`DROVIE_VERSION`, or `docker compose images app`), what you did, and
the relevant log lines. Remove tokens and passwords from logs first.
