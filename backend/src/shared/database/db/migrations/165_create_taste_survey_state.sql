-- Migration 165: Create taste_survey_state for "This or That" cold-start + weekly cap
-- (PlexDrop Phase 3). Tracks how many survey pairs each user has answered this
-- week so the weekly card respects its 5-tap cap.

CREATE TABLE IF NOT EXISTS public.taste_survey_state (
  user_id            INTEGER   PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  week_start         DATE      NOT NULL,
  picks_this_week    INTEGER   NOT NULL DEFAULT 0,
  last_pair_seen_at  TIMESTAMP
);
