-- Migration: Add webhook settings for external integrations
-- This enables external download managers to trigger Plex availability checks

-- Add webhook configuration settings (as part of Plex integration)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('webhook_enabled', 'false', 'Enable webhook endpoints for external integrations', 'plex_config', false),
  ('webhook_api_key', '', 'API key for webhook authentication (stored as hash)', 'plex_config', true),
  ('webhook_ip_whitelist', '[]', 'IP addresses allowed to use webhooks (JSON array)', 'plex_config', false),
  ('webhook_rate_limit', '10', 'Maximum webhook requests per minute per IP', 'plex_config', false)
ON CONFLICT (key) DO NOTHING;

-- Create webhook_logs table for audit trail
CREATE TABLE IF NOT EXISTS webhook_logs (
  id SERIAL PRIMARY KEY,
  endpoint VARCHAR(255) NOT NULL,
  method VARCHAR(10) NOT NULL,
  ip_address VARCHAR(45),
  headers JSONB,
  body JSONB,
  response_status INTEGER,
  response_body JSONB,
  error TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create index for webhook logs queries
CREATE INDEX IF NOT EXISTS idx_webhook_logs_created_at ON webhook_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_ip_address ON webhook_logs(ip_address);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_endpoint ON webhook_logs(endpoint);

-- Add comment to explain the webhook system
COMMENT ON TABLE webhook_logs IS 'Audit trail for all webhook calls from external systems';