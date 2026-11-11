# Migration System

## Hybrid Migration Approach

This project uses a hybrid migration system that combines:
1. **Baseline Schema**: A complete schema dump for fresh installations
2. **Incremental Migrations**: Individual migration files for ongoing changes

## How It Works

### Fresh Installations
- When the migration runner detects a fresh database (no migrations applied), it:
  1. Applies the complete baseline schema from `baseline_schema.sql`
  2. Marks all legacy migrations (001-063) as applied in the `pgmigrations` table
  3. Only applies new migrations (064+) going forward

### Existing Installations  
- For databases with existing migrations, the system:
  1. Continues to apply new migrations normally (064+)
  2. Maintains full backwards compatibility

## Migration Files

### Active Migrations
- `migrations/064_baseline_migration.sql` - Baseline marker migration
- `migrations/065_*.sql` and beyond - New incremental migrations

### Legacy Migrations
- `legacy-migrations/001_*.sql` through `063_*.sql` - Historical migrations
- These are preserved for reference but not applied to fresh installations
- They are squashed into `baseline_schema.sql`

### Baseline Schema
- `baseline_schema.sql` - Complete schema representing all migrations 001-063
- Generated from: `pg_dump --schema-only --no-owner --no-privileges`
- Used for fresh database initialization

## Benefits

1. **Fast Fresh Installations**: New deployments only need to apply the baseline schema + new migrations
2. **Backwards Compatibility**: Existing installations continue to work without changes
3. **Reduced Deployment Time**: Avoids running 60+ legacy migrations on each deployment
4. **Clean History**: Legacy migrations preserved for reference but don't clutter active migrations

## Creating New Migrations

1. Create new migration files starting from `065_description.sql`
2. Use sequential numbering and descriptive names
3. Follow existing patterns for idempotent SQL
4. Test locally before deploying

## Migration Status

Check migration status with:
```bash
npm run migrate:status
```

Apply migrations with:
```bash
npm run migrate
```