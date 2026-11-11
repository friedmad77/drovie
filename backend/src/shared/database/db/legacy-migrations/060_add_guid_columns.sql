-- Add guid columns to plex_movies and plex_tv_shows for TMDB/IMDB ID extraction
-- The guid field contains identifiers like "com.plexapp.agents.themoviedb://12345" that are needed
-- for the Plex sync service to extract TMDB and IMDB IDs automatically

-- Add guid column to plex_movies table
ALTER TABLE plex_movies 
ADD COLUMN IF NOT EXISTS guid TEXT;

-- Add guid column to plex_tv_shows table  
ALTER TABLE plex_tv_shows
ADD COLUMN IF NOT EXISTS guid TEXT;

-- Add indexes for better performance when searching by guid
CREATE INDEX IF NOT EXISTS idx_plex_movies_guid ON plex_movies(guid);
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_guid ON plex_tv_shows(guid);