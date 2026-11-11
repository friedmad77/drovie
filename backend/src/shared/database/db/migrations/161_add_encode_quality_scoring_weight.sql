-- Add encode quality weight setting for torrent scoring
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
  'torrent_scoring_encode_weight',
  '25',
  'Weight for encode quality scoring (video codec, audio codec, HDR, bit depth). Higher values prioritize better encoding quality when differentiating torrents of the same resolution.',
  'torrents',
  false
)
ON CONFLICT (key) DO NOTHING;

-- Rebalance existing weights to accommodate encode quality (total must be 100)
-- Old defaults: quality=40, seeders=30, size=15, source=15 (total=100)
-- New defaults: quality=30, seeders=25, size=10, source=10, encode=25 (total=100)
UPDATE settings SET value = '30' WHERE key = 'torrent_scoring_quality_weight' AND value = '40';
UPDATE settings SET value = '25' WHERE key = 'torrent_scoring_seeders_weight' AND value = '30';
UPDATE settings SET value = '10' WHERE key = 'torrent_scoring_size_weight' AND value = '15';
UPDATE settings SET value = '10' WHERE key = 'torrent_scoring_source_weight' AND value = '15';
