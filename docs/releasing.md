# Releasing

How Drovie images are versioned and published. For which tag to run, see
[Upgrading → Choosing a version](self-hosting/upgrading.md#choosing-a-version).

## Image tags

Every image is published to `ghcr.io/friedmad77/drovie` for linux/amd64 and
linux/arm64 by `.github/workflows/publish-image.yml`. amd64 builds on
`ubuntu-24.04` and arm64 on `ubuntu-24.04-arm`, with no emulation; a failed
build is retried once before the run fails.

### Channels

There are four release channels, and each is an image tag that moves:

| Channel | Tag | Moves when | Also tagged |
|---|---|---|---|
| Stable | `stable` (and `latest`) | A release tag `vX.Y.Z` | `X.Y.Z`, `X.Y` |
| Beta | `beta` | Any release tag: `vX.Y.Z-beta.N` (or `-rc.N`), and every stable `vX.Y.Z` | `X.Y.Z-beta.N` |
| Nightly | `nightly` | Once a day (08:17 UTC, retried at 11:17 and 14:17 if GitHub skipped the first), if `main` has a newer commit that passed CI | `nightly-<short>` |
| Edge | `edge` | Every merge to `main`, once CI passes | `sha-<short>` |

A stable release moves `beta` as well, so the beta channel is never behind
stable. `latest` is the same as `stable`; it stays because every install made
before channels existed pulls it.

Edge is for testing Drovie itself: the maintainer's own server follows it, so
every merge is running somewhere within minutes. Nightly exists so that
self-hosters who want early changes get one image a day instead of one per
merge (PLX-382; until then `nightly` moved on every merge, which is what
`edge` does now). The nightly build takes the newest `main` commit whose CI
push run succeeded and, once published, moves the `nightly` git tag to it.
The next day's run skips when that tag is already the newest green commit,
and the in-app update check on the nightly channel compares against the tag,
so it never announces a merge no nightly image has yet. To put a fix out to
nightly sooner, run **Publish image** by hand from `main` with the channel
`nightly`.

Only a tag moves `stable`, `latest` or `beta`, so a merge to `main` never
changes what `docker compose pull` gives someone on the default setting.

### Pinned tags

| Tag | Built from | Moves when |
|---|---|---|
| `sha-<short>` | `main` (edge) | Never: one per commit, for pinning a specific edge build |
| `nightly-<short>` | `main` (nightly) | Never: one per nightly |
| `X.Y.Z`, `X.Y.Z-beta.N` | That release tag | Never |
| `X.Y` | Tag `vX.Y.Z` | Each new patch release in that line (prereleases don't move it) |

### What the image knows about itself

Each image carries the channel it was published for and its version, as
`DROVIE_CHANNEL` (`stable`, `beta`, `nightly`, `edge`; `dev` for a local build) and
`APP_VERSION` (`0.4.0`, `0.4.0-beta.1`, `nightly`, or `edge`). Edge builds
made before PLX-382 say `nightly`/`edge`: they were per-merge builds published
as nightly. Both come back
from `GET /api/version` as `channel` and `version`, next to the commit. A
stable image says `stable` even when it was pulled as `beta`.

The tagging rules live in one place, `tools/ci/release-channel.mjs`, with unit
tests beside it. A tag that isn't `vX.Y.Z` or `vX.Y.Z-<prerelease>` fails the
run rather than publish an image with a version clients can't read.

## Version numbers

Drovie uses [semantic versioning](https://semver.org). While it is pre-1.0:

- **Patch** (`0.3.0` → `0.3.1`): fixes only. Safe to pull without reading
  anything.
- **Minor** (`0.3.1` → `0.4.0`): anything that changes setup, settings, the
  compose file or `.env`, or removes a feature. These need release notes that
  say what to do.
- **`1.0.0`**: the first public release. After it, breaking changes need a new
  major version.

Database migrations are forward-only in every release (see
[Rolling back](self-hosting/upgrading.md#rolling-back)), so a release never
needs a manual migration step.

## When to cut a release

- Merges land on `main` and ship on the edge channel straight away, and on
  nightly the next morning.
- Cut a beta (`vX.Y.Z-beta.N`) when a batch is worth trying before everyone
  gets it: a new feature, or anything touching setup or migrations. Number
  betas from 1 for the version they lead up to, and cut them from `main`, so
  `beta` only ever moves forward.
- Cut a stable release when a batch is worth handing to people who run
  `stable`/`latest`: after it has run on beta (or nightly) for a while, or
  straight away for a fix stable users need.
- Don't hold a fix for a bigger batch. A patch release is cheap.

## Cutting a release

1. Check `main` is green: the last CI run and the last `Publish image` run on
   `main` both passed.
2. Pick the version from the rules above.
3. Tag the newest `main` commit whose CI passed (not necessarily `main`'s
   tip, which may still be building) and push only the tag.

   ```bash
   git fetch origin --tags
   SHA=$(gh run list --workflow ci.yml --branch main --event push --status success --limit 1 --json headSha -q '.[0].headSha')
   git tag -a v0.4.0 -m "Drovie v0.4.0" "$SHA"          # stable
   # or: git tag -a v0.4.0-beta.1 -m "Drovie v0.4.0-beta.1" "$SHA"   # beta
   git push origin refs/tags/v0.4.0
   ```

4. Create a GitHub release for the tag (tick **Set as a pre-release** for a
   beta). Lead with anything the person upgrading
   has to do (new `.env` values, compose changes, settings that moved), then
   list the changes.
5. When the `Publish image` run for the tag finishes (a few minutes: each
   platform builds natively on its own runner, then a merge job tags the
   multi-arch manifest), check that
   the channel tags point at the new image (`X.Y.Z`, `X.Y`, `latest`,
   `stable` and `beta` for a stable release; `X.Y.Z-beta.N` and `beta` for a
   beta). The run's summary lists them:

   ```bash
   docker buildx imagetools inspect ghcr.io/friedmad77/drovie:0.4.0
   docker buildx imagetools inspect ghcr.io/friedmad77/drovie:stable
   ```

   The digests should match.

## Fixing a bad release

Don't move or delete a published tag: people may already be running it. Fix
forward with a patch release. If a release is unsafe to run, say so at the top
of its GitHub release notes and publish the patch as soon as possible.
