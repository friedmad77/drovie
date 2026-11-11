-- Migration: Add pinned lists support to curated_lists table
-- This allows admins to "pin" lists to feature them on the discover page

-- Add is_pinned column to track whether a list is pinned to the discover page
ALTER TABLE curated_lists ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;

-- Add pinned_at timestamp for ordering pinned lists (most recently pinned first)
ALTER TABLE curated_lists ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMP WITH TIME ZONE;

-- Create index for efficient querying of pinned lists
CREATE INDEX IF NOT EXISTS idx_curated_lists_pinned ON curated_lists(is_pinned, pinned_at DESC) WHERE is_pinned = true;

-- Add comment for documentation
COMMENT ON COLUMN curated_lists.is_pinned IS 'Whether this list is pinned to appear as a section on the discover page';
COMMENT ON COLUMN curated_lists.pinned_at IS 'Timestamp when the list was pinned, used for ordering';
