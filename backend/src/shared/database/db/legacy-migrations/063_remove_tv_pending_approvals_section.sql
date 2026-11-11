-- Remove TV Show Pending Approvals section configuration
-- This migration removes the TV show pending approvals section
-- since it's being consolidated into the existing workflow sections

-- Remove the section title setting for pending-tv-approvals
DELETE FROM settings WHERE key = 'section_title_pending_tv_approvals';

-- Update the homepage section order to remove pending-tv-approvals
UPDATE public.settings 
SET value = '["pending-approvals","ready-for-download","user-requests","featured-movies","in-theaters","streaming","recently-added","request-stats"]'
WHERE key = 'homepage_section_order';