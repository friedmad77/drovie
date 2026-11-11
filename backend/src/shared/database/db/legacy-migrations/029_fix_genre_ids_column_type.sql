-- Migration: Fix genre_ids column type from integer[] to json
-- This fixes the PostgreSQL array literal parsing error

-- Check if genre_ids column exists and is not already json type
DO $$ 
BEGIN 
    -- Only alter if column exists and is not already json
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'requests' 
        AND column_name = 'genre_ids' 
        AND data_type != 'json'
    ) THEN
        -- Convert integer[] to json for genre_ids column
        ALTER TABLE public.requests 
        ALTER COLUMN genre_ids TYPE json 
        USING CASE 
            WHEN genre_ids IS NULL THEN '[]'::json
            ELSE json_build_array(genre_ids)
        END;
    END IF;
    
    -- Ensure default value is set (safe to run multiple times)
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'requests') THEN
        ALTER TABLE public.requests ALTER COLUMN genre_ids SET DEFAULT '[]'::json;
    END IF;
END $$;