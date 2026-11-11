-- Add directory_bytes column to NAS storage snapshots
-- This allows caching of per-library directory sizes to avoid expensive filesystem scans

ALTER TABLE nas_storage_snapshots
ADD COLUMN IF NOT EXISTS directory_bytes BIGINT DEFAULT 0;

-- Update existing rows to have a default value
UPDATE nas_storage_snapshots
SET directory_bytes = 0
WHERE directory_bytes IS NULL;
