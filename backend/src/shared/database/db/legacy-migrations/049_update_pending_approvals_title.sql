-- Update section title from "Movies Awaiting Approval" to "Movies Awaiting Availability"
-- This provides clearer labeling for the admin review section

UPDATE public.settings 
SET value = 'Movies Awaiting Availability'
WHERE key = 'section_title_pending_approvals' 
  AND value = 'Movies Awaiting Approval';