-- Migration: 174_create_apns_subscriptions
-- Native iOS push delivery via APNs, alongside existing W3C web push.

CREATE TABLE IF NOT EXISTS apns_subscriptions (
    id           SERIAL PRIMARY KEY,
    user_id_int  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username     VARCHAR(255) NOT NULL,
    device_token VARCHAR(255) NOT NULL UNIQUE,
    bundle_id    VARCHAR(255) NOT NULL,
    is_production BOOLEAN NOT NULL DEFAULT TRUE,
    user_agent   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_apns_subs_user_id ON apns_subscriptions(user_id_int);
