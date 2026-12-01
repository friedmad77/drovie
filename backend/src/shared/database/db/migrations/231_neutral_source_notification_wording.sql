-- Migration: 231_neutral_source_notification_wording
-- Created: 2026-12-01
--
-- The admin "sources found" push reaches the iOS app's lock screen and inbox,
-- where words like "torrent" draw App Review attention (guideline 5.2.3).
-- Use the same neutral words the iOS app now shows: a found item is a
-- "release".
--
-- These templates are admin-editable, so only rows still holding the old
-- shipped default are changed. A customised template is left alone. The
-- placeholder names ({torrentCount}) are internal and stay as they are.

-- UP migration
UPDATE settings SET value = '{mediaEmoji} Admin: Sources found'
  WHERE key = 'push_template_torrent_available_title'
    AND value = '{mediaEmoji} Admin: Torrents Available';

UPDATE settings SET value = '{torrentCount} release(s) found for "{mediaTitle}"{mediaYear} (requested by {requesterName})'
  WHERE key = 'push_template_torrent_available_body'
    AND value = '{torrentCount} torrent(s) found for "{mediaTitle}"{mediaYear} (requested by {requesterName})';

-- DOWN migration (rollback)
-- UPDATE settings SET value = '{mediaEmoji} Admin: Torrents Available'
--   WHERE key = 'push_template_torrent_available_title' AND value = '{mediaEmoji} Admin: Sources found';
-- UPDATE settings SET value = '{torrentCount} torrent(s) found for "{mediaTitle}"{mediaYear} (requested by {requesterName})'
--   WHERE key = 'push_template_torrent_available_body' AND value = '{torrentCount} release(s) found for "{mediaTitle}"{mediaYear} (requested by {requesterName})';
