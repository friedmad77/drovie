-- Rename status_changes columns to new_requests for clarity

-- Rename the push notification preference column
ALTER TABLE user_notification_preferences 
RENAME COLUMN notify_on_status_changes TO notify_on_new_requests;

-- Rename the email notification preference column
ALTER TABLE user_notification_preferences 
RENAME COLUMN email_on_status_changes TO email_on_new_requests;