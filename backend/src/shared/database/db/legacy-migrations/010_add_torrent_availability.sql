-- Add torrent availability tracking to requests table
ALTER TABLE public.requests 
ADD COLUMN IF NOT EXISTS torrent_count INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS torrent_best_quality VARCHAR(10),
ADD COLUMN IF NOT EXISTS torrent_best_seeders INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS torrent_health_score INTEGER DEFAULT 0, -- 0-4 representing signal bars
ADD COLUMN IF NOT EXISTS torrent_last_checked TIMESTAMP;

-- Create index for efficient queries on requests needing availability checks
CREATE INDEX IF NOT EXISTS idx_requests_availability_check 
ON public.requests(status, torrent_last_checked) 
WHERE status IN ('wanted', 'pending');

-- Add availability checker settings
INSERT INTO public.settings (key, value, description)
VALUES 
  ('availability_checker_enabled', 'false', 'Enable automatic torrent availability checking')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description)
VALUES 
  ('availability_checker_interval_minutes', '240', 'How often to check torrent availability (in minutes, minimum 60)')
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description)
VALUES 
  ('availability_checker_batch_size', '10', 'Number of movies to check per batch')
ON CONFLICT (key) DO NOTHING;

-- Create a table to track availability check history (for rate limiting and debugging)
CREATE TABLE IF NOT EXISTS torrent_availability_logs (
  id SERIAL PRIMARY KEY,
  request_id INTEGER REFERENCES requests(id) ON DELETE CASCADE,
  checked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  torrent_count INTEGER,
  best_quality VARCHAR(10),
  best_seeders INTEGER,
  health_score INTEGER,
  error_message TEXT
);

-- Index for efficient cleanup of old logs
CREATE INDEX IF NOT EXISTS idx_torrent_availability_logs_checked_at 
ON torrent_availability_logs(checked_at);