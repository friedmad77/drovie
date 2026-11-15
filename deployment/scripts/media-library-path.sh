#!/usr/bin/env bash
# Usage: export MEDIA_LIBRARY_PATH="$(deployment/scripts/media-library-path.sh <placeholder_dir>)"
#
# Prints the host folder to mount at /media in the prod backend
# (docker-compose.prod.yml reads MEDIA_LIBRARY_PATH). Normally that's the NAS
# share, /Volumes/MediaLibrary. When the share isn't mounted, Docker Desktop
# refuses to create the container at all ("error while creating mount source
# path ... permission denied"), which took the whole site down on 2026-11-14.
# So in that case this prints an empty placeholder folder instead: the app
# starts, and only the Storage page (the one reader of /media) comes up empty
# until the share is back and the backend is recreated.
#
# Emits a GitHub Actions ::warning:: on stderr when it falls back.
set -euo pipefail

share="${MEDIA_LIBRARY_SOURCE:-/Volumes/MediaLibrary}"
placeholder="${1:?usage: media-library-path.sh <placeholder_dir>}"

if [ -d "$share" ]; then
  echo "$share"
else
  mkdir -p "$placeholder"
  echo "::warning title=Media share not mounted::$share is missing, so the backend starts with an empty /media. Storage stats are unavailable until the share is reconnected and the deploy is re-run." >&2
  echo "$placeholder"
fi
