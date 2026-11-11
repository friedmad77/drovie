-- Migration: Create bulk_torrent_operations table
-- This table tracks bulk torrent search operations, storing complete operation metadata
-- and results in flexible JSONB structures for maximum flexibility

-- Create the main bulk operations table
CREATE TABLE IF NOT EXISTS public.bulk_torrent_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_by INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'initializing',
  total_requests INTEGER DEFAULT 0,
  processed_requests INTEGER DEFAULT 0,
  successful_transfers INTEGER DEFAULT 0,
  failed_transfers INTEGER DEFAULT 0,

  -- Configuration for this bulk operation
  config JSONB DEFAULT '{}',

  -- Results storage (flexible JSONB)
  results JSONB DEFAULT '{}',
  /* Example structure:
  {
    "request_123": {
      "request_info": {
        "title": "The Matrix",
        "year": 1999,
        "tmdb_id": 603
      },
      "torrents_found": [...],
      "selected_torrent": {
        "title": "The.Matrix.1999.1080p.BluRay.x264",
        "size": 8589934592,
        "seeders": 45,
        "quality": "1080p"
      },
      "auto_score": 95,
      "manual_override": false,
      "putio_transfer_id": "abc123",
      "transfer_status": "completed",
      "is_duplicate": false,
      "duplicate_source": null
    }
  }
  */

  -- TV show grouping detection for smart season pack handling
  tv_groupings JSONB DEFAULT '{}',
  /* Example structure:
  {
    "The Office": {
      "season_2": {
        "episode_ids": [123, 124, 125],
        "search_mode": "season_pack",
        "reason": "complete_season",
        "all_aired": true,
        "total_episodes": 22,
        "requested_episodes": 5,
        "season_pack_result": {...},
        "individual_results": [...]
      }
    }
  }
  */

  -- Duplicate check results from Put.io
  duplicate_check_results JSONB DEFAULT '{}',
  /* Example structure:
  {
    "request_123": {
      "is_duplicate": true,
      "source": "putio_library",
      "putio_file_id": "456789",
      "matched_title": "Movie.Name.1080p.BluRay"
    }
  }
  */

  -- Track successful transfers to avoid re-sending on retry
  completed_transfer_ids JSONB DEFAULT '[]',

  -- Execution tracking
  execution_started_at TIMESTAMP,
  execution_completed_at TIMESTAMP,
  execution_log JSONB DEFAULT '[]',
  /* Example log entry:
  [
    {
      "timestamp": "2024-01-01T12:00:00Z",
      "level": "info",
      "message": "Started bulk search for 75 requests",
      "details": {}
    },
    {
      "timestamp": "2024-01-01T12:05:00Z",
      "level": "error",
      "message": "Failed to search for request 456",
      "details": {"error": "Jackett timeout"}
    }
  ]
  */

  -- Statistics for monitoring and reporting
  stats JSONB DEFAULT '{}'
  /* Example structure:
  {
    "search_duration_ms": 120000,
    "average_score": 82,
    "duplicates_found": 3,
    "no_results_count": 4,
    "tv_season_packs": 5,
    "tv_individual_episodes": 18,
    "movies": 45,
    "total_size_bytes": 521827328000
  }
  */
);

-- Add check constraint for status
ALTER TABLE public.bulk_torrent_operations
ADD CONSTRAINT check_bulk_operation_status
CHECK (status IN (
  'initializing',
  'searching',
  'review',
  'executing',
  'completed',
  'failed',
  'cancelled'
));

-- Add check constraints for counters
ALTER TABLE public.bulk_torrent_operations
ADD CONSTRAINT check_processed_requests
CHECK (processed_requests >= 0 AND processed_requests <= total_requests);

ALTER TABLE public.bulk_torrent_operations
ADD CONSTRAINT check_transfer_counts
CHECK (successful_transfers >= 0 AND failed_transfers >= 0);

-- Create indexes for performance
CREATE INDEX idx_bulk_operations_status
ON public.bulk_torrent_operations(status);

CREATE INDEX idx_bulk_operations_created_by
ON public.bulk_torrent_operations(created_by);

CREATE INDEX idx_bulk_operations_created_at
ON public.bulk_torrent_operations(created_at DESC);

-- GIN indexes for JSONB queries
CREATE INDEX idx_bulk_operations_results
ON public.bulk_torrent_operations USING GIN (results);

CREATE INDEX idx_bulk_operations_tv_groupings
ON public.bulk_torrent_operations USING GIN (tv_groupings);

CREATE INDEX idx_bulk_operations_duplicate_check
ON public.bulk_torrent_operations USING GIN (duplicate_check_results);

-- Partial index for active operations
CREATE INDEX idx_bulk_operations_active
ON public.bulk_torrent_operations(status, created_at DESC)
WHERE status NOT IN ('completed', 'failed', 'cancelled');

-- Add helpful comments
COMMENT ON TABLE public.bulk_torrent_operations IS 'Tracks bulk torrent search operations with complete metadata and results';
COMMENT ON COLUMN public.bulk_torrent_operations.status IS 'Current status of the bulk operation';
COMMENT ON COLUMN public.bulk_torrent_operations.config IS 'Configuration used for this operation (scoring weights, filters, etc.)';
COMMENT ON COLUMN public.bulk_torrent_operations.results IS 'Complete search results and selections for each request';
COMMENT ON COLUMN public.bulk_torrent_operations.tv_groupings IS 'TV show episode grouping for season pack detection';
COMMENT ON COLUMN public.bulk_torrent_operations.duplicate_check_results IS 'Results from checking Put.io for existing files';
COMMENT ON COLUMN public.bulk_torrent_operations.completed_transfer_ids IS 'Array of Put.io transfer IDs that completed successfully';
COMMENT ON COLUMN public.bulk_torrent_operations.execution_log IS 'Detailed log of operation events and errors';
COMMENT ON COLUMN public.bulk_torrent_operations.stats IS 'Statistics and metrics for the operation';