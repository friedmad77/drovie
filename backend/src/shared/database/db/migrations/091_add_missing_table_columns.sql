-- Add missing columns that are causing 500 errors in production
-- These columns are referenced in the code but missing from the database schema

-- Add missing columns to push_subscriptions table
ALTER TABLE push_subscriptions
ADD COLUMN IF NOT EXISTS user_agent TEXT,
ADD COLUMN IF NOT EXISTS user_id_int INTEGER;

-- TV show cache table already has all required columns
-- This section is no longer needed as the table structure is already correct