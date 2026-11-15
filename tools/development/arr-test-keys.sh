#!/usr/bin/env bash
# Prints the API keys of the test Radarr and Sonarr from
# deployment/docker/docker-compose.arr-test.yml, and adds /movies and /tv as
# their root folders so Drovie's settings pickers have something to show.
# Safe to run more than once.
set -euo pipefail

setup() {
  local name=$1 container=$2 port=$3 folder=$4 key=""
  for _ in $(seq 1 60); do
    key=$(docker exec "$container" sh -c "grep -o '<ApiKey>[^<]*' /config/config.xml 2>/dev/null | cut -d'>' -f2" || true)
    if [ -n "$key" ] && curl -fsS -o /dev/null -H "X-Api-Key: $key" "http://localhost:$port/api/v3/system/status" 2>/dev/null; then
      break
    fi
    key=""
    sleep 2
  done
  if [ -z "$key" ]; then
    echo "$name isn't answering on http://localhost:$port yet. Is the compose stack up?" >&2
    return 1
  fi
  if ! curl -fsS -H "X-Api-Key: $key" "http://localhost:$port/api/v3/rootfolder" | grep -q "\"path\": *\"$folder\""; then
    # The named volume starts out owned by root; the app runs as abc.
    docker exec "$container" chown abc:abc "$folder"
    curl -fsS -o /dev/null -X POST -H "X-Api-Key: $key" -H 'Content-Type: application/json' \
      "http://localhost:$port/api/v3/rootfolder" -d "{\"path\":\"$folder\"}"
  fi
  printf '%-7s http://localhost:%s  API key %s  root folder %s\n' "$name" "$port" "$key" "$folder"
}

setup Radarr drovie-radarr-test 7878 /movies
setup Sonarr drovie-sonarr-test 8989 /tv
