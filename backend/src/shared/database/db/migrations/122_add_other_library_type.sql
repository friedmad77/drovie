-- Add 'other' as a valid library type for NAS storage snapshots
-- This allows tracking files in /media that aren't in Movies or TV directories
-- (e.g., Preroll, Put.io Downloads, Unmatched, etc.)

-- Drop the existing check constraint
ALTER TABLE nas_storage_snapshots
DROP CONSTRAINT IF EXISTS nas_storage_snapshots_library_type_check;

-- Add new check constraint that includes 'other'
ALTER TABLE nas_storage_snapshots
ADD CONSTRAINT nas_storage_snapshots_library_type_check
CHECK (library_type IN ('movies', 'tv', 'other'));

-- Add setting for the "Other" files path (defaults to parent /media directory)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('nas_other_path', '/media', 'Path to scan for "Other" files (files not in Movies or TV)', 'storage', false)
ON CONFLICT (key) DO NOTHING;

-- Comment explaining the purpose
COMMENT ON CONSTRAINT nas_storage_snapshots_library_type_check ON nas_storage_snapshots IS
'Allows movies, tv, and other library types. "other" represents files in the NAS root that are not Movies or TV (e.g., Preroll, Put.io Downloads, Unmatched).';
