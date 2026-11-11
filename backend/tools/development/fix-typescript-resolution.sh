#!/bin/bash

echo "🔧 Fixing TypeScript module resolution with explicit .js extensions..."

# Add .js extensions to shared imports for proper TypeScript resolution
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/database/db'|from '../../shared/database/db.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/middleware/auth'|from '../../shared/middleware/auth.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/types'|from '../../shared/types/index.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/utils/configHelper'|from '../../shared/utils/configHelper.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../../shared/utils/dateUtils'|from '../../shared/utils/dateUtils.js'|g"

# Also fix the few remaining problematic imports with explicit paths
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../db'|from '../../shared/database/db.js'|g"

# Fix cross-feature service imports with .js extensions
find src -name "*.ts" -type f | xargs sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './settingsService'|from '../../admin/services/settingsService.js'|g"
find src -name "*.ts" -type f | xargs sed -i '' "s|from './auditLogService'|from '../../admin/services/auditLogService.js'|g"

echo "✅ TypeScript module resolution fixes complete!"