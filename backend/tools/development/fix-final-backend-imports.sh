#!/bin/bash

echo "🔧 Fixing final backend import path issues..."

# Fix .js extension imports to remove .js
find src -name "*.ts" -type f | xargs sed -i '' "s|\.js'|'|g"

# Fix database imports to point to the correct shared/database/db file
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/database/db'|from '../../shared/database/db'|g"

# Fix some remaining cross-feature imports that need .js extensions removed
find src/features/plex/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/plex/services -name "*.ts" -type f | xargs sed -i '' "s|from './apiResponseCacheService.js'|from '../../admin/services/apiResponseCacheService'|g"

# Fix remaining admin settings route db import
sed -i '' "s|from '../db.js'|from '../../shared/database/db'|g" src/features/admin/routes/settings.ts

# Fix plex availability route db import
find src/features/plex/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../db.js'|from '../../shared/database/db'|g"

# Fix any remaining old path patterns
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"

echo "✅ Final import fixes complete!"