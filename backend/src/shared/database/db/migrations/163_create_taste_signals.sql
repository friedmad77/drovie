-- Migration 163: Create taste_signals table for personalization (PlexDrop Phase 3)
-- Stores per-user taste signals (likes, dislikes, requests, watch history, survey picks)
-- that feed the /discover/for-you Band-2 aggregator.
--
-- Backfills implicit `requested` and `request_cancelled` signals from the existing
-- `requests` table so existing users get day-one personalization. Plex view-history
-- backfill happens on first authenticated taste-endpoint hit per user, not here
-- (requires per-user Plex token). See user_taste_preferences.watch_history_warmed_at.

CREATE TABLE IF NOT EXISTS public.taste_signals (
  user_id      INTEGER       NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tmdb_id      INTEGER       NOT NULL,
  media_type   VARCHAR(8)    NOT NULL CHECK (media_type IN ('movie', 'tv')),
  kind         VARCHAR(32)   NOT NULL CHECK (kind IN (
                  'like', 'dislike', 'watched', 'abandoned',
                  'requested', 'request_cancelled',
                  'watchlist_add', 'watchlist_remove',
                  'this_or_that_pick', 'this_or_that_drop'
                )),
  source       VARCHAR(16)   NOT NULL CHECK (source IN ('explicit', 'implicit', 'survey')),
  weight       NUMERIC(4, 3) NOT NULL CHECK (weight BETWEEN -1 AND 1),
  occurred_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, tmdb_id, media_type, kind, source)
);

CREATE INDEX IF NOT EXISTS idx_taste_signals_user_recency
  ON public.taste_signals (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_taste_signals_user_kind
  ON public.taste_signals (user_id, kind);

-- Backfill: every non-rejected movie request becomes a `requested` implicit signal.
-- Filters content_type IN ('movie', NULL) since legacy rows pre-date content_type.
-- ON CONFLICT DO NOTHING makes this idempotent if migration is re-run.
INSERT INTO public.taste_signals (user_id, tmdb_id, media_type, kind, source, weight, occurred_at)
SELECT
  user_id,
  tmdb_id,
  'movie',
  'requested',
  'implicit',
  0.600,
  COALESCE(requested_at, CURRENT_TIMESTAMP)
FROM public.requests
WHERE user_id IS NOT NULL
  AND tmdb_id IS NOT NULL
  AND (content_type = 'movie' OR content_type IS NULL)
  AND status != 'rejected'
ON CONFLICT DO NOTHING;

-- Rejected requests become a `request_cancelled` mild-negative signal.
INSERT INTO public.taste_signals (user_id, tmdb_id, media_type, kind, source, weight, occurred_at)
SELECT
  user_id,
  tmdb_id,
  'movie',
  'request_cancelled',
  'implicit',
  -0.200,
  COALESCE(requested_at, CURRENT_TIMESTAMP)
FROM public.requests
WHERE user_id IS NOT NULL
  AND tmdb_id IS NOT NULL
  AND (content_type = 'movie' OR content_type IS NULL)
  AND status = 'rejected'
ON CONFLICT DO NOTHING;
