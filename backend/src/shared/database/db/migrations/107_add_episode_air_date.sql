-- Add episode_air_date column to requests table for TV show episodes
ALTER TABLE requests
ADD COLUMN IF NOT EXISTS episode_air_date DATE;

-- Add index for querying by air date
CREATE INDEX IF NOT EXISTS idx_requests_episode_air_date ON requests(episode_air_date) WHERE content_type = 'episode';
