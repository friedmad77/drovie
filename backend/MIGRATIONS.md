# Database Migration System

This project now includes a proper database migration system using `node-pg-migrate` for development environments.

## Available Commands

```bash
# Check migration status
npm run migrate:status

# Run all pending migrations
npm run migrate:up

# Rollback one migration
npm run migrate:down

# Rollback specific number of migrations
npm run migrate:down 3

# Create a new migration
npm run migrate:create migration_name

# Alternative script interface (more verbose)
npm run migrate:script status
npm run migrate:script up
npm run migrate:script down
```

## Migration Files

Migration files are stored in `src/shared/database/db/migrations/` and follow this naming convention:
- `001_initial_schema.sql`
- `002_create_settings.sql`
- etc.

Each migration file should have both UP and DOWN sections:

```sql
-- Migration: example_migration
-- Created: 2024-01-01T00:00:00.000Z

-- UP migration
CREATE TABLE example (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL
);

-- DOWN migration (rollback)
DROP TABLE IF EXISTS example;
```

## Development Setup

### Option 1: Use Migration System (Recommended)
1. Set environment variable: `USE_MIGRATIONS=true`
2. Run migrations: `npm run migrate:up`

### Option 2: Legacy Mode (Default)
- The system will automatically detect if migrations have been used
- If no migration table exists, it falls back to the legacy `init.sql` script

## Creating New Migrations

```bash
# Create a new migration
npm run migrate:create add_user_preferences

# Edit the generated file in src/shared/database/db/migrations/
# Add your SQL changes in both UP and DOWN sections
```

## Production Considerations

- In production, consider running migrations as part of your deployment pipeline
- Always backup your database before running migrations
- Test migrations in a staging environment first
- The migration system tracks which migrations have been applied

## Environment Variables

- `USE_MIGRATIONS=true` - Force migration system usage
- Database connection uses existing environment variables (DB_HOST, DB_NAME, etc.)