-- Migration 170: Admin toggle for the "Because you like <actor>" For You shelf.
-- Child setting under the for-you band — no homepage_section_order change.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
  'enable_for_you_actor_shelf',
  'true',
  'Enable the "Because you like <actor>" For You shelf',
  'ui_features',
  false
)
ON CONFLICT (key) DO NOTHING;
