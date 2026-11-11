-- Foreign-language content filtering for discovery and For You shelves.
-- filter_foreign_content: master on/off toggle (default on).
-- allowed_languages: comma-separated ISO 639-1 codes kept when filtering is on.
-- Both live under the existing 'content_filtering' category so they render
-- automatically in the admin Settings UI alongside filter_adult_content.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('filter_foreign_content', 'true', 'Filter foreign-language titles from discovery and For You shelves', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('allowed_languages', 'en', 'Comma-separated ISO 639-1 language codes allowed in shelves when foreign filtering is on (e.g. en,es,fr)', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;
