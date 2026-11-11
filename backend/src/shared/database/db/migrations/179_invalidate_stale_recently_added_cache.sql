-- One-time invalidation of recently_added_plex_enriched cache entries.
--
-- The /api/movies/plex/recently-added endpoint used to derive each movie's
-- TMDB id from a fuzzy title search, which would land on the wrong movie for
-- sequels, foreign titles, and shared subtitles. The endpoint now uses Plex's
-- GUID-derived tmdb_id directly. Any cached enriched payloads written before
-- this fix still carry the wrong ids and posters — clear them so the next
-- request rebuilds with correct data.
--
-- Similar invalidation isn't needed for continue-watching (no shared cache).

DELETE FROM api_response_cache
WHERE cache_key = 'recently_added_plex_enriched';
