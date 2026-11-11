-- Migration 066: Unified Requests Schema
-- Refactor TV show requests to unified per-episode architecture
-- PLX-117

-- Step 1: Create TV shows metadata cache table
CREATE TABLE IF NOT EXISTS public.tv_shows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tmdb_id INTEGER UNIQUE NOT NULL,
  
  -- Core show metadata
  show_title VARCHAR(255) NOT NULL,
  show_overview TEXT,
  poster_path VARCHAR(255),
  backdrop_path VARCHAR(255),
  
  -- Show details
  first_air_date DATE,
  vote_average NUMERIC(3,1),
  genre_ids INTEGER[],
  number_of_seasons INTEGER,
  number_of_episodes INTEGER,
  imdb_id VARCHAR(20),
  content_rating VARCHAR(10),
  
  -- Cache metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  last_tmdb_sync TIMESTAMPTZ
);

-- Indexes for tv_shows
CREATE INDEX IF NOT EXISTS idx_tv_shows_tmdb_id ON public.tv_shows(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_tv_shows_title ON public.tv_shows(show_title);

-- Step 2: Create backup of current requests table
CREATE TABLE IF NOT EXISTS public.requests_backup_pre_066 AS 
SELECT * FROM public.requests;

-- Step 3: Add new columns to requests table for unified schema
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS content_type VARCHAR(10);
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS show_id UUID;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS season_number INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS episode_number INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS episode_title VARCHAR(255);

-- Step 4: Change requests.id from INTEGER to UUID
-- First, create new UUID column
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS new_id UUID DEFAULT gen_random_uuid();

-- Step 5: Update existing movie requests to new schema
UPDATE public.requests 
SET content_type = 'movie'
WHERE content_type IS NULL;

-- Step 6: Populate TV shows cache from existing tv_show_requests (conditional)
DO $$
BEGIN
    -- Check if tv_show_requests table exists
    IF EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'tv_show_requests'
    ) THEN
        RAISE NOTICE 'Migration 066: tv_show_requests table exists, migrating TV show data';

        -- Populate TV shows cache from existing tv_show_requests
        INSERT INTO public.tv_shows (
          id, tmdb_id, show_title, show_overview, poster_path, backdrop_path,
          first_air_date, vote_average, genre_ids, number_of_seasons, number_of_episodes,
          imdb_id, content_rating, created_at, updated_at
        )
        SELECT
          id, -- Use existing UUID from tv_show_requests
          tmdb_id,
          show_title,
          show_overview,
          poster_path,
          backdrop_path,
          first_air_date,
          vote_average,
          genre_ids,
          number_of_seasons,
          number_of_episodes,
          imdb_id,
          content_rating,
          created_at,
          updated_at
        FROM public.tv_show_requests
        ON CONFLICT (tmdb_id) DO NOTHING;
    ELSE
        RAISE NOTICE 'Migration 066: tv_show_requests table does not exist, skipping TV show data migration';
    END IF;
END;
$$;

-- Step 7: Insert episode requests into unified requests table (conditional)
-- Map all show requests to the canonical show record (first by TMDB ID)
DO $$
BEGIN
    -- Only run if both tv_show_requests and tv_episode_requests tables exist
    IF EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'tv_show_requests'
    ) AND EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'tv_episode_requests'
    ) THEN
        RAISE NOTICE 'Migration 066: Migrating episode requests to unified schema';

        INSERT INTO public.requests (
  new_id, content_type, show_id, season_number, episode_number, episode_title,
  tmdb_id, title, status, user_id, requestor_email, requested_at,
  plex_movie_key, plex_available, plex_detected_at,
  putio_transfer_id, putio_transfer_added_at, putio_transfer_completed_at,
  archived_at,
  notification_sent, notification_sent_at,
  notes
)
SELECT 
  ter.id, -- Use episode request UUID
  'episode'::VARCHAR(10),
  canonical_show.id, -- Use canonical show ID instead of ter.tv_show_request_id
  ter.season_number,
  ter.episode_number,
  ter.episode_title,
  ts.tmdb_id, -- Use the show's TMDB ID for episodes
  COALESCE(ter.episode_title, ts.show_title || ' - S' || ter.season_number || 'E' || ter.episode_number), -- Episode title or show + episode identifier
  ter.status,
  u.id, -- Map requested_by to user_id via users table
  ts.requestor_email,
  ts.requested_at,
  ter.plex_rating_key,
  ter.is_available_on_plex,
  ter.available_at,
  ter.putio_file_id, -- Note: episode table uses putio_file_id not putio_transfer_id
  ter.putio_download_started_at, -- Note: episode table uses putio_download_started_at not putio_transfer_added_at
  ter.putio_download_completed_at,
  ts.archived_at,
  ts.notification_sent,
  ts.notification_sent_at,
  ts.notes
FROM public.tv_episode_requests ter
JOIN public.tv_show_requests ts ON ter.tv_show_request_id = ts.id
JOIN public.tv_shows canonical_show ON canonical_show.tmdb_id = ts.tmdb_id -- Map to canonical show by TMDB ID
LEFT JOIN public.users u ON u.username = ts.requested_by OR u.email = ts.requested_by
WHERE NOT EXISTS (
  SELECT 1 FROM public.requests r 
          WHERE r.new_id = ter.id
        );
    ELSE
        RAISE NOTICE 'Migration 066: Skipping episode migration - tv_show_requests or tv_episode_requests tables do not exist';
    END IF;
END;
$$;

-- Step 8: Update foreign key references to use new_id
-- Note: We'll need to update referencing tables manually after this migration

-- Step 9: Add constraints for data integrity
ALTER TABLE public.requests 
ADD CONSTRAINT valid_movie_fields CHECK (
  content_type != 'movie' OR (tmdb_id IS NOT NULL AND show_id IS NULL)
);

ALTER TABLE public.requests 
ADD CONSTRAINT valid_episode_fields CHECK (
  content_type != 'episode' OR (show_id IS NOT NULL AND season_number IS NOT NULL AND episode_number IS NOT NULL)
);

-- Step 10: Create indexes for unified requests table
CREATE INDEX IF NOT EXISTS idx_requests_content_type ON public.requests(content_type);
CREATE INDEX IF NOT EXISTS idx_requests_show_episodes ON public.requests(show_id, season_number, episode_number) WHERE content_type = 'episode';
CREATE INDEX IF NOT EXISTS idx_requests_new_id ON public.requests(new_id);

-- Step 11: Create trigger to update tv_shows.updated_at
CREATE OR REPLACE FUNCTION public.update_tv_shows_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_tv_shows_updated_at
    BEFORE UPDATE ON public.tv_shows
    FOR EACH ROW EXECUTE FUNCTION public.update_tv_shows_updated_at();

-- Step 12: Add unique constraint for episodes
ALTER TABLE public.requests 
ADD CONSTRAINT unique_episode UNIQUE (show_id, season_number, episode_number)
DEFERRABLE INITIALLY DEFERRED;

-- Add foreign key constraint for show_id AFTER all data is populated
ALTER TABLE public.requests 
ADD CONSTRAINT fk_requests_show_id 
FOREIGN KEY (show_id) REFERENCES public.tv_shows(id) ON DELETE CASCADE;

DO $$
BEGIN
    RAISE NOTICE 'Migration 066 completed: Unified requests schema created';
    RAISE NOTICE 'Next steps:';
    RAISE NOTICE '1. Update application code to use new schema';
    RAISE NOTICE '2. Switch from id to new_id in requests table';
    RAISE NOTICE '3. Update foreign key references in other tables';
    RAISE NOTICE '4. Drop old tv_show_requests and tv_episode_requests tables';
END $$;