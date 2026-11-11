-- Migration 173: Realign existing 'watched' rows with the new
-- IMPLICIT_WEIGHTS.watched value (0.7). Only rows still holding the
-- original 0.4 default are touched.

UPDATE public.taste_signals
SET weight = 0.700
WHERE kind = 'watched'
  AND weight = 0.400;
