-- Migration 074: Ensure refresh_tokens table exists
-- This migration ensures the refresh_tokens table is created if missing
-- Addresses missing refresh_tokens table error in production

DO $$
BEGIN
    -- Create refresh_tokens table if it doesn't exist
    CREATE TABLE IF NOT EXISTS public.refresh_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        token_hash VARCHAR(64) NOT NULL,
        device_id VARCHAR(64) NOT NULL,
        device_name VARCHAR(255),
        user_agent TEXT,
        ip_address INET,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
        last_used_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        revoked BOOLEAN DEFAULT false NOT NULL,
        revoked_at TIMESTAMP,
        revoked_reason VARCHAR(255)
    );

    -- Create indexes if they don't exist
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_device_id ON public.refresh_tokens(device_id);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON public.refresh_tokens(expires_at);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_last_used_at ON public.refresh_tokens(last_used_at);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_revoked ON public.refresh_tokens(revoked);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON public.refresh_tokens(token_hash);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON public.refresh_tokens(user_id);

    -- Create unique constraint for active tokens per device
    CREATE UNIQUE INDEX IF NOT EXISTS idx_refresh_tokens_unique_device
        ON public.refresh_tokens(user_id, device_id)
        WHERE revoked = false;

    -- Add foreign key constraint if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE constraint_name = 'refresh_tokens_user_id_fkey'
        AND table_name = 'refresh_tokens'
        AND table_schema = 'public'
    ) THEN
        ALTER TABLE public.refresh_tokens
            ADD CONSTRAINT refresh_tokens_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;

    RAISE NOTICE 'Migration 074 completed: Ensured refresh_tokens table exists with proper structure';

END;
$$;