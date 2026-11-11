-- Migration: Add user marking columns to media_deletion_scores
-- Purpose: Allow users to manually mark items for deletion or upgrade regardless of auto-detection

-- Add marked_for_deletion column (user intent to delete)
ALTER TABLE media_deletion_scores
ADD COLUMN IF NOT EXISTS marked_for_deletion BOOLEAN DEFAULT false;

-- Add marked_for_upgrade column (user intent to upgrade quality)
ALTER TABLE media_deletion_scores
ADD COLUMN IF NOT EXISTS marked_for_upgrade BOOLEAN DEFAULT false;

-- Add marked_at timestamp for tracking when user marked item
ALTER TABLE media_deletion_scores
ADD COLUMN IF NOT EXISTS marked_at TIMESTAMP WITH TIME ZONE;

-- Create partial indexes for efficient filtering (only index true values)
CREATE INDEX IF NOT EXISTS idx_deletion_scores_marked_deletion
ON media_deletion_scores(marked_for_deletion) WHERE marked_for_deletion = true;

CREATE INDEX IF NOT EXISTS idx_deletion_scores_marked_upgrade
ON media_deletion_scores(marked_for_upgrade) WHERE marked_for_upgrade = true;

-- Add comments for documentation
COMMENT ON COLUMN media_deletion_scores.marked_for_deletion IS 'User has manually flagged this item for deletion';
COMMENT ON COLUMN media_deletion_scores.marked_for_upgrade IS 'User has manually flagged this item for quality upgrade';
COMMENT ON COLUMN media_deletion_scores.marked_at IS 'Timestamp when user last marked/unmarked this item';
