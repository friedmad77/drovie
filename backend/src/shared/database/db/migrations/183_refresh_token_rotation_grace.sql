-- Migration 183: Refresh token rotation grace window
-- Adds previous_token_hash + rotated_at to refresh_tokens so a concurrent or
-- retried refresh that races token rotation can still authenticate with the
-- just-replaced token for a short grace window (~60s) instead of getting a
-- hard 401 that logs the device out. Supports the PlexDrop tvOS/iOS clients.

ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS previous_token_hash VARCHAR(64);
ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMP;

-- Grace-window lookups match on previous_token_hash
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_previous_token_hash
    ON refresh_tokens(previous_token_hash);
