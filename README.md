<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/static/images/logos/drovie-wordmark.svg">
    <img alt="Drovie" src="public/static/images/logos/drovie-wordmark-light.svg" width="260">
  </picture>
</p>

<p align="center"><strong>The request app for your Plex.</strong><br>
Everyone who shares your server can find something to watch, ask for what's missing, and follow it until it's ready to play, on the web and on iPhone.</p>

<p align="center">
  <a href="https://github.com/friedmad77/drovie/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/friedmad77/drovie/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-orange"></a>
  <a href="https://github.com/friedmad77/drovie/pkgs/container/drovie"><img alt="Docker image: amd64 and arm64" src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-blue"></a>
</p>

<p align="center"><img alt="Drovie's home page: your requests, and what was just added to Plex" src="docs/images/readme/hero.jpg" width="820"></p>

## Up in two minutes

You need a machine with Docker that can reach your Plex Media Server, and the Plex account that owns it. Then run:

```bash
curl -fsSL https://raw.githubusercontent.com/friedmad77/drovie/main/install.sh | sh
```

It makes a `drovie` folder, starts Drovie and Postgres, and prints the address to open. There is nothing to fill in first. Sign in with Plex and the setup code the installer prints: the first sign-in becomes the admin and opens a setup wizard, which asks for a free TMDB key and finds your Plex server.

Prefer to see every step, or put it behind a reverse proxy? The [self-hosting guide](docs/self-hosting/README.md) covers the by-hand install, upgrades, backups and troubleshooting. To update later, run the same command again.

## What you get

| For the household | For whoever runs the server |
|---|---|
| Browse what's trending, what's on Plex and picks based on what you watch | Approve each request, or let trusted people's requests go straight through, with separate switches for movies and TV |
| Request a film, a whole show, or just a few episodes | Send movies to Radarr and shows to Sonarr, or use put.io with Drovie Downloader, chosen per media type |
| Follow each request live: downloading, copied into the library, ready on Plex | Sign-in with Plex, so only people with access to your server get in |
| Get told when it's actually on Plex, by email or browser push, not just when it's approved | A setup wizard on first sign-in, and settings you can come back to later |
| Press play and stream from your Plex without leaving the app, picking up where you left off | Nothing leaves your server: no account with us and no telemetry by default |
| A watchlist, cast and crew pages, and Plex collections | Choose whether Play streams in the browser or opens Plex Web |

<details>
<summary><strong>Screenshots</strong></summary>

<p><img alt="For You: a taste headline and genres drawn from what you watch, then picks seeded from titles you liked" src="docs/images/readme/discover.jpg"></p>
<p><img alt="A movie page: a full-width hero with ratings, Play when it's on Plex, then the cast" src="docs/images/readme/detail.jpg"></p>
<p><img alt="Drovie for Plex on iPhone: Discover, a movie on Plex, a movie to request, and a show page" src="docs/images/readme/app.jpg"></p>
<p><img alt="Drovie for Plex on iPhone: your requests, and a taste portrait built from what you watch" src="docs/images/readme/app-requests-taste.jpg" width="500"></p>
<p><img alt="A walk through Drovie for Plex on iPhone: flipping the Discover carousel, opening a movie and a show, and the Requests tab" src="docs/images/readme/walkthrough.gif" width="300"></p>

</details>

## The app

**Drovie for Plex** is the iPhone app for your Drovie server. Point it at your server's address and sign in with Plex: discover, request, follow progress, and play what's already on Plex. Playback streams straight from your Plex server inside the app, so there's no switching over to Plex, and your progress syncs back to Plex. It's in beta on [TestFlight](https://testflight.apple.com/join/6DvgzVx9) now, and free. An Apple TV app is in development.

## Works with

- **Plex Media Server**: sign-in, library availability, recently added, collections, and in-app playback
- **Radarr** and **Sonarr**: one of each, for movies and TV
- **put.io** with [Drovie Downloader](https://github.com/friedmad77/drovie-downloader), which copies finished downloads into your library and reports progress back
- **Jackett**, for searching indexers when using put.io
- **TMDB** for search and artwork (the only key you need), plus optional OMDb (Rotten Tomatoes scores), Fanart.tv and Trakt

Runs with Docker on Linux, macOS or Windows, on Intel or ARM. It's light: the app image is about 125 MB, and a fresh install idles at about 110 MB of memory (the app about 80 MB, Postgres about 35 MB), measured by CI on every pull request.

## Not yet

- **Jellyfin and Emby.** Drovie is built around Plex: sign-in, availability and playback all come from your Plex server.
- **Music, books and other media.** Movies and TV only.

## FAQ

<details>
<summary><strong>Is it free?</strong></summary>

Yes. The server is open source under the AGPL-3.0, and the iPhone beta is free on TestFlight.
</details>

<details>
<summary><strong>Does it download things by itself?</strong></summary>

No. Drovie takes the requests and follows them. Downloading is done by Radarr and Sonarr, or by put.io with Drovie Downloader. Without one, requests are kept and nothing downloads.
</details>

<details>
<summary><strong>Do I need Plex Pass?</strong></summary>

No. Drovie needs a Plex Media Server and the Plex account that owns it.
</details>

<details>
<summary><strong>Can anyone see my server or my library?</strong></summary>

No. Each Drovie server is run by its own owner. Lowcontrast LLC doesn't operate self-hosted servers or have access to them. See the [privacy policy](docs/legal/privacy.md).
</details>

<details>
<summary><strong>Can I try new versions early?</strong></summary>

Yes. Drovie ships on four channels: **stable** (the default, releases only), **beta** (betas of the next release, plus every release), **nightly** (at most one build a day of the main branch, may be rough) and **edge** (every change, minutes after it's merged; for testing Drovie itself). Most servers should stay on stable. Pick one with `DROVIE_VERSION` in `.env` (`stable`, `beta`, `nightly` or `edge`), or pin an exact version such as `0.4.1`. See [Choosing a version](docs/self-hosting/upgrading.md#choosing-a-version).
</details>

<details>
<summary><strong>How do requests move along?</strong></summary>

A request starts as **pending** (waiting for approval) or **wanted** (approved and queued), becomes **acquiring** while it downloads, and **available** once the file has been acquired. Drovie then watches Plex and notifies the requester when Plex has the item ready to play. A request can also be **rejected**.
</details>

## Contributing

Contributions are welcome. [CONTRIBUTING.md](.github/CONTRIBUTING.md) covers local development, the checks to run and how to open a pull request; the [docs](docs/) folder has the architecture, API and testing guides. To report a security problem, follow [SECURITY.md](.github/SECURITY.md) instead of opening an issue.

## Privacy, terms and credits

[Privacy Policy](docs/legal/privacy.md) · [Terms of Use](docs/legal/terms.md) · [Credits and attributions](docs/legal/attributions.md)

A running server shows the same pages, without sign-in, at `/legal/privacy`, `/legal/terms` and `/legal/attributions`.

## License

Copyright © Lowcontrast LLC. Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). If you run a modified version as a network service, the AGPL requires you to offer your users its source code.

Drovie is not affiliated with or endorsed by Plex, Inc.
