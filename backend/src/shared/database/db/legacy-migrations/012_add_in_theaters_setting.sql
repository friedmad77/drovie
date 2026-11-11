-- Add In Theaters setting for homepage display
INSERT INTO public.settings (key, value, description, category, created_at) 
VALUES (
    'show_in_theaters',
    'true',
    'Show In Theaters section on homepage',
    'homepage',
    CURRENT_TIMESTAMP
);