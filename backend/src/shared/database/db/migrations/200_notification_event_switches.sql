-- Migration: 200_notification_event_switches
--
-- Settings reorg, part 5: server-wide switches per notification event and
-- channel (Settings › Notifications › What gets sent).
--
-- The email_notify_* and push_notification_* rows were seeded long ago but
-- never read. They are now enforced in emailService and
-- pushNotificationService. The "sources found" admin email had no switch, so
-- one is added, on by default like the rest. Existing values are kept: they
-- were all seeded 'true', so nothing changes on upgrade unless an admin had
-- turned one off expecting it to work.
--
-- Descriptions are rewritten to say what each switch does.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('email_notify_admin_on_torrent_available', 'true',
        'Email admins when sources are found for a request', 'email_config', false)
ON CONFLICT (key) DO NOTHING;

UPDATE settings AS s
SET description = d.description, updated_at = CURRENT_TIMESTAMP
FROM (VALUES
  ('email_notify_user_on_request', 'Email people when their request is received or turned down'),
  ('email_notify_admin_on_request', 'Email admins when someone makes a request'),
  ('email_notify_user_on_available', 'Email people when their request is ready to watch'),
  ('email_notify_admin_on_torrent_available', 'Email admins when sources are found for a request'),
  ('push_notification_user_request', 'Push to people when their request is received or turned down'),
  ('push_notification_admin_request', 'Push to admins when someone makes a request'),
  ('push_notification_movie_available', 'Push to people when their request is ready to watch'),
  ('push_notification_torrent_available', 'Push to admins when sources are found for a request')
) AS d(key, description)
WHERE s.key = d.key;
