-- Migration 085: Add missing availability_checker_enabled setting
-- Addresses issue where torrent availability checker toggle reverts to disabled

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 085: Adding availability_checker_enabled setting...';

    -- First ensure settings table exists with proper structure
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

    -- Create index on key column for performance
    CREATE INDEX IF NOT EXISTS idx_settings_key ON public.settings(key);
    CREATE INDEX IF NOT EXISTS idx_settings_category ON public.settings(category);

    -- Add availability_checker_enabled setting if it doesn't exist
    INSERT INTO public.settings (key, value, description, category)
    VALUES (
        'availability_checker_enabled',
        'false',
        'Enable automatic torrent availability checking',
        'workflow_config'
    )
    ON CONFLICT (key) DO NOTHING;

    -- Also add the interval and batch size settings if they don't exist
    INSERT INTO public.settings (key, value, description, category)
    VALUES (
        'availability_checker_interval_minutes',
        '240',
        'Minutes between availability checks',
        'workflow_config'
    )
    ON CONFLICT (key) DO NOTHING;

    INSERT INTO public.settings (key, value, description, category)
    VALUES (
        'availability_checker_batch_size',
        '10',
        'Number of requests to check in each batch',
        'workflow_config'
    )
    ON CONFLICT (key) DO NOTHING;

    RAISE NOTICE 'Migration 085 completed: availability_checker_enabled setting ensured';

END;
$$;