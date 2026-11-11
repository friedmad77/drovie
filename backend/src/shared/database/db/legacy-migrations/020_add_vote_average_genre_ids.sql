-- Add vote_average and genre_ids columns to requests table
-- These columns are needed for TMDB rating display functionality

-- Add vote_average column for TMDB ratings
ALTER TABLE public.requests 
ADD COLUMN IF NOT EXISTS vote_average DECIMAL(3,1) DEFAULT 0;

-- Add genre_ids column for movie genres (stored as JSON array)
ALTER TABLE public.requests 
ADD COLUMN IF NOT EXISTS genre_ids JSON DEFAULT '[]';

-- Add index for vote_average for faster filtering
CREATE INDEX IF NOT EXISTS idx_requests_vote_average ON public.requests(vote_average);

-- Add comment for documentation
COMMENT ON COLUMN requests.vote_average IS 'TMDB rating (0.0-10.0)';
COMMENT ON COLUMN requests.genre_ids IS 'TMDB genre IDs as JSON array';