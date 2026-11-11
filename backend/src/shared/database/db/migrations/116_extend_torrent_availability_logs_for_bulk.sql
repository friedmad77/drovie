-- Migration: Extend torrent_availability_logs table for bulk operations
-- This extends the existing torrent_availability_logs table to support bulk search operations
-- while maintaining backward compatibility with the scheduled availability checker

-- Add new columns to support bulk operations
ALTER TABLE public.torrent_availability_logs
ADD COLUMN IF NOT EXISTS operation_type VARCHAR(20) DEFAULT 'scheduled',
ADD COLUMN IF NOT EXISTS bulk_operation_id UUID,
ADD COLUMN IF NOT EXISTS torrents_json JSONB,
ADD COLUMN IF NOT EXISTS selected_torrent JSONB,
ADD COLUMN IF NOT EXISTS selection_reason TEXT,
ADD COLUMN IF NOT EXISTS auto_score INTEGER,
ADD COLUMN IF NOT EXISTS is_duplicate BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS duplicate_source VARCHAR(50);

-- Add check constraint for operation_type
ALTER TABLE public.torrent_availability_logs
DROP CONSTRAINT IF EXISTS check_operation_type;

ALTER TABLE public.torrent_availability_logs
ADD CONSTRAINT check_operation_type
CHECK (operation_type IN ('scheduled', 'bulk', 'manual'));

-- Add check constraint for duplicate_source
ALTER TABLE public.torrent_availability_logs
DROP CONSTRAINT IF EXISTS check_duplicate_source;

ALTER TABLE public.torrent_availability_logs
ADD CONSTRAINT check_duplicate_source
CHECK (duplicate_source IS NULL OR duplicate_source IN ('putio_library', 'active_transfer', 'recent_completed'));

-- Add check constraint for auto_score
ALTER TABLE public.torrent_availability_logs
DROP CONSTRAINT IF EXISTS check_auto_score;

ALTER TABLE public.torrent_availability_logs
ADD CONSTRAINT check_auto_score
CHECK (auto_score IS NULL OR (auto_score >= 0 AND auto_score <= 100));

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_torrent_logs_operation_type
ON public.torrent_availability_logs(operation_type);

CREATE INDEX IF NOT EXISTS idx_torrent_logs_bulk_operation_id
ON public.torrent_availability_logs(bulk_operation_id)
WHERE bulk_operation_id IS NOT NULL;

-- Create GIN indexes for JSONB columns to support efficient queries
CREATE INDEX IF NOT EXISTS idx_torrent_logs_torrents_json
ON public.torrent_availability_logs USING GIN (torrents_json)
WHERE torrents_json IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_torrent_logs_selected_torrent
ON public.torrent_availability_logs USING GIN (selected_torrent)
WHERE selected_torrent IS NOT NULL;

-- Add comment to explain the new columns
COMMENT ON COLUMN public.torrent_availability_logs.operation_type IS 'Type of operation that created this log: scheduled (automatic checker), bulk (bulk search), or manual';
COMMENT ON COLUMN public.torrent_availability_logs.bulk_operation_id IS 'Reference to bulk_torrent_operations.id for bulk searches';
COMMENT ON COLUMN public.torrent_availability_logs.torrents_json IS 'Full torrent search results for bulk operations (JSONB array)';
COMMENT ON COLUMN public.torrent_availability_logs.selected_torrent IS 'The torrent selected for this request (JSONB object)';
COMMENT ON COLUMN public.torrent_availability_logs.selection_reason IS 'Reason for manual selection override';
COMMENT ON COLUMN public.torrent_availability_logs.auto_score IS 'Automatic scoring result (0-100)';
COMMENT ON COLUMN public.torrent_availability_logs.is_duplicate IS 'Whether this item is a duplicate in Put.io';
COMMENT ON COLUMN public.torrent_availability_logs.duplicate_source IS 'Source of duplicate: putio_library, active_transfer, or recent_completed';