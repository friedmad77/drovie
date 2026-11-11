-- Add notify_on_torrent_available column to user_notification_preferences table

-- Add the missing column for torrent availability notifications
ALTER TABLE user_notification_preferences 
ADD COLUMN IF NOT EXISTS notify_on_torrent_available BOOLEAN DEFAULT true;

-- Update any existing users to have the default preference
UPDATE user_notification_preferences 
SET notify_on_torrent_available = true 
WHERE notify_on_torrent_available IS NULL;