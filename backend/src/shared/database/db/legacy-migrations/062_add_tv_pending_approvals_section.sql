-- Add TV Show Pending Approvals section configuration
-- This migration adds the new section for pending TV show requests

-- Add the section title setting for pending-tv-approvals
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('section_title_pending_tv_approvals', 'Pending TV Show Approvals', 'Custom title for pending TV show approvals section', 'homepage', false)
ON CONFLICT (key) DO NOTHING;

-- Update the homepage section order to include pending-tv-approvals after pending-approvals
UPDATE public.settings 
SET value = '["pending-approvals","pending-tv-approvals","ready-for-download","user-requests","featured-movies","in-theaters","streaming","recently-added","request-stats"]'
WHERE key = 'homepage_section_order';