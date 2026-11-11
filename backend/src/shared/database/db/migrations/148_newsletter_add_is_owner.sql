-- Migration: Add is_owner column to newsletter_recipients
-- This allows tracking which recipient is the server owner for visual indicators
-- Server owners are excluded from newsletters by default (they manage the server)

ALTER TABLE newsletter_recipients
ADD COLUMN IF NOT EXISTS is_owner BOOLEAN DEFAULT false;

-- Add index for quick owner lookups
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_owner ON newsletter_recipients(is_owner) WHERE is_owner = true;
