-- Test migration to verify migration system is working properly
-- This migration adds a test comment to validate migration system fixes

-- Add a test setting to validate migration system
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('migration_system_test', 'working', 'Test setting to verify migration system functionality', 'system_test', false)
ON CONFLICT (key) DO NOTHING;