#!/bin/bash

# Database backup script for production migrations
# Usage: ./scripts/backup-db.sh [backup_name]

set -e

BACKUP_NAME=${1:-"pre_migration_$(date +%Y%m%d_%H%M%S)"}
BACKUP_DIR="/tmp/db_backups"
COMPOSE_FILE="docker-compose.prod.yml"

echo "🗄️ Creating database backup: $BACKUP_NAME"

# Create backup directory
mkdir -p "$BACKUP_DIR"

# Perform database backup
echo "📊 Backing up PostgreSQL database..."
/usr/local/bin/docker-compose -f "$COMPOSE_FILE" exec -T postgres-prod pg_dump \
    -U plex_secure_user \
    -d plex_requests \
    --no-owner \
    --no-privileges \
    --clean \
    --if-exists \
    > "$BACKUP_DIR/${BACKUP_NAME}.sql"

# Compress backup
echo "🗜️ Compressing backup..."
gzip "$BACKUP_DIR/${BACKUP_NAME}.sql"

# Verify backup
BACKUP_FILE="$BACKUP_DIR/${BACKUP_NAME}.sql.gz"
if [ -f "$BACKUP_FILE" ]; then
    BACKUP_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
    echo "✅ Backup created successfully: $BACKUP_FILE ($BACKUP_SIZE)"
    
    # Keep only last 10 backups
    echo "🧹 Cleaning up old backups (keeping last 10)..."
    ls -t "$BACKUP_DIR"/*.sql.gz 2>/dev/null | tail -n +11 | xargs rm -f || true
    
    echo "📁 Available backups:"
    ls -lah "$BACKUP_DIR"/*.sql.gz 2>/dev/null | tail -10 || echo "No backups found"
else
    echo "❌ Backup failed!"
    exit 1
fi

echo "✅ Database backup complete"