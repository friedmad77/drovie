#!/usr/bin/env bash
# Fails when the tree carries a private identifier: the maintainer's hostnames, home-directory
# paths, LAN addresses, personal accounts or private Linear links (PLX-369).
#
#   tools/ci/check-identifiers.sh [<dir>]     # default: the repo root
#
# This repository is going public. Until PLX-369 its content arrived through a snapshot script in
# the private ops repo that scrubbed these and refused to publish if any were left; development now
# happens here, so the same check runs on every PR instead. Fix a hit by rewriting it generically
# (`<production-server>`, `/path/to/...`, `PLX-123` with no link), not by widening the allowlist.
#
# Allowed, and only in these forms:
#   - this repository and its siblings under github.com/friedmad77 (URLs, ghcr.io images,
#     raw.githubusercontent.com installers), and the bare owner/repo the update check asks the
#     GitHub API about ('friedmad77/drovie' quoted, or after /repos/; PLX-367)
#   - Lowcontrast's published contact addresses in docs/legal/ (PLX-246)
set -euo pipefail

dir=${1:-$(git rev-parse --show-toplevel)}
IDENTIFIERS='friedmad|lowcontrast|192\.168\.4\.|/Users/dave|linear\.app/lowcontrast|homeserver\.local'

if leftovers=$(grep -rInE "$IDENTIFIERS" "$dir" --exclude-dir=.git --exclude-dir=node_modules \
    --exclude=package-lock.json --exclude=check-identifiers.sh \
  | sed -E -e 's#(github\.com|ghcr\.io|raw\.githubusercontent\.com)/friedmad77/(PlexDrop(-Server)?|drovie(-downloader)?)##g' \
           -e "s#(['\"]|/repos/)friedmad77/drovie\b##g" \
           -e '\#/docs/legal/[a-z-]+\.md:#s#(privacy|legal)@lowcontrast\.com##g' \
  | grep -E "$IDENTIFIERS"); then
  echo "Private identifiers found (see tools/ci/check-identifiers.sh for what is allowed):" >&2
  echo "$leftovers" >&2
  exit 1
fi
echo "No private identifiers."
