-- Migration 181: Admin toggle for the "Because you like <director>" For You shelf.
-- Child setting under the for-you band — mirrors 170 (actor shelf). No
-- homepage_section_order change; the for-you band already exists.

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
  'enable_for_you_director_shelf',
  'true',
  'Enable the "Because you like <director>" For You shelf',
  'ui_features',
  false
)
ON CONFLICT (key) DO NOTHING;
