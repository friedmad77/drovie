-- Add Ready for Download section configuration
-- This migration adds the new section for movies with torrent availability

-- Add the section title setting for ready-for-download
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('section_title_ready_for_download', 'Ready for Download', 'Custom title for ready for download section', 'homepage', false)
ON CONFLICT (key) DO NOTHING;

-- Update the homepage section order to include ready-for-download after pending-approvals
UPDATE public.settings 
SET value = '["pending-approvals","ready-for-download","user-requests","featured-movies","in-theaters","streaming","recently-added","request-stats"]'
WHERE key = 'homepage_section_order';