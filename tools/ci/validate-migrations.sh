#!/bin/bash

# Pre-deployment migration validation script
#
# Validates migration files against the unified migration runner
# (backend/run-unified-migrations.js) before deploying to production.
#
# Runs from anywhere; no database connection required.
#
# Usage:
#   npm run tools:validate                 # compare against origin/main
#   ./tools/ci/validate-migrations.sh main # compare against another base ref
#   ./tools/ci/validate-migrations.sh --strict main
#       Exit 2 instead of 0 when the git checks cannot run. Use wherever a
#       pass is taken as proof — CI, and anything gating a deploy — so that
#       "could not verify" is never mistaken for "verified clean".

set -uo pipefail

STRICT=0
ARGS=()
for arg in "$@"; do
    case "$arg" in
        --strict) STRICT=1 ;;
        *) ARGS+=("$arg") ;;
    esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATIONS_REL="backend/src/shared/database/db/migrations"
MIGRATIONS_DIR="$REPO_ROOT/$MIGRATIONS_REL"
# The squashed baseline (see tools/db/generate-migration-baseline.sh). It
# records every migration it replaces as an INSERT into pgmigrations.
BASELINE_REL="backend/src/shared/database/db/baseline.sql"
BASELINE="$REPO_ROOT/$BASELINE_REL"
BASELINE_NAMES=""
BASELINE_MAX=0
if [ -f "$BASELINE" ]; then
    BASELINE_NAMES=$(sed -n "s/^INSERT INTO public\.pgmigrations (name) VALUES ('\(.*\)');$/\1/p" "$BASELINE")
    last=$(echo "$BASELINE_NAMES" | grep -E '^[0-9]{3}_' | cut -c1-3 | sort -n | tail -1)
    [ -n "$last" ] && BASELINE_MAX=$((10#$last))
fi
BASE_REF="${ARGS[0]:-origin/main}"

# Migration numbers already duplicated before this check existed, with the
# number of files each legitimately has. These are applied in production and
# cannot be renamed. Grandfathering the COUNT rather than the number is what
# makes a *new* file reusing one of them still fail.
GRANDFATHERED_DUPES="080:2 091:2 107:2 158:2"

FAILURES=0
fail()  { echo "❌ $1"; FAILURES=$((FAILURES + 1)); }
warn()  { echo "⚠️  $1"; }
pass()  { echo "✅ $1"; }

echo "🔍 Pre-deployment Migration Validation"
echo "====================================="
echo

# ---------------------------------------------------------------------------
# 1. Migration directory
# ---------------------------------------------------------------------------
if [ ! -d "$MIGRATIONS_DIR" ]; then
    fail "Migration directory not found: $MIGRATIONS_REL"
    exit 1
fi

cd "$MIGRATIONS_DIR" || exit 1

# The runner discovers *.sql and skips anything starting with "template".
MIGRATION_FILES=()
while IFS= read -r f; do MIGRATION_FILES+=("$f"); done < <(
    ls -1 *.sql 2>/dev/null | grep -v '^template' | sort
)
echo "📁 Found ${#MIGRATION_FILES[@]} migration files in $MIGRATIONS_REL"
echo

# Expanding an empty array under `set -u` is fatal on bash 3.2, which is what
# #!/bin/bash resolves to on macOS. Guard before any "${MIGRATION_FILES[@]}".
if [ ${#MIGRATION_FILES[@]} -eq 0 ] && [ "$BASELINE_MAX" -eq 0 ]; then
    fail "No migration files found in $MIGRATIONS_REL, and no baseline"
    exit 1
fi
if [ "$BASELINE_MAX" -gt 0 ]; then
    pass "Baseline covers migrations up to $(printf '%03d' "$BASELINE_MAX")"
    echo
fi

# ---------------------------------------------------------------------------
# 2. Filename format — the runner sorts lexicographically by filename,
#    so a malformed name applies in the wrong order.
# ---------------------------------------------------------------------------
echo "📋 Checking filename format (###_description.sql)..."
BAD_NAMES=0
for file in ${MIGRATION_FILES[@]+"${MIGRATION_FILES[@]}"}; do
    if ! echo "$file" | grep -qE '^[0-9]{3}_[A-Za-z0-9_-]+\.sql$'; then
        fail "Malformed migration filename: $file"
        BAD_NAMES=$((BAD_NAMES + 1))
    elif [ "$((10#${file:0:3}))" -le "$BASELINE_MAX" ]; then
        fail "$file is numbered at or below the baseline ($(printf '%03d' "$BASELINE_MAX")); databases built from the baseline would never run it"
        BAD_NAMES=$((BAD_NAMES + 1))
    fi
done
[ "$BAD_NAMES" -eq 0 ] && pass "All filenames conform"
echo

# ---------------------------------------------------------------------------
# 3. Duplicate number prefixes
# ---------------------------------------------------------------------------
echo "🔢 Checking for duplicate migration numbers..."
DUPES=$(printf '%s\n' ${MIGRATION_FILES[@]+"${MIGRATION_FILES[@]}"} | cut -d_ -f1 | sort | uniq -d)
NEW_DUPES=0
for num in $DUPES; do
    actual=$(printf '%s\n' "${MIGRATION_FILES[@]}" | grep -c "^${num}_")
    allowed=0
    for entry in $GRANDFATHERED_DUPES; do
        case "$entry" in
            "$num":*) allowed="${entry#*:}" ;;
        esac
    done
    if [ "$actual" -le "$allowed" ]; then
        warn "$num is duplicated ×$actual (known, already in production)"
    else
        if [ "$allowed" -gt 0 ]; then
            fail "$num now has $actual files, $allowed of which are grandfathered:"
        else
            fail "$num is duplicated by a new migration:"
        fi
        ls -1 "${num}"_*.sql | sed 's/^/       /'
        NEW_DUPES=$((NEW_DUPES + 1))
    fi
done
if [ "$NEW_DUPES" -eq 0 ]; then
    NEXT=$(printf '%s\n' ${MIGRATION_FILES[@]+"${MIGRATION_FILES[@]}"} | grep . | cut -d_ -f1 | sort -n | tail -1)
    NEXT=$((10#${NEXT:-0}))
    [ "$NEXT" -lt "$BASELINE_MAX" ] && NEXT=$BASELINE_MAX
    pass "No new number collisions (next free number: $(printf '%03d' $((NEXT + 1))))"
fi
echo

# ---------------------------------------------------------------------------
# 4. Git-based checks on migrations changed relative to the base ref
# ---------------------------------------------------------------------------
cd "$REPO_ROOT" || exit 1

SKIPPED=0

if ! git rev-parse --git-dir >/dev/null 2>&1; then
    warn "Not a git repository — skipping new/modified migration checks"
    SKIPPED=1
    echo
elif ! git rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null 2>&1; then
    # ^{commit} rather than a bare rev-parse: the all-zero SHA that a push
    # event carries when a branch is created verifies as an object name but
    # denotes no commit, and would otherwise fall through to the merge-base
    # branch and fail the build with a misleading diagnosis.
    warn "Base ref '$BASE_REF' not found — skipping new/modified migration checks"
    warn "Run 'git fetch origin' or pass a base ref: $0 <ref>"
    SKIPPED=1
    echo
elif ! MERGE_BASE=$(git merge-base "$BASE_REF" HEAD 2>/dev/null) || [ -z "$MERGE_BASE" ]; then
    # The ref resolves but shares no reachable ancestor with HEAD (unrelated
    # histories, or a shallow clone whose boundary cuts off the common base).
    # Fail closed: an unverifiable gate must not report a pass.
    fail "No merge base between '$BASE_REF' and HEAD — cannot verify migrations"
    echo "       In a shallow clone run 'git fetch --unshallow origin'"
    echo
else
    # --- 4a. Existing migrations must never be edited ---------------------
    # M catches edits; D catches deletions; R catches renames. All three are
    # dangerous because run-unified-migrations.js keys on the filename: a
    # renamed migration is unknown to pgmigrations and gets re-executed, and
    # a deleted one silently drops out of the sequence.
    echo "🔒 Checking that applied migrations are unmodified (vs $BASE_REF)..."
    # Only .sql files are migrations; the folder's README may change freely.
    MODIFIED=$(git diff --diff-filter=MDR --name-status "$MERGE_BASE" -- "$MIGRATIONS_REL" \
        | grep '\.sql$' | grep -v '/template\.sql$')
    # Deleting a migration is allowed only once the baseline records it, so
    # fresh databases still get its effect and existing ones never re-run it
    # (the squash). Everything else stays forbidden.
    SQUASHED=0
    if [ -n "$MODIFIED" ] && [ -n "$BASELINE_NAMES" ]; then
        REMAINING=""
        while IFS= read -r line; do
            status=${line%%$'\t'*}; path=${line#*$'\t'}
            name=$(basename "$path" .sql)
            if [ "$status" = "D" ] && echo "$BASELINE_NAMES" | grep -qxF "$name"; then
                SQUASHED=$((SQUASHED + 1))
            else
                REMAINING+="$line"$'\n'
            fi
        done <<< "$MODIFIED"
        MODIFIED=${REMAINING%$'\n'}
    fi
    [ "$SQUASHED" -gt 0 ] && pass "$SQUASHED deleted migration(s) are recorded in the baseline"
    BASELINE_EDIT=$(git diff --diff-filter=MDR --name-status "$MERGE_BASE" -- "$BASELINE_REL")
    if [ -n "$BASELINE_EDIT" ]; then
        fail "The baseline was modified or deleted; it must never change once added:"
        echo "$BASELINE_EDIT" | sed 's/^/       /'
    fi
    if [ -n "$MODIFIED" ]; then
        fail "Applied migrations were modified, renamed, or deleted — add a new migration instead:"
        echo "$MODIFIED" | sed 's/^/       /'
    else
        pass "No existing migrations were edited, renamed, or deleted"
    fi
    echo

    # --- 4b. Idempotency of newly added migrations only -------------------
    ADDED=$(
        {
            git diff --diff-filter=A --name-only "$MERGE_BASE" -- "$MIGRATIONS_REL"
            git ls-files --others --exclude-standard -- "$MIGRATIONS_REL"
        } | grep '\.sql$' | grep -v '/template\.sql$' | sort -u
    )

    if [ -z "$ADDED" ]; then
        echo "📝 No new migrations on this branch — nothing further to check"
        echo
    else
        NEW_COUNT=$(echo "$ADDED" | wc -l | tr -d ' ')
        echo "📝 Checking idempotency of $NEW_COUNT new migration(s)..."
        for file in $ADDED; do
            base=$(basename "$file")
            unsafe=$(grep -inE \
                '^[[:space:]]*create[[:space:]]+(table|(unique[[:space:]]+)?index)|add[[:space:]]+column' \
                "$REPO_ROOT/$file" 2>/dev/null \
                | grep -ivE 'if[[:space:]]+not[[:space:]]+exists')
            if [ -n "$unsafe" ]; then
                warn "$base: statements without IF NOT EXISTS (migrations must be idempotent)"
                echo "$unsafe" | sed 's/^/       /'
            else
                pass "$base: idempotent"
            fi
        done
        echo
    fi
fi

# ---------------------------------------------------------------------------
# Result
# ---------------------------------------------------------------------------
echo "====================================="
if [ "$FAILURES" -gt 0 ]; then
    echo "❌ Validation failed with $FAILURES error(s) — do not deploy"
    exit 1
fi
if [ "$SKIPPED" -eq 1 ]; then
    echo "🎯 Structural checks passed, but git-based checks were skipped"
    echo "⚠️  Not a full pre-deployment verification — see the warnings above"
    if [ "$STRICT" -eq 1 ]; then
        echo "❌ --strict: a run that could not verify is not a pass"
        exit 2
    fi
    exit 0
fi
echo "🎯 Pre-deployment Migration Validation Complete"
echo "✅ Ready for production deployment"
