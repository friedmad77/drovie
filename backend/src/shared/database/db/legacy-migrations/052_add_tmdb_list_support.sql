-- Add TMDB list support to curated lists feature
-- This migration adds fields to support both Trakt.tv and TMDB list sources

-- Add source type and TMDB list ID columns
ALTER TABLE curated_lists 
ADD COLUMN IF NOT EXISTS source_type VARCHAR(20) DEFAULT 'trakt',
ADD COLUMN IF NOT EXISTS tmdb_list_id INTEGER;

-- Add constraints for source type
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.constraint_column_usage 
        WHERE constraint_name = 'curated_lists_source_type_check'
    ) THEN
        ALTER TABLE curated_lists 
        ADD CONSTRAINT curated_lists_source_type_check 
        CHECK (source_type IN ('trakt', 'tmdb'));
    END IF;
END $$;

-- Create unique index on TMDB list ID
CREATE UNIQUE INDEX IF NOT EXISTS curated_lists_tmdb_list_id_idx 
ON curated_lists (tmdb_list_id) WHERE tmdb_list_id IS NOT NULL;

-- Update existing lists to have source_type = 'trakt' for clarity
UPDATE curated_lists SET source_type = 'trakt' WHERE source_type IS NULL;

-- Add some popular TMDB lists as examples (inactive by default)
INSERT INTO curated_lists (name, description, category, source_type, tmdb_list_id, is_active, sort_order) VALUES
    ('TMDB Top 250 Movies', 'IMDb Top 250 Movies from TMDB', 'collections', 'tmdb', 634, false, 50),
    ('TMDB Top 250 (Alternative)', 'IMDb Top 250 Movies (Alternative List)', 'collections', 'tmdb', 10265, false, 51),
    ('Marvel Live Action Movies', 'Live action Marvel comic book movies', 'collections', 'tmdb', 1, false, 52)
ON CONFLICT DO NOTHING;