-- Create user audit logs table for tracking user events
-- This migration creates the audit logging system for PLX-59

-- Create user audit logs table  
CREATE TABLE IF NOT EXISTS user_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    username VARCHAR(255) NOT NULL, -- Denormalized for easier querying
    event_type VARCHAR(50) NOT NULL, -- 'login', 'logout', 'search', 'movie_view', 'movie_request', 'list_browse', 'settings_change'
    event_category VARCHAR(50) NOT NULL, -- 'authentication', 'search', 'content', 'settings' 
    event_data JSONB, -- Flexible storage for event-specific data
    ip_address INET, -- User's IP address
    user_agent TEXT, -- User's browser/client info
    session_id VARCHAR(255), -- Session identifier if available
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for efficient querying and filtering
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_user_id ON user_audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_username ON user_audit_logs(username);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_event_type ON user_audit_logs(event_type);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_event_category ON user_audit_logs(event_category);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_created_at ON user_audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_ip_address ON user_audit_logs(ip_address);

-- Composite index for admin queries (user + time range)
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_user_time ON user_audit_logs(user_id, created_at DESC);

-- Create audit log retention setting
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('audit_log_retention_days', '90', 'Number of days to retain user audit logs (0 = forever)', 'audit_config', false),
    ('audit_log_enabled', 'true', 'Enable user activity audit logging', 'audit_config', false),
    ('audit_log_ip_tracking', 'true', 'Include IP addresses in audit logs', 'audit_config', false)
ON CONFLICT (key) DO NOTHING;