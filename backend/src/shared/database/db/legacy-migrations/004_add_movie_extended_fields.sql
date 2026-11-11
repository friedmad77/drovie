-- Add extended movie fields to requests table
-- This migration adds content_rating, imdb_id, rotten_tomatoes scores, and popularity

-- Add new columns
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS content_rating VARCHAR(10);
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS imdb_id VARCHAR(20);
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS rotten_tomatoes_critics INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS rotten_tomatoes_audience INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS popularity DECIMAL(10,3);

-- Add index for IMDB ID for faster lookups
CREATE INDEX IF NOT EXISTS idx_requests_imdb_id ON public.requests(imdb_id);