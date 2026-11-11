-- Migration 147: Newsletter feature settings and tables
-- Periodic newsletter emails sent to Plex users featuring recently added content,
-- discover highlights, and app promotion.

-- ============================================
-- Newsletter Settings
-- ============================================
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('newsletter_enabled', 'false', 'Enable automatic newsletter emails', 'newsletter', false),
  ('newsletter_frequency_days', '7', 'Days between newsletter sends', 'newsletter', false),
  ('newsletter_lookback_days', '7', 'Days to look back for recently added content', 'newsletter', false),
  ('newsletter_last_sent_at', '', 'Timestamp of last newsletter send', 'newsletter', false),
  ('newsletter_max_movies', '8', 'Maximum recently added movies to include', 'newsletter', false),
  ('newsletter_max_tv_shows', '6', 'Maximum recently added TV shows to include', 'newsletter', false),
  ('newsletter_max_highlights', '5', 'Maximum discover highlights to include', 'newsletter', false),
  ('newsletter_highlight_sources', '["streaming","trending"]', 'Data sources for discover highlights (JSON array)', 'newsletter', false),
  ('newsletter_subject_template', 'What''s New on Dave''s Plex - {date_range}', 'Email subject line template', 'newsletter', false)
ON CONFLICT (key) DO NOTHING;

-- ============================================
-- Newsletter Send History Table
-- Tracks each newsletter send operation
-- ============================================
CREATE TABLE IF NOT EXISTS newsletter_sends (
  id SERIAL PRIMARY KEY,
  sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'completed', 'failed')),
  error_message TEXT,

  -- Content summary (for history display)
  movies_included INTEGER DEFAULT 0,
  tv_shows_included INTEGER DEFAULT 0,
  highlights_included INTEGER DEFAULT 0,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for querying recent sends
CREATE INDEX IF NOT EXISTS idx_newsletter_sends_sent_at
  ON newsletter_sends(sent_at DESC);

-- Index for filtering by status
CREATE INDEX IF NOT EXISTS idx_newsletter_sends_status
  ON newsletter_sends(status);

-- ============================================
-- Newsletter Recipients Table
-- Synced from Plex server users with subscription management
-- ============================================
CREATE TABLE IF NOT EXISTS newsletter_recipients (
  id SERIAL PRIMARY KEY,
  plex_user_id VARCHAR(255) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL,
  username VARCHAR(255),
  display_name VARCHAR(255),
  thumb VARCHAR(500),

  -- Subscription status
  is_subscribed BOOLEAN DEFAULT true,
  unsubscribed_at TIMESTAMP,

  -- App user tracking (for dynamic promo content)
  is_app_user BOOLEAN DEFAULT false,
  app_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,

  -- Sync metadata
  last_synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for filtering subscribed recipients
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_subscribed
  ON newsletter_recipients(is_subscribed);

-- Index for finding by app user
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_app_user
  ON newsletter_recipients(app_user_id);

-- ============================================
-- Auto-update timestamp trigger
-- ============================================
CREATE OR REPLACE FUNCTION update_newsletter_sends_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_newsletter_sends_updated_at ON newsletter_sends;
CREATE TRIGGER update_newsletter_sends_updated_at
    BEFORE UPDATE ON newsletter_sends
    FOR EACH ROW
    EXECUTE FUNCTION update_newsletter_sends_updated_at();

CREATE OR REPLACE FUNCTION update_newsletter_recipients_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_newsletter_recipients_updated_at ON newsletter_recipients;
CREATE TRIGGER update_newsletter_recipients_updated_at
    BEFORE UPDATE ON newsletter_recipients
    FOR EACH ROW
    EXECUTE FUNCTION update_newsletter_recipients_updated_at();
