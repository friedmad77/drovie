-- Migration 079: Force apply vote_average column fix
-- This migration specifically ensures the vote_average column exists
-- Addresses persistent production issue where migration 078 may not have applied

DO $$
BEGIN
    -- Force add vote_average column if missing
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'vote_average'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN vote_average NUMERIC(3,1) DEFAULT 0;
        RAISE NOTICE 'FORCE ADDED: vote_average column to requests table';
    ELSE
        RAISE NOTICE 'vote_average column already exists in requests table';
    END IF;

    -- Ensure the index exists too
    CREATE INDEX IF NOT EXISTS idx_requests_vote_average ON public.requests(vote_average);

    -- Double-check that the column now exists
    IF EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'vote_average'
    ) THEN
        RAISE NOTICE 'CONFIRMED: vote_average column exists in requests table';
    ELSE
        RAISE NOTICE 'ERROR: vote_average column still missing after attempted creation';
    END IF;

    RAISE NOTICE 'Migration 079 completed: Force applied vote_average column fix';

END;
$$;