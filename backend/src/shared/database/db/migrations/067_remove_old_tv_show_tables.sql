-- Migration 067: Remove old TV show tables and triggers
-- Clean up legacy TV show infrastructure after unified schema migration
-- PLX-117

-- Step 1: Drop existing view first to avoid column type conflicts
DROP VIEW IF EXISTS public.tv_requests_with_plex;

-- Step 2: Remove triggers first (to avoid dependency issues)
DROP TRIGGER IF EXISTS update_tv_show_requests_computed_status ON public.tv_show_requests;
DROP TRIGGER IF EXISTS update_tv_episode_requests_computed_status ON public.tv_episode_requests;

-- Step 3: Remove trigger functions
DROP FUNCTION IF EXISTS update_tv_show_computed_status();
DROP FUNCTION IF EXISTS update_tv_episode_computed_status();

-- Step 4: Drop foreign key constraints and indexes on tv_episode_requests
DROP INDEX IF EXISTS idx_tv_episode_requests_tv_show_request_id;
DROP INDEX IF EXISTS idx_tv_episode_requests_season_episode;
DROP INDEX IF EXISTS idx_tv_episode_requests_status;

-- Step 5: Drop tv_episode_requests table
DROP TABLE IF EXISTS public.tv_episode_requests;

-- Step 6: Drop indexes on tv_show_requests  
DROP INDEX IF EXISTS idx_tv_show_requests_tmdb_id;
DROP INDEX IF EXISTS idx_tv_show_requests_status;
DROP INDEX IF EXISTS idx_tv_show_requests_requested_by;
DROP INDEX IF EXISTS idx_tv_show_requests_computed_status;

-- Step 7: Drop tv_show_requests table
DROP TABLE IF EXISTS public.tv_show_requests;

-- Step 8: Clean up any remaining TV show related views or functions
DROP VIEW IF EXISTS tv_show_requests_with_episodes;
DROP FUNCTION IF EXISTS get_tv_show_episode_count(UUID);

DO $$
BEGIN
    RAISE NOTICE 'Migration 067 completed: Old TV show tables and triggers removed';
    RAISE NOTICE 'The following have been cleaned up:';
    RAISE NOTICE '- tv_show_requests table and indexes';
    RAISE NOTICE '- tv_episode_requests table and indexes';
    RAISE NOTICE '- TV show computed status triggers and functions';
    RAISE NOTICE 'Unified schema migration is now complete!';
END $$;