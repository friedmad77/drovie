#!/bin/bash

# Comprehensive script to fix all backend import paths after feature reorganization

echo "🔧 Fixing all backend import paths..."

# Fix shared imports (database, middleware, types, utils)
echo "📁 Fixing shared imports..."

# Database imports
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../db'|from '../../shared/database/db'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../db.js'|from '../../shared/database/db'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './db'|from '../../shared/database/db'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './db.js'|from '../../shared/database/db'|g"

# Middleware imports
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../middleware/auth'|from '../../shared/middleware/auth'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../middleware/auth.js'|from '../../shared/middleware/auth'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './middleware/auth'|from '../../shared/middleware/auth'|g"

# Types imports
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../types'|from '../../shared/types'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../types/index'|from '../../shared/types'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../types/index.js'|from '../../shared/types'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './types/index'|from '../../shared/types'|g"

# Utils imports
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../utils/configHelper'|from '../../shared/utils/configHelper'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../utils/dateUtils'|from '../../shared/utils/dateUtils'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../utils/configHelper.js'|from '../../shared/utils/configHelper'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../utils/dateUtils.js'|from '../../shared/utils/dateUtils'|g"

echo "🏢 Fixing cross-feature service imports..."

# Admin feature service imports from other features
find src/features/authentication -name "*.ts" -type f | xargs sed -i '' "s|from '../services/plexService'|from '../../plex/services/plexService'|g"
find src/features/authentication -name "*.ts" -type f | xargs sed -i '' "s|from '../services/plexService.js'|from '../../plex/services/plexService'|g"
find src/features/authentication -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService'|from '../../admin/services/auditLogService'|g"
find src/features/authentication -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService.js'|from '../../admin/services/auditLogService'|g"

# Plex feature service imports
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from './settingsService'|from '../../admin/services/settingsService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from './settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from './emailService'|from '../../admin/services/emailService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from './pushNotificationService'|from '../../admin/services/pushNotificationService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from './apiResponseCacheService'|from '../../admin/services/apiResponseCacheService'|g"

# External services feature imports
find src/features/external-services -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g"
find src/features/external-services -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/external-services -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService'|from '../../admin/services/auditLogService'|g"
find src/features/external-services -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService.js'|from '../../admin/services/auditLogService'|g"

# TV shows feature imports
find src/features/tv-shows -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g"
find src/features/tv-shows -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/tv-shows -name "*.ts" -type f | xargs sed -i '' "s|from './settingsService'|from '../../admin/services/settingsService'|g"
find src/features/tv-shows -name "*.ts" -type f | xargs sed -i '' "s|from './settingsService.js'|from '../../admin/services/settingsService'|g"

# Admin feature internal imports that moved
find src/features/admin -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityService'|from '../../requests/services/availabilityService'|g"
find src/features/admin -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityService.js'|from '../../requests/services/availabilityService'|g"
find src/features/admin -name "*.ts" -type f | xargs sed -i '' "s|from './plexService'|from '../../plex/services/plexService'|g"
find src/features/admin -name "*.ts" -type f | xargs sed -i '' "s|from './plexService.js'|from '../../plex/services/plexService'|g"

# Plex routes imports
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityService'|from '../../requests/services/availabilityService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityService.js'|from '../../requests/services/availabilityService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityCheckService'|from '../../requests/services/availabilityCheckService'|g"
find src/features/plex -name "*.ts" -type f | xargs sed -i '' "s|from '../services/availabilityCheckService.js'|from '../../requests/services/availabilityCheckService'|g"

echo "🔧 Fixing specific problematic imports..."

# Fix shared/middleware/auth.ts database import
sed -i '' "s|from '../db'|from '../database/db'|g" src/shared/middleware/auth.ts

# Fix shared/utils/configHelper.ts settings service import
sed -i '' "s|from '../services/settingsService'|from '../../features/admin/services/settingsService'|g" src/shared/utils/configHelper.ts
sed -i '' "s|from '../services/settingsService.js'|from '../../features/admin/services/settingsService'|g" src/shared/utils/configHelper.ts

# Fix test helpers
find src/shared/test -name "*.ts" -type f | xargs sed -i '' "s|from '../../services/putioService'|from '../../features/external-services/services/putioService'|g"

echo "🎯 Fixing remaining specific file imports..."

# Fix external services routes that import from wrong locations
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/traktService'|from '../services/traktService'|g"
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/traktService.js'|from '../services/traktService'|g"
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/tmdbListService'|from '../services/tmdbListService'|g"
find src/features/external-services/routes -name "*.ts" -type f | xargs sed -i '' "s|from '../services/tmdbListService.js'|from '../services/tmdbListService'|g"

# Fix requests feature imports for admin services
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g"
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService'|from '../../admin/services/auditLogService'|g"
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService.js'|from '../../admin/services/auditLogService'|g"
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/emailService'|from '../../admin/services/emailService'|g"
find src/features/requests -name "*.ts" -type f | xargs sed -i '' "s|from '../services/emailService.js'|from '../../admin/services/emailService'|g"

# Fix movies feature imports
find src/features/movies -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g"
find src/features/movies -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService.js'|from '../../admin/services/settingsService'|g"
find src/features/movies -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService'|from '../../admin/services/auditLogService'|g"
find src/features/movies -name "*.ts" -type f | xargs sed -i '' "s|from '../services/auditLogService.js'|from '../../admin/services/auditLogService'|g"

echo "✅ All import paths fixed!"