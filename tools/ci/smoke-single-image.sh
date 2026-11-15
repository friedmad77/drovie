#!/usr/bin/env bash
# Boot the single app image (root Dockerfile) against an EMPTY Postgres 17 and
# check that a fresh install comes up: every migration applies, /health answers,
# the web app and its deep links are served under the base path, and the API
# reports an unclaimed install. (PLX-215)
#
#   tools/ci/smoke-single-image.sh <image> [base-path]
#
#   tools/ci/smoke-single-image.sh plex-request-app:ci
#   tools/ci/smoke-single-image.sh plex-request-app:ci-plex /plex
#
# Uses host networking so it needs no compose file; picks ports that do not
# clash with a local dev stack. Containers are removed on exit.
set -euo pipefail

IMAGE="${1:?usage: $0 <image> [base-path]}"
BASE="${2:-}"
BASE="${BASE%/}"                      # '' for root, '/plex' for a sub-path
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
PG_PORT="${PG_PORT:-55432}"
APP_PORT="${APP_PORT:-3101}"
BOOT_TIMEOUT="${BOOT_TIMEOUT:-180}"
SUFFIX="$$"
PG_NAME="smoke-pg-$SUFFIX"
APP_NAME="smoke-app-$SUFFIX"
URL="http://127.0.0.1:$APP_PORT"

cleanup() { docker rm -f "$APP_NAME" "$PG_NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
  echo "❌ $*"
  echo "---- app logs (last 80 lines) ----"
  docker logs --tail 80 "$APP_NAME" 2>&1 || true
  exit 1
}

echo "▶ Postgres ($PG_IMAGE) on :$PG_PORT"
docker run -d --name "$PG_NAME" --network host \
  -e POSTGRES_USER=smoke -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=smoke \
  -e PGPORT="$PG_PORT" "$PG_IMAGE" >/dev/null
# Probe over TCP, not the socket: on first boot the entrypoint runs initdb
# against a temporary socket-only server and then restarts it, so a socket
# probe can pass during init and the server is briefly gone right after.
# The temporary server never listens on TCP, so a TCP answer is the real one.
pg_ready=false
for _ in $(seq 1 60); do
  if docker exec "$PG_NAME" pg_isready -q -h 127.0.0.1 -U smoke -p "$PG_PORT"; then
    pg_ready=true
    break
  fi
  sleep 1
done
$pg_ready || fail "Postgres did not become ready"

echo "▶ $IMAGE on :$APP_PORT (base '${BASE:-/}')"
docker run -d --name "$APP_NAME" --network host \
  -e PORT="$APP_PORT" \
  -e DATABASE_URL="postgresql://smoke:smoke@127.0.0.1:$PG_PORT/smoke" \
  -e JWT_SECRET="smoke-test-secret-$(date +%s)-not-for-production" \
  -e CORS_ORIGINS="$URL" \
  "$IMAGE" >/dev/null

deadline=$((SECONDS + BOOT_TIMEOUT))
until curl -sf "$URL/health" >/dev/null; do
  if ! docker ps -q --filter "name=^${APP_NAME}$" | grep -q .; then
    fail "container exited before /health answered"
  fi
  [ "$SECONDS" -lt "$deadline" ] || fail "/health not up within ${BOOT_TIMEOUT}s"
  sleep 2
done
# Read the logs into a variable first: piping a long log into `grep -q` lets grep
# exit early, and pipefail then reports the SIGPIPE'd writer as a failure.
app_logs=$(docker logs "$APP_NAME" 2>&1)
grep -qF "Migrations completed successfully" <<<"$app_logs" \
  || fail "migrations did not report success"
echo "✅ migrated an empty database and /health answers"

# expect <path> <status> [body-substring] [header-substring]
expect() {
  local path="$1" want="$2" body_has="${3:-}" header_has="${4:-}"
  local out status headers body
  out=$(mktemp)
  headers=$(curl -s -o "$out" -D - "$URL$path") || fail "request to $path failed"
  status=$(printf '%s' "$headers" | head -1 | awk '{print $2}')
  body=$(cat "$out"); rm -f "$out"
  [ "$status" = "$want" ] || fail "$path: expected $want, got $status"
  if [ -n "$body_has" ] && ! grep -qF -- "$body_has" <<<"$body"; then
    fail "$path: body is missing '$body_has'"
  fi
  if [ -n "$header_has" ] && ! grep -qiF -- "$header_has" <<<"$headers"; then
    fail "$path: headers are missing '$header_has'"
  fi
  echo "✅ $path → $status"
}

expect "$BASE/"                 200 '<div id="root">' 'cache-control: no-cache, no-store'
expect "$BASE/movie/1"          200 '<div id="root">'
expect "$BASE/version.json"     200 '"hash"'
expect "/api/setup/status"      200 '"claimed":false'
expect "$BASE/api/setup/status" 200 '"completed":false'
expect "/api/version"           200 '"name":"Drovie"'
expect "/api/does-not-exist"    404

# The entry script's hashed asset must resolve under the base path.
index_html=$(curl -s "$URL$BASE/")
asset=$(grep -o "src=\"$BASE/assets/[^\"]*\.js\"" <<<"$index_html" | sed -n '1s/^src="\(.*\)"$/\1/p')
[ -n "$asset" ] || fail "no $BASE/assets/*.js script in index.html"
expect "$asset" 200 '' 'immutable'

if [ -n "$BASE" ]; then
  expect "$BASE" 301 '' "location: $BASE/"
fi

echo "✅ single image smoke test passed (base '${BASE:-/}')"
