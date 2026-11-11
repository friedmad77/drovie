-- Migration: Remove unused streaming integration feature flag
-- This setting was added but never implemented - no code references it

DELETE FROM settings WHERE key = 'feature_streaming_integration_enabled';
