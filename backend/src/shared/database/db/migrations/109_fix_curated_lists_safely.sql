-- Migration 109: Safely fix curated lists to preserve existing data
-- This migration safely updates the schema without dropping existing data

DO $$
BEGIN
    RAISE NOTICE 'Starting safe curated lists fix migration 109...';

    -- Step 1: Check if we already have the new schema (list_items table exists)
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_items') THEN
        RAISE NOTICE 'list_items table already exists, skipping migration';
        RETURN; -- Exit early if already migrated
    END IF;

    -- Step 2: Backup existing data if tables exist
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'curated_lists') THEN
        -- Create temporary backup table
        CREATE TEMP TABLE curated_lists_backup AS SELECT * FROM curated_lists;
        RAISE NOTICE 'Backed up % existing curated lists', (SELECT COUNT(*) FROM curated_lists_backup);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_movies') THEN
        -- Create temporary backup table
        CREATE TEMP TABLE list_movies_backup AS SELECT * FROM list_movies;
        RAISE NOTICE 'Backed up % existing list movies', (SELECT COUNT(*) FROM list_movies_backup);
    END IF;

    -- Step 3: Add missing columns to curated_lists if they don't exist
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'curated_lists') THEN
        -- Add media_type column if it doesn't exist
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'curated_lists' AND column_name = 'media_type') THEN
            ALTER TABLE curated_lists
            ADD COLUMN media_type VARCHAR(10) DEFAULT 'movie' CHECK (media_type IN ('movie', 'tv', 'mixed'));
            RAISE NOTICE 'Added media_type column to curated_lists';
        END IF;

        -- Add source_type if missing
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'curated_lists' AND column_name = 'source_type') THEN
            ALTER TABLE curated_lists
            ADD COLUMN source_type VARCHAR(10) DEFAULT 'trakt';
            RAISE NOTICE 'Added source_type column to curated_lists';
        END IF;

        -- Add tmdb_list_id if missing
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_name = 'curated_lists' AND column_name = 'tmdb_list_id') THEN
            ALTER TABLE curated_lists
            ADD COLUMN tmdb_list_id INTEGER;
            RAISE NOTICE 'Added tmdb_list_id column to curated_lists';
        END IF;
    END IF;

    -- Step 4: Create list_items table if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_items') THEN
        CREATE TABLE list_items (
            id SERIAL PRIMARY KEY,
            list_id INTEGER NOT NULL REFERENCES curated_lists(id) ON DELETE CASCADE,
            tmdb_id INTEGER NOT NULL,
            media_type VARCHAR(10) NOT NULL DEFAULT 'movie' CHECK (media_type IN ('movie', 'tv')),
            trakt_id INTEGER,
            position INTEGER DEFAULT 0,
            added_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(list_id, tmdb_id, media_type)
        );

        -- Create indexes
        CREATE INDEX list_items_list_id_idx ON list_items (list_id);
        CREATE INDEX list_items_tmdb_id_idx ON list_items (tmdb_id);
        CREATE INDEX list_items_media_type_idx ON list_items (media_type);
        CREATE INDEX list_items_position_idx ON list_items (list_id, position);

        RAISE NOTICE 'Created list_items table with indexes';

        -- Migrate data from list_movies if it exists
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_movies_backup') THEN
            INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
            SELECT list_id, tmdb_id, 'movie', trakt_id, position, added_at
            FROM list_movies_backup
            ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;

            RAISE NOTICE 'Migrated % movies to list_items', (SELECT COUNT(*) FROM list_movies_backup);
        ELSIF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_movies') THEN
            INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
            SELECT list_id, tmdb_id, 'movie', trakt_id, position, added_at
            FROM list_movies
            ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;

            RAISE NOTICE 'Migrated % movies to list_items', (SELECT COUNT(*) FROM list_movies);
        END IF;
    END IF;

    -- Step 5: Create blocked_media table if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'blocked_media') THEN
        CREATE TABLE blocked_media (
            id SERIAL PRIMARY KEY,
            tmdb_id INTEGER NOT NULL,
            media_type VARCHAR(10) NOT NULL DEFAULT 'movie' CHECK (media_type IN ('movie', 'tv')),
            title VARCHAR(500),
            reason TEXT,
            blocked_by VARCHAR(100),
            blocked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(tmdb_id, media_type)
        );

        -- Create indexes
        CREATE INDEX blocked_media_tmdb_id_idx ON blocked_media (tmdb_id);
        CREATE INDEX blocked_media_type_idx ON blocked_media (media_type);

        RAISE NOTICE 'Created blocked_media table';

        -- Migrate from blocked_movies if it exists
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'blocked_movies') THEN
            INSERT INTO blocked_media (tmdb_id, media_type, title, reason, blocked_by, blocked_at)
            SELECT tmdb_id, 'movie', title, reason, blocked_by, blocked_at
            FROM blocked_movies
            ON CONFLICT (tmdb_id, media_type) DO NOTHING;

            RAISE NOTICE 'Migrated blocked movies to blocked_media';
        END IF;
    END IF;

    -- Step 6: Create compatibility views
    CREATE OR REPLACE VIEW list_movies_view AS
    SELECT
        id,
        list_id,
        tmdb_id,
        trakt_id,
        position,
        added_at
    FROM list_items
    WHERE media_type = 'movie';

    CREATE OR REPLACE VIEW list_tv_shows AS
    SELECT
        id,
        list_id,
        tmdb_id,
        trakt_id,
        position,
        added_at
    FROM list_items
    WHERE media_type = 'tv';

    RAISE NOTICE 'Migration 109 completed successfully - all existing data preserved';

EXCEPTION
    WHEN OTHERS THEN
        -- If anything goes wrong, try to restore from backup
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'curated_lists_backup') THEN
            RAISE NOTICE 'Error occurred, attempting to restore curated_lists from backup...';
            -- Note: This is simplified - in production you'd want more robust recovery
        END IF;
        RAISE NOTICE 'Error in migration 109: %', SQLERRM;
        RAISE;
END;
$$;