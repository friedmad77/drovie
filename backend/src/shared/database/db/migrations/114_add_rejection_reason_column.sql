-- Add rejection_reason column to requests table
-- This column stores the reason why a request was rejected by an admin

ALTER TABLE public.requests
ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

-- Add index for querying rejected requests with reasons
CREATE INDEX IF NOT EXISTS idx_requests_rejection_reason
ON public.requests(status, rejection_reason);
