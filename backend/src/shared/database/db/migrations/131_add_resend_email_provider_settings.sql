-- Migration: Add Resend email provider settings
-- This migration adds settings to support Resend.com as an email provider alongside SMTP

-- Add email provider selection setting (default to SMTP for backward compatibility)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('email_provider', 'smtp', 'Email provider: smtp or resend', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add Resend API key setting (sensitive - will be masked in API responses)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('resend_api_key', '', 'Resend.com API key for sending emails', 'email_config', true)
ON CONFLICT (key) DO NOTHING;

-- Add Resend template ID settings
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('resend_template_media_available', '', 'Resend template ID for media available notifications', 'email_config', false),
  ('resend_template_request_acknowledgment', '', 'Resend template ID for request acknowledgment emails', 'email_config', false),
  ('resend_template_admin_new_request', '', 'Resend template ID for admin new request notifications', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add cached verified domains setting (comma-separated list)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('resend_verified_domains', '', 'Cached list of verified Resend domains (comma-separated)', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add Resend from email setting (separate from SMTP to allow different configurations)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('resend_from_email', '', 'From email address for Resend (must be from verified domain)', 'email_config', false),
  ('resend_from_name', 'Plex Request App', 'From name for Resend emails', 'email_config', false)
ON CONFLICT (key) DO NOTHING;
