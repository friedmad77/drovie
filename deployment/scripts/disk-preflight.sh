#!/usr/bin/env bash
# Usage: disk-preflight.sh <path> <min_free_gb>
# Exits 1 when the volume holding <path> has less than <min_free_gb> GB
# available, so the deploy stops before building anything. Prints the free
# space either way. The home server's disk once filled mid-deploy and took
# Docker Desktop (and every container on the host) down with it.
set -euo pipefail

path="$1"
min_gb="$2"

# POSIX df: line 2 is "<fs> <1k-blocks> <used> <avail> <capacity> <mount>".
read -r avail_kb mount < <(df -Pk "$path" | awk 'NR == 2 { print $4, $6 }')
free_gb=$(( avail_kb / 1024 / 1024 ))

echo "free: ${free_gb} GB on ${mount} (need ${min_gb})"
if [ "$free_gb" -lt "$min_gb" ]; then
  echo "ERROR: only ${free_gb} GB free on ${mount}, need ${min_gb}" >&2
  exit 1
fi
