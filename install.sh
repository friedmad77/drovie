#!/bin/sh
# Drovie installer: makes a folder, fetches docker-compose.yml, starts Drovie
# and prints the address to open. Safe to run again: an existing install is
# updated (pull + up), its files and settings are left alone.
#
#   curl -fsSL https://raw.githubusercontent.com/friedmad77/drovie/main/install.sh | sh
#
# Options, as environment variables:
#   DROVIE_DIR   folder to install into (default: ./drovie)
#   DROVIE_PORT  host port for the web app (default: 3001)
#
# Prefer to see every step? The same thing by hand:
#   https://github.com/friedmad77/drovie/blob/main/docs/self-hosting/README.md
set -eu

REPO_RAW="${DROVIE_RAW_URL:-https://raw.githubusercontent.com/friedmad77/drovie/main}"
DIR="${DROVIE_DIR:-drovie}"
PORT="${DROVIE_PORT:-3001}"

say() { printf '%s\n' "$*"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || fail "Docker isn't installed. Get it from https://docs.docker.com/get-docker/ and run this again."
docker info >/dev/null 2>&1 || fail "Docker is installed but not running, or this user can't use it. Start Docker (or use sudo, or add yourself to the docker group) and run this again."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is missing (the 'docker compose' command). It ships with Docker Desktop and the docker-compose-plugin package."

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$2" "$1"
  else
    fail "Need curl or wget to download $1"
  fi
}

mkdir -p "$DIR"
cd "$DIR"

if [ -f docker-compose.yml ]; then
  say "Updating the existing install in $(pwd)"
  if [ -z "${DROVIE_PORT:-}" ] && [ -f .env ]; then
    saved=$(sed -n 's/^DROVIE_PORT=//p' .env | tail -n 1)
    [ -n "$saved" ] && PORT="$saved"
  fi
else
  say "Installing Drovie in $(pwd)"
  fetch "$REPO_RAW/docker-compose.yml" docker-compose.yml
  fetch "$REPO_RAW/.env.example" .env.example
  if [ "$PORT" != "3001" ] && [ ! -f .env ]; then
    printf 'DROVIE_PORT=%s\n' "$PORT" > .env
  fi
fi

docker compose pull --quiet || say "Couldn't download new images; starting with the ones already here."
docker compose up -d

say "Waiting for Drovie to start..."
i=0
until docker compose exec -T app curl -fsS http://localhost:3001/health >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 90 ]; then
    say "Drovie hasn't answered after three minutes. Check: docker compose logs app"
    exit 1
  fi
  sleep 2
done

host=""
if command -v hostname >/dev/null 2>&1; then
  host=$(hostname -I 2>/dev/null | awk '{print $1}') || host=""
fi
[ -n "$host" ] || host="localhost"

say ""
say "Drovie is running: http://$host:$PORT"
# A fresh install prints a one-time setup code once its database is ready;
# the first sign-in needs it to become the owner (PLX-396).
code=""
j=0
while [ -z "$code" ] && [ "$j" -lt 15 ]; do
  code=$(docker compose logs app 2>/dev/null | sed -n 's/.*Drovie setup code: \([A-Z0-9-]*\).*/\1/p' | tail -n 1) || code=""
  [ -n "$code" ] || { j=$((j + 1)); sleep 2; }
done
say "Sign in with the Plex account that owns your server. The first sign-in"
say "becomes the admin and opens the setup wizard."
if [ -n "$code" ]; then
  say "It asks for this setup code: $code"
else
  say "It asks for the setup code in the log: docker compose logs app | grep 'setup code'"
fi
say ""
say "Update later with: cd $(pwd) && docker compose pull && docker compose up -d"
