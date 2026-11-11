-- Migration: 176_drop_legacy_tv_requests
-- TV episode requests have lived on the unified `requests` table (with
-- content_type='episode' joining to `tv_shows` via show_id) since the schema
-- consolidation. The legacy cluster — `tv_requests`, the dependent
-- `tv_requests_with_plex` view, and `tv_episode_requests` (which had a
-- cascading FK to tv_requests but was never populated post-migration) — is
-- empty in production. Drop all three.

DROP VIEW IF EXISTS public.tv_requests_with_plex;
DROP TABLE IF EXISTS public.tv_episode_requests;
DROP TABLE IF EXISTS public.tv_requests;
