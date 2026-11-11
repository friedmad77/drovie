-- Migration 169: Allow media_type='person' in taste_signals so users can
-- like/dislike actors. Used by the becauseYouLikeActor For-You shelf.

ALTER TABLE public.taste_signals
  DROP CONSTRAINT IF EXISTS taste_signals_media_type_check;

ALTER TABLE public.taste_signals
  ADD CONSTRAINT taste_signals_media_type_check
  CHECK (media_type IN ('movie', 'tv', 'person'));

CREATE INDEX IF NOT EXISTS idx_taste_signals_user_person
  ON public.taste_signals (user_id, media_type, kind)
  WHERE media_type = 'person';
