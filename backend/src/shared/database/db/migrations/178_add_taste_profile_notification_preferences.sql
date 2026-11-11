-- Migration: Add notification preference column for taste profile updates
-- Description: Adds push opt-in flag so users can be notified when their
-- taste profile summary is regenerated. Default TRUE so the feature ships on.

ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS notify_on_taste_profile_updated BOOLEAN DEFAULT true;
