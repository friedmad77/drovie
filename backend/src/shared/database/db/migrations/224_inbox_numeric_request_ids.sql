-- Migration: 224_inbox_numeric_request_ids
-- Created: 2026-11-16
--
-- PLX-346: the TV-episode "available" path wrote inbox rows with
-- "request_id": "1098" (a string) instead of a number, from 2026-11-10 on.
-- The iOS app decodes the inbox as one list, so a single such row left the
-- whole inbox empty. The writer now normalizes ids; this repairs the rows
-- already written. Idempotent: only string values are touched, and only
-- those that are plain digits.

-- UP migration
UPDATE notifications
   SET data = jsonb_set(data, '{request_id}', to_jsonb((data->>'request_id')::bigint))
 WHERE jsonb_typeof(data->'request_id') = 'string'
   AND data->>'request_id' ~ '^[0-9]{1,15}$';

UPDATE notifications
   SET data = jsonb_set(data, '{media_id}', to_jsonb((data->>'media_id')::bigint))
 WHERE jsonb_typeof(data->'media_id') = 'string'
   AND data->>'media_id' ~ '^[0-9]{1,15}$';

-- Anything else that is not a number cannot be decoded by clients; drop the key.
UPDATE notifications
   SET data = data - 'request_id'
 WHERE jsonb_typeof(data->'request_id') NOT IN ('number', 'null');

UPDATE notifications
   SET data = data - 'media_id'
 WHERE jsonb_typeof(data->'media_id') NOT IN ('number', 'null');
