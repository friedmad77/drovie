# Development Database Migration System

This document explains how the development database migration system works and how to use it.

## Overview

The development migration system automatically ensures your local database stays up-to-date with the latest schema changes when you start the backend in development mode.

## How It Works

### Automatic Migration on Startup

When you run the backend in development (`npm run dev`), the system will:

1. **Check Database Connection**: Verify connection to the local PostgreSQL database
2. **Run Pending Migrations**: Automatically apply any new migration files that haven't been applied yet
3. **Track Applied Migrations**: Record completed migrations in the `pgmigrations` table
4. **Start Application**: Continue with normal application startup

### Development vs Production

- **Development**: Migrations run automatically on startup (`NODE_ENV !== 'production'`)
- **Production**: Migrations must be run manually using the deployment scripts

## Migration Commands

### Automatic (Recommended)
```bash
# Migrations run automatically when starting the backend
npm run dev  # Backend will auto-apply pending migrations
```

### Manual Development Migration Commands
```bash
# Apply all pending migrations manually
npm run migrate:dev

# Sync migration state (mark existing migrations as completed)
npm run migrate:dev:sync

# Check what migrations would be applied (dry run)
npm run migrate:test
```

### Production Migration Commands
```bash
# These should only be used in production deployments
npm run migrate:up    # Apply migrations in production
npm run migrate:down  # Rollback migrations (use with caution)
```

## Database Setup

### Local Development Database
The system expects a PostgreSQL database with these credentials:
- **Host**: localhost
- **Port**: 5432
- **Database**: plex_requests
- **User**: plex_user
- **Password**: plex_password

Start the database with:
```bash
docker-compose -f docker-compose.local.yml up -d
```

## Migration Files

Migration files are located in `backend/src/db/migrations/` and follow the naming pattern:
```
001_initial_schema.sql
002_create_settings.sql
003_add_jackett_settings.sql
...
```

### Creating New Migrations

1. **Create the migration file**:
   ```bash
   npm run migrate:create my_new_feature
   ```

2. **Edit the generated file** in `backend/src/db/migrations/`

3. **Test the migration**:
   ```bash
   npm run migrate:dev  # Apply it manually
   # OR
   npm run dev          # Apply it automatically
   ```

### Migration File Format

Migration files should contain SQL that can be run multiple times safely:

```sql
-- Description of what this migration does
-- Add new column to table
ALTER TABLE requests ADD COLUMN IF NOT EXISTS new_field TEXT;

-- Insert default settings
INSERT INTO settings (key, value, description, category) VALUES 
  ('new_setting', 'default_value', 'Description', 'category')
ON CONFLICT (key) DO NOTHING;
```

**Important**: Use `IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, and other idempotent patterns to ensure migrations can be run safely multiple times.

## Troubleshooting

### Migration State Out of Sync

If your database schema is up-to-date but migrations aren't being tracked:

```bash
npm run migrate:dev:sync
```

This marks all existing migrations as completed without re-running them.

### Migration Fails

1. **Check the migration file** for syntax errors
2. **Check database permissions** - ensure the user can create tables/columns
3. **Check for conflicting schema** - existing columns/tables might conflict
4. **Reset if needed**: 
   ```bash
   # Drop and recreate the database (CAUTION: loses all data)
   docker-compose -f docker-compose.local.yml down -v
   docker-compose -f docker-compose.local.yml up -d
   ```

### Checking Migration Status

To see which migrations have been applied:
```bash
docker exec plex-request-db-local psql -U plex_user -d plex_requests -c "SELECT name, run_on FROM pgmigrations ORDER BY name;"
```

## Best Practices

1. **Always test migrations locally** before deploying to production
2. **Use idempotent SQL** - migrations should be safe to run multiple times
3. **Keep migrations small and focused** - one logical change per migration
4. **Never edit existing migration files** - create new ones for changes
5. **Back up production data** before running migrations in production

## Migration System Benefits

- ✅ **Automatic in Development**: No manual intervention needed
- ✅ **Safe and Idempotent**: Can run multiple times without issues  
- ✅ **Tracked State**: Knows which migrations have been applied
- ✅ **Production Ready**: Same system works in production deployments
- ✅ **Rollback Support**: Can rollback migrations if needed
- ✅ **Error Handling**: Fails fast with clear error messages