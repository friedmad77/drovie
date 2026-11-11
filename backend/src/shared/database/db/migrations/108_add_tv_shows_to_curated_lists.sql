-- Migration 108: Add TV Show Support to Curated Lists
-- This migration extends the curated lists feature to support both movies and TV shows
-- SAFE VERSION: Preserves existing data

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 108: Adding TV show support to curated lists...';

    -- Check if migration already applied
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'list_items') THEN
        RAISE NOTICE 'Migration 108 already applied (list_items table exists), skipping...';
        RETURN;
    END IF;

    -- Step 1: Create new generic list_items table to replace list_movies
    CREATE TABLE IF NOT EXISTS list_items (
        id SERIAL PRIMARY KEY,
        list_id INTEGER NOT NULL REFERENCES curated_lists(id) ON DELETE CASCADE,
        tmdb_id INTEGER NOT NULL,
        media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),
        trakt_id INTEGER,
        position INTEGER DEFAULT 0,
        added_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(list_id, tmdb_id, media_type)
    );

    -- Create indexes for performance
    CREATE INDEX IF NOT EXISTS list_items_list_id_idx ON list_items (list_id);
    CREATE INDEX IF NOT EXISTS list_items_tmdb_id_idx ON list_items (tmdb_id);
    CREATE INDEX IF NOT EXISTS list_items_media_type_idx ON list_items (media_type);
    CREATE INDEX IF NOT EXISTS list_items_position_idx ON list_items (list_id, position);

    -- Step 2: Migrate existing movie data from list_movies to list_items
    -- Check which columns exist in list_movies (migration 080 creates table without trakt_id and position)
    -- Handle all 4 combinations of column presence
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'trakt_id')
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'position') THEN
        -- Both columns exist (legacy migration 051 schema)
        RAISE NOTICE 'Migrating list_movies with both trakt_id and position columns';
        INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
        SELECT list_id, tmdb_id, 'movie', trakt_id, position, added_at
        FROM list_movies
        ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;
    ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'trakt_id')
          AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'position') THEN
        -- Only trakt_id exists
        RAISE NOTICE 'Migrating list_movies with trakt_id only (no position column)';
        INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
        SELECT list_id, tmdb_id, 'movie', trakt_id, 0, added_at
        FROM list_movies
        ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;
    ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'trakt_id')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'list_movies' AND column_name = 'position') THEN
        -- Only position exists
        RAISE NOTICE 'Migrating list_movies with position only (no trakt_id column)';
        INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
        SELECT list_id, tmdb_id, 'movie', NULL, position, added_at
        FROM list_movies
        ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;
    ELSE
        -- Neither column exists (migration 080 schema)
        RAISE NOTICE 'Migrating list_movies without trakt_id or position columns (migration 080 schema)';
        INSERT INTO list_items (list_id, tmdb_id, media_type, trakt_id, position, added_at)
        SELECT list_id, tmdb_id, 'movie', NULL, 0, added_at
        FROM list_movies
        ON CONFLICT (list_id, tmdb_id, media_type) DO NOTHING;
    END IF;

    -- Step 3: Create blocked_media table to replace blocked_movies and support TV shows
    CREATE TABLE IF NOT EXISTS blocked_media (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL,
        media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),
        title VARCHAR(500),
        reason TEXT,
        blocked_by VARCHAR(100),
        blocked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(tmdb_id, media_type)
    );

    -- Create indexes for blocked_media
    CREATE INDEX IF NOT EXISTS blocked_media_tmdb_id_idx ON blocked_media (tmdb_id);
    CREATE INDEX IF NOT EXISTS blocked_media_type_idx ON blocked_media (media_type);

    -- Step 4: Migrate existing blocked movies data
    INSERT INTO blocked_media (tmdb_id, media_type, title, reason, blocked_by, blocked_at)
    SELECT
        tmdb_id,
        'movie' AS media_type,
        title,
        reason,
        blocked_by,
        blocked_at
    FROM blocked_movies
    ON CONFLICT (tmdb_id, media_type) DO NOTHING;

    -- Step 5: Add media_type column to curated_lists to specify whether a list contains movies, TV shows, or both
    ALTER TABLE curated_lists
    ADD COLUMN IF NOT EXISTS media_type VARCHAR(10) DEFAULT 'movie' CHECK (media_type IN ('movie', 'tv', 'mixed'));

    -- Update existing lists to be movie-only by default
    UPDATE curated_lists
    SET media_type = 'movie'
    WHERE media_type IS NULL;

    -- Step 6: Add new settings for TV show lists
    INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
        ('curated_tv_lists_enabled', 'true', 'Enable curated TV show lists feature', 'features', false),
        ('curated_mixed_lists_enabled', 'true', 'Enable mixed content (movies and TV shows) lists', 'features', false)
    ON CONFLICT (key) DO NOTHING;

    -- Step 7: Create views for backward compatibility (optional)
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

    -- Step 8: Add some default TV show lists (inactive by default)
    INSERT INTO curated_lists (name, description, category, source_type, media_type, is_active, sort_order) VALUES
        ('Emmy Award Winners - Best Drama Series', 'Emmy Award winners for Outstanding Drama Series', 'awards', 'trakt', 'tv', false, 100),
        ('Emmy Award Winners - Best Comedy Series', 'Emmy Award winners for Outstanding Comedy Series', 'awards', 'trakt', 'tv', false, 101),
        ('Best TV Shows of the 2010s', 'Top rated TV shows from the 2010s', 'decades', 'trakt', 'tv', false, 102),
        ('Best TV Shows of the 2020s', 'Top rated TV shows from the 2020s', 'decades', 'trakt', 'tv', false, 103),
        ('IMDb Top 250 TV Shows', 'IMDb''s top 250 highest rated TV shows', 'collections', 'trakt', 'tv', false, 104),
        ('Netflix Originals', 'Popular Netflix Original series', 'streaming', 'trakt', 'tv', false, 105),
        ('HBO Must-Watch Series', 'Essential HBO series', 'streaming', 'trakt', 'tv', false, 106),
        ('Trending This Week - TV', 'Most popular TV shows this week', 'trending', 'trakt', 'tv', false, 107)
    ON CONFLICT DO NOTHING;

    RAISE NOTICE 'Migration 108 completed successfully: TV show support added to curated lists';

EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'Error in migration 108: %', SQLERRM;
        RAISE;
END;
$$;