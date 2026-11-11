-- Fix setting categories to eliminate UI filtering logic
-- Move settings to their proper logical categories

-- Move enable_tv_shows to feature_flags category
UPDATE public.settings SET category = 'feature_flags' WHERE key = 'enable_tv_shows';

-- Move putio_enabled to putio_config category (master switch belongs with its configs)
UPDATE public.settings SET category = 'putio_config' WHERE key = 'putio_enabled';

-- Move availability_checker settings to workflow_config category
UPDATE public.settings SET category = 'workflow_config' 
WHERE key IN ('availability_checker_enabled', 'availability_checker_batch_size', 'availability_checker_interval_minutes');

-- Move enable_torrent_search to torrent_config category (master switch belongs with its configs)
UPDATE public.settings SET category = 'torrent_config' WHERE key = 'enable_torrent_search';