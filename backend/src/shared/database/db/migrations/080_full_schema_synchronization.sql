-- Migration 080: Full Schema Synchronization
-- This migration synchronizes production database with development schema
-- Addresses missing 63 migrations worth of database structure

DO $$
BEGIN
    RAISE NOTICE 'Starting full schema synchronization migration 080...';

    -- =====================================================
    -- MISSING TABLES CREATION
    -- =====================================================

    -- =====================================================
    -- FUNDAMENTAL TABLES (Required by Baseline Schema)
    -- =====================================================

    -- Create users table if missing (most fundamental table)
    CREATE TABLE IF NOT EXISTS public.users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        is_admin BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- Create requests table if missing (core functionality)
    CREATE TABLE IF NOT EXISTS public.requests (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL,
        title VARCHAR(500) NOT NULL,
        year INTEGER,
        status VARCHAR(50) DEFAULT 'pending',
        requested_by INTEGER NOT NULL,
        requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        approved_at TIMESTAMP,
        approved_by INTEGER,
        completed_at TIMESTAMP,
        notes TEXT,
        poster_path VARCHAR(255),
        backdrop_path VARCHAR(255),
        overview TEXT,
        runtime INTEGER,
        release_date DATE,
        genres JSONB,
        imdb_id VARCHAR(20),
        FOREIGN KEY (requested_by) REFERENCES public.users(id) ON DELETE CASCADE,
        FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE SET NULL
    );

    -- Create settings table if missing (fundamental table needed by many migrations)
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

    -- Note: tv_requests table is created by migration 078 with correct structure
    -- CREATE TABLE IF NOT EXISTS public.tv_requests (...) - handled by 078

    -- Note: TV show metadata is handled by plex_tv_shows table (created by legacy migrations)
    -- CREATE TABLE IF NOT EXISTS public.tv_shows (...) - superseded by plex_tv_shows

    -- =====================================================
    -- COMPLEX MISSING TABLES
    -- =====================================================

    -- Create active_requests view/table if missing
    CREATE TABLE IF NOT EXISTS public.active_requests (
        id SERIAL PRIMARY KEY,
        request_id INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE
    );

    -- Create blocked_movies table
    CREATE TABLE IF NOT EXISTS public.blocked_movies (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL UNIQUE,
        title VARCHAR(500) NOT NULL,
        reason TEXT,
        blocked_by INTEGER,
        blocked_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (blocked_by) REFERENCES public.users(id) ON DELETE SET NULL
    );

    -- Create curated_lists table
    CREATE TABLE IF NOT EXISTS public.curated_lists (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        created_by INTEGER NOT NULL,
        is_public BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE CASCADE
    );

    -- Create list_movies table
    CREATE TABLE IF NOT EXISTS public.list_movies (
        id SERIAL PRIMARY KEY,
        list_id INTEGER NOT NULL,
        tmdb_id INTEGER NOT NULL,
        added_at TIMESTAMP DEFAULT NOW(),
        added_by INTEGER,
        FOREIGN KEY (list_id) REFERENCES public.curated_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (added_by) REFERENCES public.users(id) ON DELETE SET NULL,
        UNIQUE(list_id, tmdb_id)
    );

    -- Create email_queue table
    CREATE TABLE IF NOT EXISTS public.email_queue (
        id SERIAL PRIMARY KEY,
        to_email VARCHAR(255) NOT NULL,
        subject VARCHAR(500) NOT NULL,
        body TEXT NOT NULL,
        template_name VARCHAR(100),
        template_data JSONB,
        status VARCHAR(20) DEFAULT 'pending',
        attempts INTEGER DEFAULT 0,
        max_attempts INTEGER DEFAULT 3,
        error_message TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        sent_at TIMESTAMP,
        failed_at TIMESTAMP
    );

    -- Create notifications table
    CREATE TABLE IF NOT EXISTS public.notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        type VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL,
        message TEXT,
        data JSONB,
        read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW(),
        read_at TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
    );

    -- Create plex_availability table
    CREATE TABLE IF NOT EXISTS public.plex_availability (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL UNIQUE,
        title VARCHAR(500),
        year INTEGER,
        is_available BOOLEAN NOT NULL DEFAULT false,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    -- Create plex_availability_logs table
    CREATE TABLE IF NOT EXISTS public.plex_availability_logs (
        id SERIAL PRIMARY KEY,
        request_id INTEGER NOT NULL,
        previous_status VARCHAR(50),
        new_status VARCHAR(50),
        plex_available_before BOOLEAN,
        plex_available_after BOOLEAN,
        library_key VARCHAR(255),
        checked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        error_message TEXT,
        FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE
    );

    -- Create push_subscriptions table
    CREATE TABLE IF NOT EXISTS public.push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        last_used TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
        UNIQUE(user_id, endpoint)
    );

    -- Create torrent_availability_logs table
    CREATE TABLE IF NOT EXISTS public.torrent_availability_logs (
        id SERIAL PRIMARY KEY,
        request_id INTEGER,
        tmdb_id INTEGER,
        search_query VARCHAR(500),
        torrent_count INTEGER DEFAULT 0,
        best_quality VARCHAR(50),
        best_seeders INTEGER DEFAULT 0,
        health_score INTEGER DEFAULT 0,
        checked_at TIMESTAMP DEFAULT NOW(),
        response_data JSONB,
        error_message TEXT,
        FOREIGN KEY (request_id) REFERENCES public.requests(id) ON DELETE CASCADE
    );

    -- Create tv_show_cache table
    CREATE TABLE IF NOT EXISTS public.tv_show_cache (
        id SERIAL PRIMARY KEY,
        tmdb_id INTEGER NOT NULL UNIQUE,
        title VARCHAR(500) NOT NULL,
        overview TEXT,
        poster_path VARCHAR(255),
        backdrop_path VARCHAR(255),
        first_air_date DATE,
        last_air_date DATE,
        status VARCHAR(50),
        seasons_data JSONB,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
    );

    -- Create user_audit_logs table
    CREATE TABLE IF NOT EXISTS public.user_audit_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER,
        username VARCHAR(255),
        event_type VARCHAR(50) NOT NULL,
        event_category VARCHAR(50) NOT NULL,
        event_data JSONB,
        ip_address INET,
        user_agent TEXT,
        session_id VARCHAR(255),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
    );

    -- Create user_notification_preferences table
    CREATE TABLE IF NOT EXISTS public.user_notification_preferences (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        email_enabled BOOLEAN DEFAULT true,
        push_enabled BOOLEAN DEFAULT false,
        notification_types JSONB DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
        UNIQUE(user_id)
    );

    -- =====================================================
    -- MISSING COLUMNS IN EXISTING TABLES
    -- =====================================================

    -- Add missing columns to requests table
    ALTER TABLE public.requests
    ADD COLUMN IF NOT EXISTS vote_average NUMERIC(3,1) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS auto_archived BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS estimated_size BIGINT,
    ADD COLUMN IF NOT EXISTS quality_profile VARCHAR(50),
    ADD COLUMN IF NOT EXISTS notification_sent BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS requestor_email VARCHAR(255),
    ADD COLUMN IF NOT EXISTS plex_movie_key TEXT,
    ADD COLUMN IF NOT EXISTS plex_detected_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS plex_available BOOLEAN,
    ADD COLUMN IF NOT EXISTS plex_library_key VARCHAR(255),
    ADD COLUMN IF NOT EXISTS plex_last_checked TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS release_date DATE,
    ADD COLUMN IF NOT EXISTS runtime INTEGER,
    ADD COLUMN IF NOT EXISTS overview TEXT,
    ADD COLUMN IF NOT EXISTS genres JSONB,
    ADD COLUMN IF NOT EXISTS imdb_id VARCHAR(20),
    ADD COLUMN IF NOT EXISTS poster_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS backdrop_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS torrent_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_best_quality VARCHAR(10),
    ADD COLUMN IF NOT EXISTS torrent_best_seeders INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_health_score INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_last_checked TIMESTAMP;

    -- Add missing columns to users table
    ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS last_activity TIMESTAMP,
    ADD COLUMN IF NOT EXISTS push_subscription JSONB,
    ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS plex_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS plex_uuid VARCHAR(255),
    ADD COLUMN IF NOT EXISTS title VARCHAR(255),
    ADD COLUMN IF NOT EXISTS thumb TEXT,
    ADD COLUMN IF NOT EXISTS plex_token TEXT,
    ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS last_login TIMESTAMP;

    -- Add missing columns to tv_requests table
    ALTER TABLE public.tv_requests
    ADD COLUMN IF NOT EXISTS auto_archived BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS notification_sent BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS poster_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS backdrop_path VARCHAR(255),
    ADD COLUMN IF NOT EXISTS overview TEXT,
    ADD COLUMN IF NOT EXISTS first_air_date DATE,
    ADD COLUMN IF NOT EXISTS last_air_date DATE,
    ADD COLUMN IF NOT EXISTS number_of_seasons INTEGER,
    ADD COLUMN IF NOT EXISTS number_of_episodes INTEGER,
    ADD COLUMN IF NOT EXISTS genres JSONB,
    ADD COLUMN IF NOT EXISTS torrent_count INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_best_quality VARCHAR(10),
    ADD COLUMN IF NOT EXISTS torrent_best_seeders INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_health_score INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS torrent_last_checked TIMESTAMP;

    -- =====================================================
    -- INDEXES FOR PERFORMANCE
    -- =====================================================

    -- Requests table indexes
    CREATE INDEX IF NOT EXISTS idx_requests_vote_average ON public.requests(vote_average);
    CREATE INDEX IF NOT EXISTS idx_requests_auto_archived ON public.requests(auto_archived);
    CREATE INDEX IF NOT EXISTS idx_requests_estimated_size ON public.requests(estimated_size);
    CREATE INDEX IF NOT EXISTS idx_requests_quality_profile ON public.requests(quality_profile);
    CREATE INDEX IF NOT EXISTS idx_requests_notification_sent ON public.requests(notification_sent);
    CREATE INDEX IF NOT EXISTS idx_requests_archived_at ON public.requests(archived_at);
    CREATE INDEX IF NOT EXISTS idx_requests_plex_available ON public.requests(plex_available);
    CREATE INDEX IF NOT EXISTS idx_requests_plex_last_checked ON public.requests(plex_last_checked);

    -- Blocked movies indexes
    CREATE INDEX IF NOT EXISTS idx_blocked_movies_tmdb_id ON public.blocked_movies(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_blocked_movies_blocked_by ON public.blocked_movies(blocked_by);
    CREATE INDEX IF NOT EXISTS idx_blocked_movies_blocked_at ON public.blocked_movies(blocked_at);

    -- Email queue indexes
    CREATE INDEX IF NOT EXISTS idx_email_queue_status ON public.email_queue(status);
    CREATE INDEX IF NOT EXISTS idx_email_queue_created_at ON public.email_queue(created_at);
    CREATE INDEX IF NOT EXISTS idx_email_queue_to_email ON public.email_queue(to_email);

    -- Notifications indexes
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_type ON public.notifications(type);
    CREATE INDEX IF NOT EXISTS idx_notifications_read ON public.notifications(read);
    CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON public.notifications(created_at);

    -- Plex availability indexes
    CREATE INDEX IF NOT EXISTS idx_plex_availability_tmdb_id ON public.plex_availability(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_plex_availability_is_available ON public.plex_availability(is_available);
    CREATE INDEX IF NOT EXISTS idx_plex_availability_updated_at ON public.plex_availability(updated_at);

    -- Plex availability logs indexes
    CREATE INDEX IF NOT EXISTS idx_plex_availability_logs_request_id ON public.plex_availability_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_plex_availability_logs_checked_at ON public.plex_availability_logs(checked_at);

    -- Torrent availability logs indexes
    CREATE INDEX IF NOT EXISTS idx_torrent_availability_logs_request_id ON public.torrent_availability_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_torrent_availability_logs_checked_at ON public.torrent_availability_logs(checked_at);

    -- TV show cache indexes
    CREATE INDEX IF NOT EXISTS idx_tv_show_cache_tmdb_id ON public.tv_show_cache(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_tv_show_cache_updated_at ON public.tv_show_cache(updated_at);

    -- User audit logs indexes
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_user_id ON public.user_audit_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_event_type ON public.user_audit_logs(event_type);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_event_category ON public.user_audit_logs(event_category);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_created_at ON public.user_audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_username ON public.user_audit_logs(username);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_ip_address ON public.user_audit_logs(ip_address);
    CREATE INDEX IF NOT EXISTS idx_user_audit_logs_user_time ON public.user_audit_logs(user_id, created_at DESC);

    -- Users table indexes (comprehensive)
    CREATE INDEX IF NOT EXISTS idx_users_username ON public.users(username);
    CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
    CREATE INDEX IF NOT EXISTS idx_users_is_admin ON public.users(is_admin);
    CREATE INDEX IF NOT EXISTS idx_users_created_at ON public.users(created_at);
    CREATE INDEX IF NOT EXISTS idx_users_last_activity ON public.users(last_activity);
    CREATE INDEX IF NOT EXISTS idx_users_last_login ON public.users(last_login);

    CREATE INDEX IF NOT EXISTS idx_requests_tmdb_id ON public.requests(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON public.requests(status);
    CREATE INDEX IF NOT EXISTS idx_requests_user_id ON public.requests(user_id);
    CREATE INDEX IF NOT EXISTS idx_requests_requested_at ON public.requests(requested_at);
    CREATE INDEX IF NOT EXISTS idx_requests_year ON public.requests(year);

    CREATE INDEX IF NOT EXISTS idx_tv_requests_tmdb_id ON public.tv_requests(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_status ON public.tv_requests(status);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_requestor_id ON public.tv_requests(requestor_id);
    CREATE INDEX IF NOT EXISTS idx_tv_requests_created_at ON public.tv_requests(created_at);

    -- tv_shows indexes - handled by plex_tv_shows table instead
    -- CREATE INDEX IF NOT EXISTS idx_tv_shows_tmdb_id ON public.tv_shows(tmdb_id);
    -- CREATE INDEX IF NOT EXISTS idx_tv_shows_title ON public.tv_shows(title);
    -- CREATE INDEX IF NOT EXISTS idx_tv_shows_updated_at ON public.tv_shows(updated_at);

    -- Settings table indexes
    CREATE INDEX IF NOT EXISTS idx_settings_key ON public.settings(key);
    CREATE INDEX IF NOT EXISTS idx_settings_category ON public.settings(category);

    RAISE NOTICE 'Migration 080 completed: Full schema synchronization successful';
    RAISE NOTICE 'Added missing tables, columns, and indexes to match development schema';

END;
$$;