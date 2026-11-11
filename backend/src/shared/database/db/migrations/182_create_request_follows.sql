-- Migration: 182_create_request_follows
-- Lets a user "+1"/follow another user's movie or show request so they get
-- the media-available notification. Keyed by title (tmdb id), not by a
-- request row, so it survives request cancellation, duplicate request rows,
-- and re-requests.

CREATE TABLE IF NOT EXISTS request_follows (
    id                    SERIAL PRIMARY KEY,
    follower_user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_type          VARCHAR(16) NOT NULL,   -- 'movie' | 'show'
    media_id              INTEGER NOT NULL,        -- tmdb id (same id availability matches on)
    available_notified_at TIMESTAMPTZ,
    acknowledged_at       TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (follower_user_id, content_type, media_id)
);

CREATE INDEX IF NOT EXISTS idx_request_follows_media
    ON request_follows (content_type, media_id);
CREATE INDEX IF NOT EXISTS idx_request_follows_follower
    ON request_follows (follower_user_id);
