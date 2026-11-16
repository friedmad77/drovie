-- Migration: 221_add_kid_accounts
-- Created: 2026-11-16
--
-- Kid accounts (PLX-291). users.max_content_rating caps what a person sees in
-- Discover, search and lists, and what they can request: 'G', 'PG', 'PG-13'
-- or 'R' (TV maps across: TV-G, TV-PG, TV-14, TV-MA). NULL is no cap, and
-- admins are never capped. Titles with no US rating are hidden from a capped
-- account.
--
-- content_ratings caches each title's US rating, since shelf and search
-- payloads carry none. rating NULL means TMDB has no US rating.

-- UP migration
ALTER TABLE users ADD COLUMN IF NOT EXISTS max_content_rating VARCHAR(10);

CREATE TABLE IF NOT EXISTS content_ratings (
  media_type VARCHAR(10) NOT NULL,
  tmdb_id INTEGER NOT NULL,
  rating VARCHAR(20),
  fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (media_type, tmdb_id)
);
