-- Migration: Add file_size column to media_deletion_scores
-- Purpose: Store media file size for display in Media Management UI

-- Add file_size column (BIGINT for bytes, supports files up to 9+ exabytes)
ALTER TABLE media_deletion_scores
ADD COLUMN IF NOT EXISTS file_size BIGINT DEFAULT NULL;

-- Add index for sorting by file size
CREATE INDEX IF NOT EXISTS idx_deletion_scores_file_size ON media_deletion_scores(file_size);

-- Add comment for documentation
COMMENT ON COLUMN media_deletion_scores.file_size IS 'Total file size in bytes from Plex API (sum of all parts)';
