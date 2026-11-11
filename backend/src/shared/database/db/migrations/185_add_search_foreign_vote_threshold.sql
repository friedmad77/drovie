-- Search foreign-language notability threshold.
-- Replaces the previously hardcoded English-only filter in /api/movies/search
-- and /api/movies/search/fast. English films always appear; non-English films
-- must have at least this many TMDB votes to show up, so well-known foreign
-- titles (Parasite, Amélie) pass while the obscure long tail is filtered out.
-- Set to 0 to allow all languages regardless of vote count.
--
-- Lives under 'content_filtering' so it renders automatically in the admin
-- Settings UI. The key intentionally avoids 'filter_' so it renders as a numeric
-- input rather than a boolean toggle (see SettingField.tsx).

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('min_foreign_vote_count', '1000', 'Minimum TMDB vote count for non-English films to appear in search results (0 = allow all languages)', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;
