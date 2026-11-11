-- Migration 007: Plex-Centric Workflow
-- Convert status enum to wanted/acquiring/available
-- Add notification and archiving fields

-- First, add new columns with default values
ALTER TABLE public.requests 
ADD COLUMN IF NOT EXISTS notification_sent BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS notification_sent_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS requestor_email VARCHAR(255);

-- Update status values to new Plex-centric ones
-- COMMENTED OUT TO PRESERVE EXISTING STATUS VALUES IN PRODUCTION
-- UPDATE requests 
-- SET status = CASE 
--     WHEN status = 'pending' THEN 'wanted'
--     WHEN status = 'approved' THEN 'acquiring'
--     WHEN status = 'downloaded' THEN 'available'
--     WHEN status = 'rejected' THEN 'rejected'
--     ELSE status
-- END;

-- Create notification preferences settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('email_notifications_enabled', 'true', 'Enable email notifications for users', 'email_config', false),
    ('smtp_host', '', 'SMTP server hostname for sending emails', 'email_config', false),
    ('smtp_port', '587', 'SMTP server port (587 for TLS, 465 for SSL, 25 for plain)', 'email_config', false),
    ('smtp_secure', 'true', 'Use TLS/SSL for SMTP connection', 'email_config', false),
    ('smtp_username', '', 'SMTP authentication username', 'email_config', true),
    ('smtp_password', '', 'SMTP authentication password', 'email_config', true),
    ('email_from_name', 'Plex Request App', 'Display name for outgoing emails', 'email_config', false),
    ('email_from_address', '', 'From email address for notifications', 'email_config', false),
    ('plex_auto_detection_enabled', 'true', 'Automatically detect when movies are added to Plex', 'plex_config', false),
    ('plex_scan_interval_minutes', '15', 'How often to scan Plex for new content (in minutes)', 'plex_config', false),
    ('auto_archive_after_hours', '24', 'Hours to wait before auto-archiving available requests', 'workflow_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add indexes for new fields
CREATE INDEX IF NOT EXISTS idx_requests_notification_sent ON public.requests(notification_sent);
CREATE INDEX IF NOT EXISTS idx_requests_archived_at ON public.requests(archived_at);
CREATE INDEX IF NOT EXISTS idx_requests_requestor_email ON public.requests(requestor_email);

-- Create a view for active (non-archived) requests
CREATE OR REPLACE VIEW active_requests AS
SELECT * FROM requests 
WHERE archived_at IS NULL;

-- Create a notifications table for persistent in-app notifications
CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    request_id INTEGER REFERENCES requests(id) ON DELETE CASCADE,
    type VARCHAR(50) NOT NULL, -- 'movie_available', 'request_approved', etc.
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    read_at TIMESTAMP
);

-- Add indexes for notifications
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(read);
CREATE INDEX IF NOT EXISTS idx_notifications_type ON notifications(type);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at);

-- Create email queue table for reliable email delivery
CREATE TABLE IF NOT EXISTS email_queue (
    id SERIAL PRIMARY KEY,
    to_email VARCHAR(255) NOT NULL,
    to_name VARCHAR(255),
    subject VARCHAR(255) NOT NULL,
    body_text TEXT,
    body_html TEXT,
    request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,
    status VARCHAR(50) DEFAULT 'pending', -- 'pending', 'sent', 'failed'
    attempts INTEGER DEFAULT 0,
    last_attempt_at TIMESTAMP,
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    sent_at TIMESTAMP
);

-- Add indexes for email queue
CREATE INDEX IF NOT EXISTS idx_email_queue_status ON email_queue(status);
CREATE INDEX IF NOT EXISTS idx_email_queue_created_at ON email_queue(created_at);
CREATE INDEX IF NOT EXISTS idx_email_queue_to_email ON email_queue(to_email);