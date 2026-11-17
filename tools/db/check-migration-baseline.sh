#!/bin/bash
# Proves the migration baseline builds the same database as the old path:
# every migration from before the squash, run in order, plus every migration
# added since. Both databases are built from empty and compared with
# tools/db/compare-databases.cjs (schema and default rows).
#
# The old path is read from git at PRE_SQUASH_COMMIT, the last commit that had
# the individual migrations. Where that commit doesn't exist (the public repo,
# which starts after the squash) the check is skipped.
#
# Usage: tools/db/check-migration-baseline.sh <admin-database-url>
#   The URL's user must be able to CREATE DATABASE. Needs psql and git.

set -euo pipefail

PRE_SQUASH_COMMIT=f13126924e0f0e98bab4191a2a1b981db111d568
ADMIN_URL="${1:?usage: $0 <admin-database-url>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! git cat-file -e "${PRE_SQUASH_COMMIT}^{commit}" 2>/dev/null; then
  git fetch --quiet --depth=1 origin "$PRE_SQUASH_COMMIT" 2>/dev/null || true
fi
if ! git cat-file -e "${PRE_SQUASH_COMMIT}^{commit}" 2>/dev/null; then
  echo "⏭️  Pre-squash commit ${PRE_SQUASH_COMMIT:0:7} is not in this repository; skipping."
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The old runner and every migration it knew about, then the migrations added since.
git archive "$PRE_SQUASH_COMMIT" backend/run-unified-migrations.js \
  backend/src/shared/database/db/legacy-migrations \
  backend/src/shared/database/db/migrations | tar -x -C "$work"
old_migrations="$work/backend/src/shared/database/db/migrations"
for f in backend/src/shared/database/db/migrations/[0-9]*.sql; do
  [ -e "$f" ] || continue
  [ -e "$old_migrations/$(basename "$f")" ] && { echo "❌ $(basename "$f") already existed before the squash"; exit 1; }
  cp "$f" "$old_migrations/"
done

db_url() { # replace the database name in ADMIN_URL
  node -e 'const u = new URL(process.argv[1]); u.pathname = "/" + process.argv[2]; console.log(u.toString())' "$ADMIN_URL" "$1"
}
OLD_DB=baseline_check_old NEW_DB=baseline_check_new
for db in $OLD_DB $NEW_DB; do
  psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db"
done
trap 'rm -rf "$work"; for db in $OLD_DB $NEW_DB; do psql "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS $db" || true; done' EXIT

export NODE_PATH="$ROOT/backend/node_modules"
echo "🔧 Old path: every migration in order"
DATABASE_URL=$(db_url $OLD_DB) node "$work/backend/run-unified-migrations.js" > "$work/old.log" 2>&1 \
  || { tail -20 "$work/old.log"; exit 1; }
echo "🔧 New path: baseline, then newer migrations"
DATABASE_URL=$(db_url $NEW_DB) node backend/run-unified-migrations.js > "$work/new.log" 2>&1 \
  || { tail -20 "$work/new.log"; exit 1; }

# Only the current runner records which version ran (PLX-366); the old one
# predates app_version_history. Drop that one row so the paths compare equal.
psql "$(db_url $NEW_DB)" -qc "TRUNCATE app_version_history RESTART IDENTITY"

node tools/db/compare-databases.cjs "$(db_url $OLD_DB)" "$(db_url $NEW_DB)"
