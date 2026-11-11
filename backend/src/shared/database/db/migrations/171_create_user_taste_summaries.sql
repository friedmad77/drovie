-- Migration 171: Create user_taste_summaries table.
-- Stores per-user, LLM-generated natural-language summaries of taste built
-- from the existing taste_signals + structured profile aggregation. One row
-- per user; updates in place when background regeneration fires after a
-- +10-signal delta from the last generation.

CREATE TABLE IF NOT EXISTS public.user_taste_summaries (
  user_id                     INTEGER       NOT NULL PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  summary_json                JSONB         NOT NULL,
  structured_profile          JSONB         NOT NULL,
  signal_count_at_generation  INTEGER       NOT NULL,
  model_used                  TEXT          NOT NULL,
  generated_at                TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  generation_duration_ms      INTEGER,
  token_usage                 JSONB
);

CREATE INDEX IF NOT EXISTS idx_user_taste_summaries_generated_at
  ON public.user_taste_summaries (generated_at DESC);
