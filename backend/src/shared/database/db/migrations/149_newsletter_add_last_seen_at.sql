-- Migration: Add last_seen_at column to newsletter_recipients
-- This tracks when each Plex user last connected to the server
-- Useful for identifying inactive users who might be unsubscribed from newsletters

ALTER TABLE newsletter_recipients
ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP;

-- Add index for sorting/filtering by activity
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_last_seen ON newsletter_recipients(last_seen_at DESC NULLS LAST);

COMMENT ON COLUMN newsletter_recipients.last_seen_at IS 'Timestamp when user last connected to the Plex server (from plex.tv shared_servers API)';
