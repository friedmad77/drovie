#!/bin/bash

# Copy Jackett Configuration from Production to Development
# This script copies indexer configurations, API keys, and settings

set -e

echo "🔄 Copying Jackett Configuration from Production to Development"
echo "=============================================================="

# Check if production volume exists
if ! docker volume ls | grep -q "plex-request_jackett_config"; then
    echo "❌ Production Jackett volume (plex-request_jackett_config) not found"
    echo "📝 Make sure you've run production deployment at least once"
    exit 1
fi

# Check if local development volume exists
if ! docker volume ls | grep -q "plex-request_jackett_local_config"; then
    echo "❌ Development Jackett volume (plex-request_jackett_local_config) not found"
    echo "📝 Start development environment first: ./tools/development/dev-local.sh"
    exit 1
fi

# Stop local Jackett to avoid conflicts
echo "🛑 Stopping local Jackett container..."
docker-compose -f docker-compose.local.yml stop jackett || true

# Create temporary container to copy files
echo "📋 Copying configuration files..."

# Use alpine container with volume mounts to copy files
docker run --rm \
  -v plex-request_jackett_config:/source \
  -v plex-request_jackett_local_config:/dest \
  alpine:latest \
  sh -c "
    echo '📁 Copying Jackett configuration...'
    cp -r /source/* /dest/ 2>/dev/null || true
    
    echo '📋 Files copied:'
    ls -la /dest/
    
    echo '✅ Configuration copy complete'
  "

# Start local Jackett with copied configuration
echo "🚀 Starting local Jackett with production configuration..."
docker-compose -f docker-compose.local.yml up jackett -d

# Wait for Jackett to start
echo "⏳ Waiting for Jackett to start..."
sleep 10

# Check if Jackett is running
if curl -s http://localhost:9117 > /dev/null; then
    echo "✅ Jackett started successfully"
    echo "🌐 Access at: http://localhost:9117"
    echo
    echo "📋 Configuration Details:"
    echo "• Indexers: Copied from production"
    echo "• API Key: Copied from production" 
    echo "• Settings: Copied from production"
    echo
    echo "🔧 Next Steps:"
    echo "1. Visit http://localhost:9117 to verify indexers are working"
    echo "2. Copy the API key to backend/.env.local if needed"
    echo "3. Test torrent search in the app admin settings"
else
    echo "⚠️  Jackett may still be starting up"
    echo "📝 Check status with: docker-compose -f docker-compose.local.yml logs jackett"
fi

echo
echo "✨ Jackett configuration copied successfully!"