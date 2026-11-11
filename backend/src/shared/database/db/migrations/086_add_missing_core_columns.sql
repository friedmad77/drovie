-- Migration 086: Add missing core columns to requests and tv_requests tables
-- Addresses production errors: column "release_date" and "torrent_count" do not exist

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 086: Adding missing core columns...';

    -- Add missing core movie metadata columns to requests table
    ALTER TABLE public.requests
    ADD COLUMN IF NOT EXISTS release_date DATE,
    ADD COLUMN IF NOT EXISTS runtime INTEGER,
    ADD COLUMN IF NOT EXISTS overview TEXT,
    ADD COLUMN IF NOT EXISTS genres JSONB,
    ADD COLUMN IF NOT EXISTS imdb_id VARCHAR(20),
    ADD COLUMN IF NOT EXISTS poster_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS backdrop_path VARCHAR(255);

    -- Add missing torrent availability columns to requests table (from legacy migration 010)
    ALTER TABLE public.requests
    ADD COLUMN IF NOT EXISTS torrent_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_best_quality VARCHAR(10),
    ADD COLUMN IF NOT EXISTS torrent_best_seeders INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_health_score INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_last_checked TIMESTAMP;

    -- Add missing torrent availability columns to tv_requests table
    ALTER TABLE public.tv_requests
    ADD COLUMN IF NOT EXISTS torrent_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_best_quality VARCHAR(10),
    ADD COLUMN IF NOT EXISTS torrent_best_seeders INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_health_score INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_last_checked TIMESTAMP;

    -- Add missing core TV metadata columns to tv_requests table
    ALTER TABLE public.tv_requests
    ADD COLUMN IF NOT EXISTS poster_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS backdrop_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS overview TEXT,
    ADD COLUMN IF NOT EXISTS first_air_date DATE,
    ADD COLUMN IF NOT EXISTS last_air_date DATE,
    ADD COLUMN IF NOT EXISTS number_of_seasons INTEGER,
    ADD COLUMN IF NOT EXISTS number_of_episodes INTEGER,
    ADD COLUMN IF NOT EXISTS genres JSONB;

    -- Create performance indexes
    CREATE INDEX IF NOT EXISTS idx_requests_release_date ON public.requests(release_date);
    CREATE INDEX IF NOT EXISTS idx_requests_torrent_availability ON public.requests(status, torrent_last_checked) WHERE status IN ('wanted', 'pending');
    CREATE INDEX IF NOT EXISTS idx_tv_requests_torrent_availability ON public.tv_requests(status, torrent_last_checked) WHERE status IN ('wanted', 'pending');

    RAISE NOTICE 'Migration 086 completed: Added missing core and torrent availability columns';

END;
$$;