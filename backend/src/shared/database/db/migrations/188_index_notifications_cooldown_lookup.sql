-- Supports the media-available cooldown lookup in pushNotificationService
-- (`wasMediaAvailableRecentlySent`): "has this user already been told this
-- request is available in the last N hours?". That runs once per availability
-- notification attempt, and the existing single-column indexes on user_id and
-- type each match far too many rows on their own as the inbox grows.
--
-- The `data->>'request_id'` predicate rides along as a cheap residual filter —
-- this is deliberately not a covering index for it. (It does NOT serve the
-- inbox listing: `listForUser` filters on user_id alone and orders by id DESC.)

CREATE INDEX IF NOT EXISTS idx_notifications_user_type_created
  ON notifications (user_id, type, created_at DESC);
