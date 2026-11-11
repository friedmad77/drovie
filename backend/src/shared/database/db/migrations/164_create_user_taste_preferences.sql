-- Migration 164: Create user_taste_preferences for personalization controls (PlexDrop Phase 3)
-- Per-user knobs: muted/boosted genres, master kill switch, and the one-shot
-- watch-history warmup tracker (set by the personalization service the first
-- time a user hits any taste endpoint after Phase 3 ships).

CREATE TABLE IF NOT EXISTS public.user_taste_preferences (
  user_id                   INTEGER   PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  muted_genre_ids           INTEGER[] NOT NULL DEFAULT '{}',
  boosted_genre_ids         INTEGER[] NOT NULL DEFAULT '{}',
  personalization_enabled   BOOLEAN   NOT NULL DEFAULT TRUE,
  watch_history_warmed_at   TIMESTAMP,
  updated_at                TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
