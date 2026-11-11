-- Migration: Add torrent scoring and file size configuration settings
-- This adds all necessary configuration settings for the intelligent torrent scoring engine,
-- including scoring weights and file size ranges for different media types

-- Scoring weight settings (must total 100)
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_scoring_quality_weight', '40', 'Weight for quality score (0-100)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_scoring_seeders_weight', '30', 'Weight for seeder count (0-100)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_scoring_size_weight', '15', 'Weight for file size optimization (0-100)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_scoring_source_weight', '15', 'Weight for source type (0-100)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- Bulk search configuration
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_bulk_concurrent_searches', '3', 'Concurrent Jackett searches for bulk operations', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_bulk_min_score', '60', 'Minimum score to auto-select torrent (0-100)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- File size ranges for movies
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_movie_min_size_gb', '1.5', 'Minimum file size for movies in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_movie_max_size_gb', '25', 'Maximum file size for movies in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_movie_optimal_size_gb', '8', 'Optimal file size for movies in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- File size ranges for TV episodes
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_episode_min_size_gb', '0.3', 'Minimum file size for TV episodes in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_episode_max_size_gb', '5', 'Maximum file size for TV episodes in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_episode_optimal_size_gb', '1.5', 'Optimal file size for TV episodes in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- File size ranges for season packs
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_season_min_size_gb', '5', 'Minimum file size for season packs in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_season_max_size_gb', '60', 'Maximum file size for season packs in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_season_optimal_size_gb', '15', 'Optimal file size for season packs in GB', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- Size filtering behavior
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_size_filter_mode', 'soft', 'How to handle size limits: strict (exclude) or soft (penalize score)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_size_penalty_factor', '0.5', 'Score multiplier for torrents outside size range (0.0-1.0)', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- TV show grouping settings
INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_tv_min_episodes_for_pack', '3', 'Minimum episodes from same season to consider season pack', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive)
VALUES
  ('torrent_tv_check_air_dates', 'true', 'Check if all episodes aired before attempting season pack search', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

-- Add helpful comment about scoring weights
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.settings
    WHERE key LIKE 'torrent_scoring_%_weight'
  ) THEN
    RAISE NOTICE 'Torrent scoring weights added. Ensure they total 100 for proper scoring.';
  END IF;
END $$;