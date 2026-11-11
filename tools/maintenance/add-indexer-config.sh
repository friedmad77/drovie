#!/bin/bash

# Add indexer configuration file to local Jackett volume
# Usage: ./add-indexer-config.sh <config-file-path>

set -e

if [ $# -eq 0 ]; then
    echo "❌ Usage: $0 <path-to-indexer-config.json>"
    echo "📝 Example: $0 torrentday.json"
    exit 1
fi

CONFIG_FILE="$1"

if [ ! -f "$CONFIG_FILE" ]; then
    echo "❌ Configuration file not found: $CONFIG_FILE"
    exit 1
fi

FILENAME=$(basename "$CONFIG_FILE")

echo "📋 Adding indexer configuration: $FILENAME"

# Stop Jackett to avoid conflicts
docker-compose -f docker-compose.local.yml stop jackett

# Copy config file to volume
docker run --rm \
    -v "$(pwd):/host" \
    -v plex-request_jackett_local_config:/config \
    alpine:latest \
    sh -c "
        cp /host/$CONFIG_FILE /config/Jackett/Indexers/$FILENAME
        echo '✅ Configuration file copied'
        ls -la /config/Jackett/Indexers/
    "

# Start Jackett
docker-compose -f docker-compose.local.yml up jackett -d

echo "🚀 Jackett restarted with new configuration"
echo "🌐 Check at: http://localhost:9117"