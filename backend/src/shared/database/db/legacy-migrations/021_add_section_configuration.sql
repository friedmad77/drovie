-- Add section configuration for homepage display
-- This migration adds support for custom section ordering and titles

-- Insert section configuration settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('homepage_section_order', '["pending-approvals","user-requests","featured-movies","in-theaters","streaming","recently-added","request-stats"]', 'Order of sections on homepage (JSON array)', 'homepage', false),
    ('section_title_pending_approvals', 'Movies Awaiting Availability', 'Custom title for pending approvals section', 'homepage', false),
    ('section_title_user_requests', 'Your Movie Requests', 'Custom title for user requests section', 'homepage', false),
    ('section_title_featured_movies', 'Trending This Week', 'Custom title for featured movies section', 'homepage', false),
    ('section_title_in_theaters', 'In Theaters Now', 'Custom title for in theaters section', 'homepage', false),
    ('section_title_streaming', 'Streaming Movie Charts', 'Custom title for streaming movies section', 'homepage', false),
    ('section_title_recently_added', 'Recently Added to Plex', 'Custom title for recently added section', 'homepage', false),
    ('section_title_request_stats', 'Your Request Stats', 'Custom title for request statistics section', 'homepage', false)
ON CONFLICT (key) DO NOTHING;