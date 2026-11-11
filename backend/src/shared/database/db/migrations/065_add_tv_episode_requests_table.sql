-- Migration 065: Add TV Episode Requests Table for Episode-Level Status Tracking
-- This migration creates a normalized table to track individual episode requests
-- instead of treating TV show availability as a binary show-level status
-- NOTE: This migration only applies if tv_show_requests table exists (existing installations)

DO $$
BEGIN
    -- Check if tv_show_requests table exists
    IF NOT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'tv_show_requests'
    ) THEN
        RAISE NOTICE 'Migration 065 skipped: tv_show_requests table does not exist (fresh installation)';
        RETURN;
    END IF;

    RAISE NOTICE 'Migration 065: tv_show_requests table exists, proceeding with TV episode requests migration';

    -- Create the tv_episode_requests table
    EXECUTE '
    CREATE TABLE IF NOT EXISTS public.tv_episode_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tv_show_request_id UUID NOT NULL REFERENCES public.tv_show_requests(id) ON DELETE CASCADE,
        season_number INTEGER NOT NULL,
        episode_number INTEGER NOT NULL,
        episode_title VARCHAR(255),
        status VARCHAR(20) NOT NULL DEFAULT ''pending'',

        -- Availability tracking
        is_available_on_plex BOOLEAN NOT NULL DEFAULT false,
        available_at TIMESTAMP WITH TIME ZONE,
        plex_rating_key VARCHAR(50), -- Plex''s internal ID for the episode

        -- Download/acquisition tracking
        putio_file_id INTEGER,
        putio_download_started_at TIMESTAMP WITH TIME ZONE,
        putio_download_completed_at TIMESTAMP WITH TIME ZONE,
        putio_file_name VARCHAR(255),
        putio_file_size BIGINT,

        -- Request metadata
        requested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        requested_by UUID,
        notes TEXT,

        -- Timestamps
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

        -- Constraints
        UNIQUE(tv_show_request_id, season_number, episode_number)
    )';

    -- Create indexes for performance
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_show_id ON public.tv_episode_requests(tv_show_request_id)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_status ON public.tv_episode_requests(status)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_season_episode ON public.tv_episode_requests(season_number, episode_number)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_availability ON public.tv_episode_requests(is_available_on_plex)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_putio ON public.tv_episode_requests(putio_file_id) WHERE putio_file_id IS NOT NULL';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_requested_by ON public.tv_episode_requests(requested_by)';

    -- Create trigger for updating updated_at timestamp
    EXECUTE '
    CREATE OR REPLACE FUNCTION public.update_tv_episode_requests_updated_at()
    RETURNS TRIGGER AS $func$
    BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
    END;
    $func$ LANGUAGE plpgsql';

    EXECUTE 'DROP TRIGGER IF EXISTS trigger_update_tv_episode_requests_updated_at ON public.tv_episode_requests';
    EXECUTE 'CREATE TRIGGER trigger_update_tv_episode_requests_updated_at
        BEFORE UPDATE ON public.tv_episode_requests
        FOR EACH ROW EXECUTE FUNCTION public.update_tv_episode_requests_updated_at()';

    -- Add computed column to tv_show_requests for overall status calculation
    -- This will be updated via triggers when episode statuses change
    EXECUTE 'ALTER TABLE public.tv_show_requests
        ADD COLUMN IF NOT EXISTS computed_status VARCHAR(20) DEFAULT ''pending'',
        ADD COLUMN IF NOT EXISTS total_requested_episodes INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS available_episodes INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS pending_episodes INTEGER DEFAULT 0';

    -- Note: The rest of the migration (functions, triggers, data migration) is intentionally
    -- omitted for fresh installations since there are no existing tv_show_requests to migrate

    RAISE NOTICE 'Migration 065 completed: Added tv_episode_requests table with episode-level status tracking';

END;
$$;