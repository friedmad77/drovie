-- Add finalization/COMPLETING stage progress tracking for put.io transfers.
-- put.io reports a post-download "Finishing" phase via completion_percent
-- while percent_done stays pinned at 100. Mirrors the field the PlexDrop
-- tvOS client already consumes from the /transfers endpoints.
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS putio_transfer_completion_progress numeric(5,2);
