-- Migration 150: Newsletter unsubscribe feature
-- Adds newsletter preference for app users and unsubscribe tokens for non-app users

-- Enable pgcrypto extension for gen_random_bytes() function
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================
-- 1. Add newsletter preference to user_notification_preferences for app users
-- ============================================
ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS email_newsletter BOOLEAN DEFAULT true;

-- ============================================
-- 2. Add unsubscribe token to newsletter_recipients for non-app users
-- ============================================
-- Add unsubscribe_token column (nullable initially)
ALTER TABLE newsletter_recipients
ADD COLUMN IF NOT EXISTS unsubscribe_token VARCHAR(64);

-- Generate tokens for existing recipients that don't have one
UPDATE newsletter_recipients
SET unsubscribe_token = encode(gen_random_bytes(32), 'hex')
WHERE unsubscribe_token IS NULL;

-- Now make token NOT NULL after populating
ALTER TABLE newsletter_recipients
ALTER COLUMN unsubscribe_token SET NOT NULL;

-- Add unique constraint for token lookups
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'newsletter_recipients_unsubscribe_token_key'
    ) THEN
        ALTER TABLE newsletter_recipients
        ADD CONSTRAINT newsletter_recipients_unsubscribe_token_key UNIQUE (unsubscribe_token);
    END IF;
END $$;

-- Index for fast token lookups
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_token
ON newsletter_recipients(unsubscribe_token);

-- ============================================
-- 3. Set default token constraint for new records
-- ============================================
-- Create a function to generate token on insert
CREATE OR REPLACE FUNCTION generate_unsubscribe_token()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.unsubscribe_token IS NULL THEN
        NEW.unsubscribe_token = encode(gen_random_bytes(32), 'hex');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-generate tokens on insert
DROP TRIGGER IF EXISTS generate_unsubscribe_token_trigger ON newsletter_recipients;
CREATE TRIGGER generate_unsubscribe_token_trigger
    BEFORE INSERT ON newsletter_recipients
    FOR EACH ROW
    EXECUTE FUNCTION generate_unsubscribe_token();
