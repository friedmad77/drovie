-- Add scheduler settings to the settings table
INSERT INTO public.settings (key, value, description, category) VALUES 
  ('scheduler_enabled', 'false', 'Enable/disable automatic Plex status checking', 'scheduler'),
  ('scheduler_interval_minutes', '60', 'How often to check for movie availability (in minutes)', 'scheduler')
ON CONFLICT (key) DO NOTHING;