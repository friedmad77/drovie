-- Migration: Add deletion scoring configuration settings
-- Purpose: Enable storage management deletion candidates feature with configurable scoring weights

-- Add deletion scoring settings
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
    ('deletion_scoring_enabled', 'false', 'Enable deletion scoring feature for storage management', 'storage_management', false),
    ('deletion_scoring_interval_hours', '24', 'Hours between automatic score recalculation (default: 24 hours)', 'storage_management', false),
    ('deletion_rating_weight', '0.45', 'Weight for rating score (RT/TMDB) in deletion algorithm (0-1, default: 0.45)', 'storage_management', false),
    ('deletion_watch_weight', '0.30', 'Weight for watch history score in deletion algorithm (0-1, default: 0.30)', 'storage_management', false),
    ('deletion_quality_weight', '0.20', 'Weight for video quality score in deletion algorithm (0-1, default: 0.20)', 'storage_management', false),
    ('deletion_list_weight', '0.05', 'Weight for curated list score in deletion algorithm (0-1, default: 0.05)', 'storage_management', false),
    ('deletion_request_decay_days', '730', 'Days for request history protection to fully decay (default: 730 = 2 years)', 'storage_management', false)
ON CONFLICT (key) DO NOTHING;

COMMENT ON TABLE settings IS 'System settings including deletion scoring configuration';
