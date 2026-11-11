-- Add Sentry error monitoring configuration settings
-- These settings allow admins to configure Sentry error tracking from the UI

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('sentry_enabled', 'true', 'Enable Sentry error and log monitoring', 'monitoring', false),
  ('sentry_backend_dsn', '', 'Sentry DSN for backend (Node.js) - get from Sentry project settings', 'monitoring', true),
  ('sentry_frontend_dsn', '', 'Sentry DSN for frontend (React) - get from Sentry project settings', 'monitoring', true),
  ('sentry_environment', 'production', 'Sentry environment tag (e.g., production, staging, development)', 'monitoring', false),
  ('sentry_traces_sample_rate', '0.1', 'Performance transaction sampling rate (0.0-1.0, where 0.1 = 10%)', 'monitoring', false),
  ('sentry_log_level', 'warning', 'Minimum log level to send to Sentry (warning or error)', 'monitoring', false),
  ('sentry_replay_sample_rate', '0.1', 'Session replay sampling rate for normal sessions (0.0-1.0)', 'monitoring', false),
  ('sentry_replay_on_error_rate', '1.0', 'Session replay rate when an error occurs (0.0-1.0, recommend 1.0)', 'monitoring', false)
ON CONFLICT (key) DO NOTHING;
