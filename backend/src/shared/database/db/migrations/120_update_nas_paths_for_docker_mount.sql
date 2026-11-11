-- Update NAS storage paths to use Docker container paths instead of host paths
-- This allows the backend to properly see NAS filesystem stats (20 TB) instead of macOS host (57 TB)

-- Update movies path to /media/Movies (handles both /Volumes/MediaLibrary/Movies and /nas/movies)
UPDATE settings
SET value = '/media/Movies'
WHERE key = 'nas_movies_path'
  AND value != '/media/Movies';

-- Update TV path to /media/TV (handles both /Volumes/MediaLibrary/TV and /nas/tv)
UPDATE settings
SET value = '/media/TV'
WHERE key = 'nas_tv_path'
  AND value != '/media/TV';

-- Add comment for future reference
COMMENT ON TABLE settings IS 'Application configuration settings. NAS paths use Docker container mount points (/media) not host paths (/Volumes).';
