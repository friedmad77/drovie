-- Database initialization script

-- Users table for authentication
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(255) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    display_name VARCHAR(255),
    plex_user_id VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Movie requests table with extended fields
CREATE TABLE IF NOT EXISTS requests (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    tmdb_id INTEGER NOT NULL,
    title VARCHAR(500) NOT NULL,
    year INTEGER,
    poster_path VARCHAR(500),
    overview TEXT,
    status VARCHAR(50) DEFAULT 'pending',
    requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    notes TEXT,
    -- Extended movie fields (from migration 004)
    content_rating VARCHAR(10),
    imdb_id VARCHAR(20),
    rotten_tomatoes_critics INTEGER,
    rotten_tomatoes_audience INTEGER,
    popularity DECIMAL(10,3),
    -- put.io tracking fields (from migration 006)
    putio_transfer_id INTEGER,
    putio_transfer_status VARCHAR(50),
    putio_transfer_progress DECIMAL(5,2) DEFAULT 0.00,
    putio_transfer_speed BIGINT DEFAULT 0,
    putio_transfer_eta INTEGER,
    putio_transfer_added_at TIMESTAMP,
    putio_transfer_completed_at TIMESTAMP
);

-- Settings table for storing server configuration (from migration 002)
CREATE TABLE IF NOT EXISTS settings (
    id SERIAL PRIMARY KEY,
    key VARCHAR(255) UNIQUE NOT NULL,
    value TEXT,
    description TEXT,
    category VARCHAR(100) DEFAULT 'general',
    is_sensitive BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_requests_user_id ON requests(user_id);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_requests_imdb_id ON requests(imdb_id);
CREATE INDEX IF NOT EXISTS idx_requests_putio_transfer_id ON requests(putio_transfer_id);
CREATE INDEX IF NOT EXISTS idx_requests_putio_transfer_status ON requests(putio_transfer_status);
CREATE INDEX IF NOT EXISTS idx_settings_key ON settings(key);
CREATE INDEX IF NOT EXISTS idx_settings_category ON settings(category);

-- Insert default settings (from migrations 002, 003, 005)
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
    -- UI Features
    ('enable_request_statistics', 'true', 'Show request statistics section on homepage', 'ui_features', false),
    ('enable_trending_movies', 'true', 'Show trending movies section on homepage', 'ui_features', false),
    ('enable_recently_added', 'true', 'Show recently added movies section on homepage', 'ui_features', false),
    ('enable_torrent_search', 'true', 'Enable torrent search functionality for admin users', 'ui_features', false),
    ('putio_enabled', 'false', 'Enable put.io integration for torrent downloads', 'ui_features', false),
    
    -- API Keys
    ('tmdb_api_key', '', 'The Movie Database API key', 'api_keys', true),
    ('omdb_api_key', '', 'Open Movie Database API key for Rotten Tomatoes ratings', 'api_keys', true),
    ('putio_oauth_token', '', 'put.io OAuth token for API access', 'api_keys', true),
    
    -- Plex Configuration
    ('plex_server_url', 'http://localhost:32400', 'Plex Media Server URL', 'plex_config', false),
    ('plex_public_url', 'https://app.plex.tv', 'Public Plex URL for email links (use https://app.plex.tv for standard web access)', 'plex_config', false),
    ('plex_token', '', 'Plex authentication token', 'plex_config', true),
    
    -- Torrent Configuration
    ('jackett_url', 'http://plex-request-jackett:9117', 'Jackett server URL for torrent search', 'torrent_config', false),
    ('jackett_api_key', '', 'Jackett API key for torrent indexer access', 'torrent_config', true),
    ('jackett_timeout', '10000', 'Timeout for Jackett API requests in milliseconds', 'torrent_config', false),
    ('torrent_trackers_configured', '', 'Comma-separated list of configured private trackers', 'torrent_config', false),
    ('putio_download_folder', '0', 'Default folder ID for put.io downloads (0 = root)', 'torrent_config', false),
    ('putio_webhook_url', '', 'Webhook URL for put.io download completion notifications', 'torrent_config', false),
    ('putio_auto_delete_after_download', 'false', 'Automatically delete files from put.io after download', 'torrent_config', false),
    ('putio_timeout', '30000', 'Timeout for put.io API requests in milliseconds', 'torrent_config', false),
    
    -- Content Filtering
    ('filter_adult_content', 'true', 'Filter adult/explicit content from TMDB search results', 'content_filtering', false),
    
    -- Email Configuration
    ('email_notifications_enabled', 'true', 'Enable email notifications for movie requests', 'email_config', false),
    ('email_notify_user_on_request', 'true', 'Send acknowledgment email to user when they request a movie', 'email_config', false),
    ('email_notify_user_on_available', 'true', 'Send notification email to user when their requested movie becomes available', 'email_config', false),
    ('email_notify_admin_on_request', 'true', 'Send notification email to admins when a new movie is requested', 'email_config', false),
    ('email_app_url', 'http://localhost:3000', 'Application URL for links in emails', 'email_config', false),
    ('email_delivery_user_request', 'immediate', 'Delivery method for user request acknowledgment emails (immediate/queued)', 'email_config', false),
    ('email_delivery_admin_request', 'immediate', 'Delivery method for admin new request notification emails (immediate/queued)', 'email_config', false),
    ('email_delivery_movie_available', 'queued', 'Delivery method for movie available notification emails (immediate/queued)', 'email_config', false)
ON CONFLICT (key) DO NOTHING;