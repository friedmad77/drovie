-- Unify foreign-language filtering on the vote_count notability mechanism.
--
-- Search, discovery shelves, TV shelves, and For You now share one rule:
-- English (or unclassifiable) titles always pass; non-English titles must
-- clear a configurable TMDB vote_count floor. Movies and TV use separate
-- thresholds because TV vote counts run far lower.
--
--   min_foreign_vote_count     (movies) — added in migration 185, default 1000
--   min_foreign_tv_vote_count  (TV)     — added here, default 200
--
-- This retires the #117 allowlist mechanism. filter_foreign_content and
-- allowed_languages are no longer read by any code; removing the rows also
-- stops them rendering as dead controls in the admin Content Filtering UI.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('min_foreign_tv_vote_count', '200', 'Minimum TMDB vote count for non-English TV shows to appear in shelves (0 = allow all languages)', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;

DELETE FROM settings WHERE key IN ('filter_foreign_content', 'allowed_languages');
