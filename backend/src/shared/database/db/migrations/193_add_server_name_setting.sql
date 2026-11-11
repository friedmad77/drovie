-- Migration 193: Server name setting
-- Replaces the hardcoded "Dave's Plex" branding in emails, the newsletter and
-- the unsubscribe pages with one admin-configurable name. Blank = the
-- built-in default (DEFAULT_SERVER_NAME in serverNameService.ts).

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('server_name', '', 'Server name shown in emails, the newsletter and the unsubscribe page', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

-- The unified email templates (migration 124) were seeded signed "Dave".
-- Swap that sign-off for the {serverName} placeholder, but only where the
-- text still ends with the seeded sign-off, so edited templates are untouched.
UPDATE settings
SET value = regexp_replace(value, E'Best regards,\nDave$', E'Best regards,\n{serverName}'),
    updated_at = CURRENT_TIMESTAMP
WHERE key IN (
    'email_template_media_available_body_text',
    'email_template_media_request_ack_body_text',
    'email_template_admin_media_request_body_text'
  )
  AND value ~ E'Best regards,\nDave$';

-- Newsletter subject template seeded by migration 147.
UPDATE settings
SET value = 'What''s New on {server_name} - {date_range}',
    updated_at = CURRENT_TIMESTAMP
WHERE key = 'newsletter_subject_template'
  AND value = 'What''s New on Dave''s Plex - {date_range}';
