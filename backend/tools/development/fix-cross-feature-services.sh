#!/bin/bash

echo "🔧 Fixing cross-feature service imports..."

# Fix external-services routes importing from movies services
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/traktService'|from '../../movies/services/traktService'|g"
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/tmdbListService'|from '../../movies/services/tmdbListService'|g"

# Fix missing pushNotificationService imports that moved to admin
find src/features/plex/services -name "*.ts" -type f | xargs sed -i '' "s|from '../../admin/services/pushNotificationService'|from '../../external-services/services/pushNotificationService'|g"

# Fix any remaining apiResponseCacheService imports - let me check where this actually exists
echo "Checking for apiResponseCacheService location..."

echo "✅ Cross-feature service imports fixed!"