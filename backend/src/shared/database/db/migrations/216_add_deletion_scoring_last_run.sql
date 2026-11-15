-- Migration: 216_add_deletion_scoring_last_run
-- Created: 2026-11-14
--
-- Deletion scoring rescored the whole library on every backend restart, so
-- every deploy cost a full-library walk even when the last run was minutes
-- old. The startup check guessed the last run from media_deletion_scores
-- (MIN vs MAX of last_calculated) and treated any gap over an hour as a
-- "partial" run; rows the run never rewrites (titles that left the library,
-- titles with no aggregated data) keep old timestamps, so the gap was
-- permanent and the guess always said "run now".
--
--   deletion_scoring_last_completed_at: ISO timestamp of the last full run
--     that finished (not cancelled). Empty until the first one.
--   deletion_scoring_rules_version: SCORING_RULES_VERSION in
--     scoringJobService.ts at that run. Bumping the constant forces one
--     rescore on the next start.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('deletion_scoring_last_completed_at', '', 'ISO timestamp of the last completed full deletion-score recalculation (drives the restart skip).', 'storage_management', false),
  ('deletion_scoring_rules_version', '', 'Scoring rules version used by the last completed recalculation. A newer version in code forces a rescore.', 'storage_management', false)
ON CONFLICT (key) DO NOTHING;
