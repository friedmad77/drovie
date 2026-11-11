#!/bin/bash
#
# Script Name: docker-cleanup.sh
# Description: Clean up Docker resources to prevent disk space issues
# Usage: ./docker-cleanup.sh [--aggressive]
# Author: Plex Request Team
# Last Modified: 2025-10-08
#

set -euo pipefail

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $*"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

# Check if running on production server
if [[ "$(hostname)" != "<production-server>" ]]; then
    log_error "This script should only run on <production-server>"
    exit 1
fi

# Parse arguments
AGGRESSIVE=false
if [[ "${1:-}" == "--aggressive" ]]; then
    AGGRESSIVE=true
    log_warn "Running in AGGRESSIVE mode - will remove more resources"
fi

log_info "Starting Docker cleanup..."
log_info "Current Docker disk usage:"
docker system df

echo ""
log_info "Cleaning up Docker resources..."

# Remove stopped containers
log_info "Removing stopped containers..."
docker container prune -f

# Remove unused networks
log_info "Removing unused networks..."
docker network prune -f

# Remove unused volumes (be careful with this)
if [[ "$AGGRESSIVE" == true ]]; then
    log_warn "Removing unused volumes..."
    docker volume prune -f
else
    log_info "Skipping volume cleanup (use --aggressive to remove unused volumes)"
fi

# Remove dangling images
log_info "Removing dangling images..."
docker image prune -f

# Remove old images
if [[ "$AGGRESSIVE" == true ]]; then
    log_warn "Removing all unused images..."
    docker image prune -af
else
    log_info "Removing images older than 7 days..."
    docker image prune -af --filter "until=168h"
fi

# Remove build cache
log_info "Cleaning build cache (keeping last 5GB, removing cache older than 7 days)..."
docker builder prune -af --filter "until=168h" --keep-storage 5GB || true

echo ""
log_info "Cleanup complete! New Docker disk usage:"
docker system df

echo ""
log_info "✅ Docker cleanup finished successfully"
