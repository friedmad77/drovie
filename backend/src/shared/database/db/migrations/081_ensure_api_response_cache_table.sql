-- Migration 081: Ensure API Response Cache Table
-- Targeted fix for missing api_response_cache table in production

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 081: Ensure API response cache table exists...';

    -- Create api_response_cache table if it doesn't exist
    CREATE TABLE IF NOT EXISTS public.api_response_cache (
        id SERIAL PRIMARY KEY,
        cache_key VARCHAR(255) NOT NULL UNIQUE,
        cache_type VARCHAR(50) NOT NULL,
        response_data JSONB NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        metadata JSONB DEFAULT '{}',
        version INTEGER DEFAULT 1
    );

    -- Create indexes for api_response_cache table
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_cache_key ON public.api_response_cache(cache_key);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_cache_type ON public.api_response_cache(cache_type);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_expires_at ON public.api_response_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_created_at ON public.api_response_cache(created_at);

    RAISE NOTICE 'Migration 081 completed: API response cache table ensured';

END;
$$;