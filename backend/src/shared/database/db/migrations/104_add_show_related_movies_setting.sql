-- Add setting to enable/disable Related Movies section on movie details page

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('show_related_movies', 'true', 'Display related movies section on movie details page', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;
