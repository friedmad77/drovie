-- Migration: add_rejection_reason
-- Created: 2024-12-10T23:00:00.000Z

-- UP migration
-- Add rejection_reason column to requests table
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Create index for efficient querying of rejected requests with reasons
CREATE INDEX IF NOT EXISTS idx_requests_rejection_reason ON public.requests(status, rejection_reason);

-- DOWN migration (rollback)
-- Remove index first
DROP INDEX IF EXISTS idx_requests_rejection_reason;

-- Remove the rejection_reason column
ALTER TABLE public.requests DROP COLUMN IF EXISTS rejection_reason;