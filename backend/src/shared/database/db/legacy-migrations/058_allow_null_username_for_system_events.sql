-- Fix PLX-86: Allow null username for system-generated audit events
-- System events like scheduler notifications don't have a user context

-- Remove NOT NULL constraint from username column to allow system events
ALTER TABLE user_audit_logs ALTER COLUMN username DROP NOT NULL;

-- Update existing system events that might have empty usernames
-- (This is safe as no existing data should have null usernames yet)