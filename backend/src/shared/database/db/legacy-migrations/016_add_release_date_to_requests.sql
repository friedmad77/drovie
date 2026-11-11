-- Add release_date column to requests table
-- Some queries expect this column to exist alongside the year column
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS release_date DATE;

-- Update release_date based on existing year data where possible
UPDATE requests 
SET release_date = (year || '-01-01')::DATE 
WHERE year IS NOT NULL AND release_date IS NULL;

-- Create index for better performance on release_date queries
CREATE INDEX IF NOT EXISTS idx_requests_release_date ON public.requests(release_date);