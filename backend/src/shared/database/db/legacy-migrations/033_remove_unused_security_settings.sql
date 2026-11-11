-- Remove unused security settings that are not implemented
-- These settings exist in the database but are not used by the authentication code

DELETE FROM settings WHERE category = 'security';