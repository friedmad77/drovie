-- Add missing SMTP email configuration settings
-- These settings are required by emailService.getEmailConfig() but were missing from the database

-- SMTP Server Configuration
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('smtp_host', '', 'SMTP server hostname (e.g., smtp.gmail.com)', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('smtp_port', '587', 'SMTP server port (587 for STARTTLS, 465 for SSL)', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('smtp_secure', 'false', 'Use SSL/TLS connection (true for port 465, false for port 587 with STARTTLS)', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

-- SMTP Authentication
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('smtp_username', '', 'SMTP authentication username (often your email address)', 'email_config', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('smtp_password', '', 'SMTP authentication password or app password', 'email_config', true)
ON CONFLICT (key) DO NOTHING;

-- Email From Information
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('email_from_name', 'Plex Request App', 'Display name for outgoing emails', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('email_from_address', '', 'From email address for outgoing emails', 'email_config', false)
ON CONFLICT (key) DO NOTHING;