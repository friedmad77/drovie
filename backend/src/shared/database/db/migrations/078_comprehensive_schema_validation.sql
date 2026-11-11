-- Migration 078: Comprehensive Schema Validation
-- This migration systematically validates and ensures all expected database elements exist
-- Addresses all remaining schema issues in a systematic approach

DO $$
BEGIN
    -- =====================================================
    -- REQUESTS TABLE VALIDATION
    -- =====================================================

    -- Ensure archived_at column exists (immediate fix for current error)
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'archived_at'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN archived_at TIMESTAMP;
        RAISE NOTICE 'Added archived_at column to requests table';
    END IF;

    -- Ensure auto_archived column exists
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'auto_archived'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN auto_archived BOOLEAN DEFAULT false;
        RAISE NOTICE 'Added auto_archived column to requests table';
    END IF;

    -- Ensure notification_sent column exists
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'notification_sent'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN notification_sent BOOLEAN DEFAULT false;
        RAISE NOTICE 'Added notification_sent column to requests table';
    END IF;

    -- Ensure estimated_size column exists
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'estimated_size'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN estimated_size BIGINT;
        RAISE NOTICE 'Added estimated_size column to requests table';
    END IF;

    -- Ensure quality_profile column exists
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'quality_profile'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN quality_profile VARCHAR(50);
        RAISE NOTICE 'Added quality_profile column to requests table';
    END IF;

    -- Ensure vote_average column exists
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'vote_average'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN vote_average NUMERIC(3,1) DEFAULT 0;
        RAISE NOTICE 'Added vote_average column to requests table';
    END IF;

    -- =====================================================
    -- TV_REQUESTS TABLE VALIDATION
    -- =====================================================

    -- Ensure tv_requests table exists
    CREATE TABLE IF NOT EXISTS public.tv_requests (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL,
        title VARCHAR(500) NOT NULL,
        overview TEXT,
        first_air_date DATE,
        poster_path VARCHAR(255),
        backdrop_path VARCHAR(255),
        status VARCHAR(20) DEFAULT 'pending',
        seasons_requested JSONB,
        episodes_requested JSONB,
        requestor_id INTEGER,
        requestor_email VARCHAR(255),
        approved_by INTEGER,
        approved_at TIMESTAMP,
        archived_at TIMESTAMP,
        auto_archived BOOLEAN DEFAULT false,
        notification_sent BOOLEAN DEFAULT false,
        plex_detected_at TIMESTAMP,
        plex_available BOOLEAN,
        plex_library_key VARCHAR(255),
        plex_last_checked TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
    );

    -- Add missing columns to tv_requests if they don't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'tv_requests'
        AND column_name = 'archived_at'
    ) THEN
        ALTER TABLE public.tv_requests ADD COLUMN archived_at TIMESTAMP;
        RAISE NOTICE 'Added archived_at column to tv_requests table';
    END IF;

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'tv_requests'
        AND column_name = 'auto_archived'
    ) THEN
        ALTER TABLE public.tv_requests ADD COLUMN auto_archived BOOLEAN DEFAULT false;
        RAISE NOTICE 'Added auto_archived column to tv_requests table';
    END IF;

    -- =====================================================
    -- TV_EPISODE_REQUESTS TABLE VALIDATION
    -- =====================================================

    -- Ensure tv_episode_requests table exists
    CREATE TABLE IF NOT EXISTS public.tv_episode_requests (
        id SERIAL PRIMARY KEY,
        tv_request_id INTEGER NOT NULL,
        season_number INTEGER NOT NULL,
        episode_number INTEGER NOT NULL,
        episode_title VARCHAR(500),
        status VARCHAR(20) DEFAULT 'pending',
        air_date DATE,
        plex_detected_at TIMESTAMP,
        plex_available BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (tv_request_id) REFERENCES public.tv_requests(id) ON DELETE CASCADE
    );

    -- Add episode_title column if it doesn't exist (addresses migration 065 fix)
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'tv_episode_requests'
        AND column_name = 'episode_title'
    ) THEN
        ALTER TABLE public.tv_episode_requests ADD COLUMN episode_title VARCHAR(500);
        RAISE NOTICE 'Added episode_title column to tv_episode_requests table';
    END IF;

    -- =====================================================
    -- USERS TABLE VALIDATION
    -- =====================================================

    -- Ensure all Plex authentication columns exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'last_activity'
    ) THEN
        ALTER TABLE public.users ADD COLUMN last_activity TIMESTAMP;
        RAISE NOTICE 'Added last_activity column to users table';
    END IF;

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'push_subscription'
    ) THEN
        ALTER TABLE public.users ADD COLUMN push_subscription JSONB;
        RAISE NOTICE 'Added push_subscription column to users table';
    END IF;

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'preferences'
    ) THEN
        ALTER TABLE public.users ADD COLUMN preferences JSONB DEFAULT '{}';
        RAISE NOTICE 'Added preferences column to users table';
    END IF;

    -- =====================================================
    -- SETTINGS TABLE VALIDATION
    -- =====================================================

    -- Ensure settings table exists with all expected columns
    CREATE TABLE IF NOT EXISTS public.settings (
        id SERIAL PRIMARY KEY,
        key VARCHAR(255) UNIQUE NOT NULL,
        value TEXT,
        description TEXT,
        category VARCHAR(100) DEFAULT 'general',
        is_sensitive BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- =====================================================
    -- API_RESPONSE_CACHE TABLE VALIDATION
    -- =====================================================

    -- Ensure api_response_cache table exists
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

    -- =====================================================
    -- AUDIT_LOGS TABLE VALIDATION
    -- =====================================================

    -- Ensure audit_logs table exists
    CREATE TABLE IF NOT EXISTS public.audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        event_type VARCHAR(100) NOT NULL,
        event_data JSONB,
        ip_address INET,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL
    );

    -- =====================================================
    -- INDEXES VALIDATION
    -- =====================================================

    -- Create missing indexes for requests table
    CREATE INDEX IF NOT EXISTS idx_requests_archived_at ON public.requests(archived_at);
    CREATE INDEX IF NOT EXISTS idx_requests_auto_archived ON public.requests(auto_archived);
    CREATE INDEX IF NOT EXISTS idx_requests_notification_sent ON public.requests(notification_sent);
    CREATE INDEX IF NOT EXISTS idx_requests_quality_profile ON public.requests(quality_profile);
    CREATE INDEX IF NOT EXISTS idx_requests_vote_average ON public.requests(vote_average);

    -- Create missing indexes for tv_requests table
    CREATE INDEX IF NOT EXISTS idx_tv_requests_tmdb_id ON public.tv_requests(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_status ON public.tv_requests(status);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_archived_at ON public.tv_requests(archived_at);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_auto_archived ON public.tv_requests(auto_archived);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_plex_available ON public.tv_requests(plex_available);

    -- Create missing indexes for tv_episode_requests table
    CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_tv_request_id ON public.tv_episode_requests(tv_request_id);
    CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_season_episode ON public.tv_episode_requests(season_number, episode_number);
    CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_status ON public.tv_episode_requests(status);
    CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_plex_available ON public.tv_episode_requests(plex_available);

    -- Create missing indexes for users table
    CREATE INDEX IF NOT EXISTS idx_users_last_activity ON public.users(last_activity);
    CREATE INDEX IF NOT EXISTS idx_users_created_at ON public.users(created_at);

    -- Create missing indexes for settings table
    CREATE INDEX IF NOT EXISTS idx_settings_key ON public.settings(key);
    CREATE INDEX IF NOT EXISTS idx_settings_category ON public.settings(category);

    -- Create missing indexes for api_response_cache table
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_cache_key ON public.api_response_cache(cache_key);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_cache_type ON public.api_response_cache(cache_type);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_expires_at ON public.api_response_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_api_response_cache_created_at ON public.api_response_cache(created_at);

    -- Create missing indexes for audit_logs table
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON public.audit_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON public.audit_logs(event_type);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_ip_address ON public.audit_logs(ip_address);

    RAISE NOTICE 'Migration 078 completed: Comprehensive schema validation ensures all expected database elements exist';

END;
$$;