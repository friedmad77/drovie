#!/bin/bash

# Fix backend import paths after feature reorganization
echo "🔧 Fixing backend import paths after reorganization..."

# Function to update imports in a file
update_backend_imports() {
    local file="$1"
    echo "  Updating: $file"

    # Fix route imports
    sed -i '' "s|from './routes/requests'|from './features/requests/routes/requests'|g" "$file"
    sed -i '' "s|from './routes/movies'|from './features/movies/routes/movies'|g" "$file"
    sed -i '' "s|from './routes/settings'|from './features/admin/routes/settings'|g" "$file"
    sed -i '' "s|from './routes/torrents'|from './features/external-services/routes/torrents'|g" "$file"
    sed -i '' "s|from './routes/putio'|from './features/external-services/routes/putio'|g" "$file"
    sed -i '' "s|from './routes/tv-show-requests'|from './features/tv-shows/routes/tv-show-requests'|g" "$file"
    sed -i '' "s|from './routes/availability'|from './features/admin/routes/availability'|g" "$file"
    sed -i '' "s|from './routes/plex'|from './features/plex/routes/plex'|g" "$file"
    sed -i '' "s|from './routes/plex-availability'|from './features/plex/routes/plex-availability'|g" "$file"
    sed -i '' "s|from './routes/plex-sync'|from './features/plex/routes/plex-sync'|g" "$file"
    sed -i '' "s|from './routes/push'|from './features/external-services/routes/push'|g" "$file"
    sed -i '' "s|from './routes/user-preferences'|from './features/authentication/routes/user-preferences'|g" "$file"
    sed -i '' "s|from './routes/lists'|from './features/external-services/routes/lists'|g" "$file"
    sed -i '' "s|from './routes/audit'|from './features/admin/routes/audit'|g" "$file"
    sed -i '' "s|from './routes/auth'|from './features/authentication/routes/auth'|g" "$file"
    sed -i '' "s|from './routes/users'|from './features/authentication/routes/users'|g" "$file"

    # Fix service imports
    sed -i '' "s|from './services/schedulerService.js'|from './features/admin/services/schedulerService.js'|g" "$file"
    sed -i '' "s|from './services/availabilityService.js'|from './features/requests/services/availabilityService.js'|g" "$file"
    sed -i '' "s|from './services/plexAvailabilityService.js'|from './features/plex/services/plexAvailabilityService.js'|g" "$file"
    sed -i '' "s|from './services/plexSyncService.js'|from './features/plex/services/plexSyncService.js'|g" "$file"
    sed -i '' "s|from './services/pushNotificationService.js'|from './features/external-services/services/pushNotificationService.js'|g" "$file"

    # Fix other imports
    sed -i '' "s|from './db.js'|from './shared/database/db.js'|g" "$file"
    sed -i '' "s|from './middleware/auth'|from './shared/middleware/auth'|g" "$file"
    sed -i '' "s|from './types'|from './shared/types'|g" "$file"
    sed -i '' "s|from './utils/|from './shared/utils/|g" "$file"

    # Fix relative imports within features
    if [[ "$file" == src/features/* ]]; then
        # Files within same feature should use relative paths
        local feature_dir=$(echo "$file" | cut -d'/' -f3)

        # For files in feature routes, fix service imports
        if [[ "$file" == src/features/*/routes/* ]]; then
            sed -i '' "s|from '../services/|from '../services/|g" "$file"
            sed -i '' "s|from '../../services/|from '../services/|g" "$file"
        fi

        # Fix shared imports from features
        sed -i '' "s|from '../middleware/auth'|from '../../shared/middleware/auth'|g" "$file"
        sed -i '' "s|from '../types'|from '../../shared/types'|g" "$file"
        sed -i '' "s|from '../utils/|from '../../shared/utils/|g" "$file"
        sed -i '' "s|from '../db'|from '../../shared/database/db'|g" "$file"
    fi

    # Fix shared file internal imports
    if [[ "$file" == src/shared/* ]]; then
        sed -i '' "s|from '../utils/|from './utils/|g" "$file"
        sed -i '' "s|from '../types'|from './types'|g" "$file"
    fi
}

# Update main entry file
update_backend_imports "src/index.ts"

# Update all feature files
find src/features -name "*.ts" | while read -r file; do
    update_backend_imports "$file"
done

# Update all shared files
find src/shared -name "*.ts" | while read -r file; do
    update_backend_imports "$file"
done

echo "✅ Backend import path fixes completed!"