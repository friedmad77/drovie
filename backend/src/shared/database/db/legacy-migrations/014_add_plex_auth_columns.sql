-- Migration 014: Add Plex Authentication Columns to Users Table
-- This migration adds the necessary columns for Plex-based authentication

-- Add Plex authentication columns to users table
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS plex_id VARCHAR(255);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS plex_uuid VARCHAR(255);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS title VARCHAR(255);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS thumb TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS plex_token TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_login TIMESTAMP;

-- Add indexes for performance
CREATE INDEX IF NOT EXISTS idx_users_plex_id ON public.users(plex_id) WHERE plex_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_is_admin ON public.users(is_admin);
CREATE INDEX IF NOT EXISTS idx_users_last_login ON public.users(last_login);

-- Add unique constraint on plex_id to prevent duplicate Plex users
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_plex_id ON public.users(plex_id) WHERE plex_id IS NOT NULL;