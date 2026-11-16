-- Migration: 219_plain_language_notification_wording
-- Created: 2026-11-16
--
-- PLX-299. Request states use the same plain words everywhere: web, iOS,
-- push and email. "Available" becomes "Ready to watch".
--
-- These templates are admin-editable, so only rows still holding the old
-- shipped default are changed. A customised template is left alone.

-- UP migration
UPDATE settings SET value = '{mediaEmoji} Ready to watch'
  WHERE key = 'push_template_media_available_title'
    AND value = '{mediaEmoji} {mediaType} Available!';

UPDATE settings SET value = '{mediaEmoji} "{mediaTitle}" is ready to watch on Plex'
  WHERE key = 'email_template_media_available_subject'
    AND value = '{mediaEmoji} "{mediaTitle}" is now available on Plex!';

-- DOWN migration (rollback)
-- UPDATE settings SET value = '{mediaEmoji} {mediaType} Available!'
--   WHERE key = 'push_template_media_available_title' AND value = '{mediaEmoji} Ready to watch';
-- UPDATE settings SET value = '{mediaEmoji} "{mediaTitle}" is now available on Plex!'
--   WHERE key = 'email_template_media_available_subject' AND value = '{mediaEmoji} "{mediaTitle}" is ready to watch on Plex';
