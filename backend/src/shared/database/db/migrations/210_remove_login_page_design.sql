-- Migration: 210_remove_login_page_design
-- Created: 2026-11-14
--
-- The login page has one design now (sliding posters). The video "Default"
-- design and its setting are gone, so the key is dead.

-- UP migration
DELETE FROM settings WHERE key = 'login_page_design';

-- DOWN migration (rollback)
-- INSERT INTO settings (key, value, description, category, is_sensitive)
-- VALUES ('login_page_design', 'posters', 'Login page background design', 'login_security', false)
-- ON CONFLICT (key) DO NOTHING;
