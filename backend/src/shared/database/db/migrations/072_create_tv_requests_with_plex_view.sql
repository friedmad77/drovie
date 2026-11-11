-- Migration 072: Create tv_requests_with_plex view
-- Create updated tv_requests_with_plex view to use unified schema
-- Note: This view is created after migration 071 ensures plex_tv_shows table exists

-- Drop existing view first to avoid column type conflicts
DROP VIEW IF EXISTS public.tv_requests_with_plex;

-- Create updated tv_requests_with_plex view to use unified schema
CREATE VIEW public.tv_requests_with_plex AS
SELECT
    tv.id AS request_id,
    tv.tmdb_id,
    tv.show_title AS request_title,
    tv.first_air_date,
    'available' AS status, -- Simplified for now since individual episodes may have different statuses
    CASE WHEN pts.plex_rating_key IS NOT NULL THEN true ELSE false END AS is_available_on_plex,
    pts.plex_rating_key,
    pts.title AS plex_title,
    pts.year AS plex_year,
    pts.season_count,
    pts.episode_count,
    pts.synced_at AS plex_synced_at
FROM public.tv_shows tv
LEFT JOIN public.plex_tv_shows pts ON (
    tv.tmdb_id = pts.tmdb_id AND tv.tmdb_id IS NOT NULL
    OR lower(tv.show_title) = lower(pts.title) AND EXTRACT(year FROM tv.first_air_date) = pts.year::numeric
)
WHERE pts.is_active = true OR pts.is_active IS NULL;

DO $$
BEGIN
    RAISE NOTICE 'Migration 072 completed: Created tv_requests_with_plex view with unified schema';
END $$;