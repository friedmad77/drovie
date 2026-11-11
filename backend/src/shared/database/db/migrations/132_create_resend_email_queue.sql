-- Migration: Create Resend email queue table
-- Separate queue table for Resend emails with template-based sending
-- This table is used for the hybrid queue approach: immediate send, queue on retryable failures

-- Create the resend email queue table
CREATE TABLE IF NOT EXISTS resend_email_queue (
    id SERIAL PRIMARY KEY,

    -- Recipient information
    to_email VARCHAR(255) NOT NULL,
    to_name VARCHAR(255),

    -- Template-based sending (Resend templates)
    template_id VARCHAR(100) NOT NULL,
    template_data JSONB NOT NULL DEFAULT '{}',

    -- For non-template emails (fallback)
    subject VARCHAR(500),
    body_html TEXT,

    -- Reference to the original request (nullable)
    request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,

    -- Queue status tracking
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,

    -- Error tracking
    error_message TEXT,
    error_type VARCHAR(50) CHECK (error_type IN ('rate_limit', 'network', 'auth', 'validation', 'unknown', NULL)),

    -- Resend response tracking
    resend_message_id VARCHAR(100),

    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_attempt_at TIMESTAMP,
    sent_at TIMESTAMP
);

-- Index for efficient queue processing (find pending emails that need retry)
CREATE INDEX IF NOT EXISTS idx_resend_queue_status ON resend_email_queue(status);
CREATE INDEX IF NOT EXISTS idx_resend_queue_created_at ON resend_email_queue(created_at);

-- Composite index for queue processor: find pending emails ready for retry
CREATE INDEX IF NOT EXISTS idx_resend_queue_next_retry ON resend_email_queue(status, attempts, last_attempt_at)
    WHERE status = 'pending';

-- Index for looking up emails by request
CREATE INDEX IF NOT EXISTS idx_resend_queue_request_id ON resend_email_queue(request_id);

-- Add comment describing the table purpose
COMMENT ON TABLE resend_email_queue IS 'Queue for Resend email retries. Emails are sent immediately; only failed (retryable) sends are queued here.';
COMMENT ON COLUMN resend_email_queue.error_type IS 'Classification of error: rate_limit and network are retryable; auth and validation are not';
