-- Migration 130: Remove mobile homepage setting
-- The mobile-optimized homepage page has been removed in favor of a responsive main page

DELETE FROM settings WHERE key = 'feature_mobile_homepage_enabled';
