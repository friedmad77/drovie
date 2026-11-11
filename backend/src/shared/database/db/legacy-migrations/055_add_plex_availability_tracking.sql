-- Add Plex availability tracking fields to requests table
-- This enables bidirectional Plex availability checking (available -> pending when removed)

ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS plex_last_checked TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS plex_available BOOLEAN DEFAULT NULL;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS plex_library_key VARCHAR(255);

-- Create index for efficient Plex availability queries
CREATE INDEX IF NOT EXISTS idx_requests_plex_last_checked ON public.requests(plex_last_checked);
CREATE INDEX IF NOT EXISTS idx_requests_plex_available ON public.requests(plex_available);
CREATE INDEX IF NOT EXISTS idx_requests_status_plex_last_checked ON public.requests(status, plex_last_checked);

-- Create table to log Plex availability changes for audit trail
CREATE TABLE IF NOT EXISTS plex_availability_logs (
    id SERIAL PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    previous_status VARCHAR(50),
    new_status VARCHAR(50),
    plex_available_before BOOLEAN,
    plex_available_after BOOLEAN,
    library_key VARCHAR(255),
    checked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    error_message TEXT
);

-- Index for efficient log queries
CREATE INDEX IF NOT EXISTS idx_plex_availability_logs_request_id ON plex_availability_logs(request_id);
CREATE INDEX IF NOT EXISTS idx_plex_availability_logs_checked_at ON plex_availability_logs(checked_at);

-- Update existing available requests to have plex_available = true
UPDATE requests 
SET plex_available = true, plex_last_checked = CURRENT_TIMESTAMP 
WHERE status = 'available' AND plex_available IS NULL;