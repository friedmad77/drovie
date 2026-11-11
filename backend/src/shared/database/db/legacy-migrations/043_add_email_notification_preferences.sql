-- Add email notification preferences to user preferences table

-- Add email notification preference columns
ALTER TABLE user_notification_preferences 
ADD COLUMN IF NOT EXISTS email_on_my_requests BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_on_movie_available BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_on_status_changes BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS email_on_torrent_available BOOLEAN DEFAULT true;

-- Update any existing users to have the default email preferences
UPDATE user_notification_preferences 
SET 
  email_on_my_requests = true,
  email_on_movie_available = true,
  email_on_status_changes = false,
  email_on_torrent_available = true
WHERE 
  email_on_my_requests IS NULL 
  OR email_on_movie_available IS NULL 
  OR email_on_status_changes IS NULL 
  OR email_on_torrent_available IS NULL;