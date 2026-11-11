-- Migration: Add event_name column to webhook_logs table
-- This allows tracking of Plex event types (media.scrobble, library.new, etc.)

-- Add event_name column to webhook_logs table
ALTER TABLE webhook_logs
ADD COLUMN IF NOT EXISTS event_name VARCHAR(100);

-- Create index for event_name queries
CREATE INDEX IF NOT EXISTS idx_webhook_logs_event_name ON webhook_logs(event_name);

-- Add comment
COMMENT ON COLUMN webhook_logs.event_name IS 'Plex event type (e.g., media.scrobble, library.new) or null for non-event webhooks';

