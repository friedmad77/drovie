-- Migration 087: Diagnose actual schema state
-- Shows what columns actually exist vs. what our code expects

DO $$
DECLARE
    col_record RECORD;
    table_name_var TEXT;
BEGIN
    RAISE NOTICE 'Starting migration 087: Schema diagnosis...';

    -- Check actual columns in requests table
    RAISE NOTICE '=== REQUESTS TABLE COLUMNS ===';
    FOR col_record IN
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_name = 'requests' AND table_schema = 'public'
        ORDER BY ordinal_position
    LOOP
        RAISE NOTICE 'requests.%: % (% %)',
            col_record.column_name,
            col_record.data_type,
            CASE WHEN col_record.is_nullable = 'YES' THEN 'nullable' ELSE 'not null' END,
            COALESCE('default: ' || col_record.column_default, 'no default');
    END LOOP;

    -- Check actual columns in tv_requests table
    RAISE NOTICE '=== TV_REQUESTS TABLE COLUMNS ===';
    FOR col_record IN
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_name = 'tv_requests' AND table_schema = 'public'
        ORDER BY ordinal_position
    LOOP
        RAISE NOTICE 'tv_requests.%: % (% %)',
            col_record.column_name,
            col_record.data_type,
            CASE WHEN col_record.is_nullable = 'YES' THEN 'nullable' ELSE 'not null' END,
            COALESCE('default: ' || col_record.column_default, 'no default');
    END LOOP;

    -- Check actual columns in settings table
    RAISE NOTICE '=== SETTINGS TABLE COLUMNS ===';
    FOR col_record IN
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_name = 'settings' AND table_schema = 'public'
        ORDER BY ordinal_position
    LOOP
        RAISE NOTICE 'settings.%: % (% %)',
            col_record.column_name,
            col_record.data_type,
            CASE WHEN col_record.is_nullable = 'YES' THEN 'nullable' ELSE 'not null' END,
            COALESCE('default: ' || col_record.column_default, 'no default');
    END LOOP;

    -- Check if settings table has any data
    DECLARE
        settings_count INTEGER;
    BEGIN
        SELECT COUNT(*) INTO settings_count FROM public.settings;
        RAISE NOTICE 'Settings table has % rows', settings_count;
    EXCEPTION
        WHEN undefined_table THEN
            RAISE NOTICE 'Settings table does not exist!';
    END;

    RAISE NOTICE 'Migration 087 completed: Schema diagnosis done';

END;
$$;