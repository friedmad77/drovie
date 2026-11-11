-- Migration: Remove unused content filtering settings
-- These settings were added but the filtering logic was never implemented.
-- Only filter_adult_content is actually used (for TMDB API include_adult param).

DELETE FROM settings WHERE key = 'content_filter_enabled';
DELETE FROM settings WHERE key = 'content_filter_max_rating';
DELETE FROM settings WHERE key = 'content_filter_genres_blocked';
