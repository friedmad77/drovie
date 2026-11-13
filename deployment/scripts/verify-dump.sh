#!/usr/bin/env bash
# Usage: verify-dump.sh <file.sql.gz>
# Exits 1 unless <file> is a complete gzip stream of at least 200 bytes. A
# pg_dump that dies mid-stream leaves a truncated file that the old size check
# alone accepted; it would then become the rollback snapshot and rotation would
# delete an older good dump to make room for it.
set -euo pipefail

file="$1"
size=$(wc -c < "$file" | tr -d ' ')

if [ "$size" -lt 200 ]; then
  echo "ERROR: dump looks empty ($size bytes): $file" >&2
  exit 1
fi
if ! gzip -t "$file" 2>/dev/null; then
  echo "ERROR: dump is not a complete gzip stream (truncated?): $file" >&2
  exit 1
fi
echo "dump ok: $file ($size bytes)"
