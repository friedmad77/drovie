#!/bin/bash

# Fix cross-feature import issues
echo "🔧 Fixing cross-feature import issues..."

# Fix TV show requests importing wrong services
sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g" "src/features/tv-shows/routes/tv-show-requests.ts"
sed -i '' "s|from '../services/availabilityService'|from '../../requests/services/availabilityService'|g" "src/features/tv-shows/routes/tv-show-requests.ts"

# Fix requests importing wrong services (they should reference correct features)
sed -i '' "s|from '../services/putioService'|from '../../external-services/services/putioService'|g" "src/features/requests/routes/requests.ts"
sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g" "src/features/requests/routes/requests.ts"
sed -i '' "s|from '../services/emailService'|from '../../admin/services/emailService'|g" "src/features/requests/routes/requests.ts"
sed -i '' "s|from '../services/pushNotificationService'|from '../../external-services/services/pushNotificationService'|g" "src/features/requests/routes/requests.ts"
sed -i '' "s|from '../services/auditLogService'|from '../../admin/services/auditLogService'|g" "src/features/requests/routes/requests.ts"

# Fix availability check service importing wrong services
sed -i '' "s|from './plexService.js'|from '../../plex/services/plexService.js'|g" "src/features/requests/services/availabilityCheckService.ts"
sed -i '' "s|from './emailService.js'|from '../../admin/services/emailService.js'|g" "src/features/requests/services/availabilityCheckService.ts"
sed -i '' "s|from './pushNotificationService.js'|from '../../external-services/services/pushNotificationService.js'|g" "src/features/requests/services/availabilityCheckService.ts"
sed -i '' "s|from './apiResponseCacheService.js'|from '../../admin/services/apiResponseCacheService.js'|g" "src/features/requests/services/availabilityCheckService.ts"

# Fix availability service importing wrong services
sed -i '' "s|from './settingsService.js'|from '../../admin/services/settingsService.js'|g" "src/features/requests/services/availabilityService.ts"
sed -i '' "s|from './emailService.js'|from '../../admin/services/emailService.js'|g" "src/features/requests/services/availabilityService.ts"
sed -i '' "s|from './pushNotificationService.js'|from '../../external-services/services/pushNotificationService.js'|g" "src/features/requests/services/availabilityService.ts"

# Fix torrents route importing wrong services
sed -i '' "s|from '../services/settingsService'|from '../../admin/services/settingsService'|g" "src/features/external-services/routes/torrents.ts"

# Fix settings route imports
sed -i '' "s|from '../middleware/auth.js'|from '../../shared/middleware/auth.js'|g" "src/features/admin/routes/settings.ts"
sed -i '' "s|from './movies.js'|from '../../movies/routes/movies.js'|g" "src/features/admin/routes/settings.ts"

# Fix scheduler service imports
sed -i '' "s|from './plexAvailabilityService'|from '../../plex/services/plexAvailabilityService'|g" "src/features/admin/services/schedulerService.ts"
sed -i '' "s|from './availabilityCheckService'|from '../../requests/services/availabilityCheckService'|g" "src/features/admin/services/schedulerService.ts"

echo "✅ Cross-feature import fixes completed!"