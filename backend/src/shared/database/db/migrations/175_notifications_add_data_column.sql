-- Migration: 175_notifications_add_data_column
-- The `notifications` table predates migration 080 on most live DBs (where 080's
-- CREATE TABLE IF NOT EXISTS was a no-op). The in-app inbox writer
-- (notificationLogService.record) writes a JSONB `data` payload — make sure the
-- column exists. Indexes on user_id / type / read / created_at were created by
-- 080 with IF NOT EXISTS so they're already in place where applicable.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb;
