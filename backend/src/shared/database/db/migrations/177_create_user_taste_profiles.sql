-- Migration 177: Cache structured taste profiles independently of AI summaries.
-- The structured profile is expensive to compute and should update at most
-- once per day per user.

CREATE TABLE IF NOT EXISTS public.user_taste_profiles (
  user_id       INTEGER     NOT NULL PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  profile_json  JSONB       NOT NULL,
  generated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
