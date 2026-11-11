-- =============================================
-- SECURITY FIX: Mark VAPID Private Key as Sensitive
-- =============================================
-- The push_vapid_private_key is a cryptographic private key used to sign
-- web push notifications. It MUST be marked as sensitive to prevent
-- exposure through the /api/settings/public endpoint.
--
-- NOTE: The push_vapid_public_key should remain public (is_sensitive = false)
-- as it's intentionally shared with browsers for push notification verification.

-- Update the private key to be sensitive
UPDATE settings
SET is_sensitive = true
WHERE key = 'push_vapid_private_key';

-- Verify the fix (for logging purposes)
DO $$
DECLARE
  private_key_sensitive boolean;
  public_key_sensitive boolean;
BEGIN
  SELECT is_sensitive INTO private_key_sensitive FROM settings WHERE key = 'push_vapid_private_key';
  SELECT is_sensitive INTO public_key_sensitive FROM settings WHERE key = 'push_vapid_public_key';

  RAISE NOTICE 'Security Fix Applied:';
  RAISE NOTICE '  - push_vapid_private_key is_sensitive: %', COALESCE(private_key_sensitive::text, 'NOT FOUND');
  RAISE NOTICE '  - push_vapid_public_key is_sensitive: %', COALESCE(public_key_sensitive::text, 'NOT FOUND');

  IF private_key_sensitive THEN
    RAISE NOTICE '✓ VAPID private key is now properly marked as sensitive';
  ELSE
    RAISE WARNING '✗ VAPID private key is still not marked as sensitive!';
  END IF;
END $$;
