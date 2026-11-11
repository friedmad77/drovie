-- Add Plex availability configuration settings for bidirectional checking

INSERT INTO public.settings (key, value, description, category) VALUES
(
    'plex_reverse_check_enabled',
    'true',
    'Enable reverse checking to detect when movies are removed from Plex',
    'plex_config'
) ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category) VALUES
(
    'plex_availability_batch_size',
    '10',
    'Number of movies to check in each batch during Plex availability scan',
    'plex_config'
) ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category) VALUES
(
    'plex_check_delay_ms',
    '1000',
    'Delay in milliseconds between individual Plex availability checks',
    'plex_config'
) ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category) VALUES
(
    'plex_availability_timeout_ms',
    '30000',
    'Timeout in milliseconds for individual Plex availability API calls',
    'plex_config'
) ON CONFLICT (key) DO NOTHING;