# Releasing

How Drovie images are versioned and published. For which tag to run, see
[Upgrading → Choosing a version](self-hosting/upgrading.md#choosing-a-version).

## Image tags

Every image is published to `ghcr.io/friedmad77/drovie` for linux/amd64 and
linux/arm64 by `.github/workflows/publish-image.yml`. amd64 builds on
`ubuntu-24.04` and arm64 on `ubuntu-24.04-arm`, with no emulation; a failed
build is retried once before the run fails.

| Tag | Built from | Moves when |
|---|---|---|
| `edge` | `main` | Every merge to `main` |
| `sha-<short>` | `main` | Never: one per commit, for pinning a specific build |
| `X.Y.Z` | Tag `vX.Y.Z` | Never |
| `X.Y` | Tag `vX.Y.Z` | Each new patch release in that line |
| `latest` | Tag `vX.Y.Z` | Each new release that isn't a prerelease |

`latest` only moves on a version tag, so a merge to `main` never changes what
`docker compose pull` gives someone on the default setting. A prerelease tag
such as `v0.2.0-rc.1` publishes `0.2.0-rc.1` but leaves `latest` and `0.2`
alone.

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

- Merges land on `main` and ship as `edge` straight away.
- Cut a release when a batch is worth handing to people who run `latest`: after
  a feature lands and has run on `edge` for a while, or straight away for a
  fix that `latest` users need.
- Don't hold a fix for a bigger batch. A patch release is cheap.

## Cutting a release

1. Check `main` is green: the last CI run and the last `Publish image` run on
   `main` both passed.
2. Pick the version from the rules above.
3. Tag `main` and push the tag:

   ```bash
   git checkout main && git pull
   git tag -a v0.4.0 -m "v0.4.0"
   git push origin v0.4.0
   ```

4. Create a GitHub release for the tag. Lead with anything the person upgrading
   has to do (new `.env` values, compose changes, settings that moved), then
   list the changes.
5. When the `Publish image` run for the tag finishes (a few minutes: each
   platform builds natively on its own runner, then a merge job tags the
   multi-arch manifest), check that
   `X.Y.Z`, `X.Y` and `latest` all point at the new image:

   ```bash
   docker buildx imagetools inspect ghcr.io/friedmad77/drovie:0.4.0
   docker buildx imagetools inspect ghcr.io/friedmad77/drovie:latest
   ```

   The digests should match.

## Fixing a bad release

Don't move or delete a published tag: people may already be running it. Fix
forward with a patch release. If a release is unsafe to run, say so at the top
of its GitHub release notes and publish the patch as soon as possible.
