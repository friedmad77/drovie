-- Add TV show requests table
-- This migration creates the table structure for TV show requests with season/episode tracking

-- Create TV show requests table
CREATE TABLE IF NOT EXISTS tv_show_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tmdb_id INTEGER NOT NULL,
    show_title VARCHAR(255) NOT NULL,
    show_overview TEXT,
    poster_path VARCHAR(255),
    backdrop_path VARCHAR(255),
    first_air_date DATE,
    vote_average DECIMAL(3,1),
    genre_ids INTEGER[],
    number_of_seasons INTEGER,
    number_of_episodes INTEGER,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    imdb_id VARCHAR(20),
    content_rating VARCHAR(10),
    
    -- Season/episode specific request details
    requested_seasons INTEGER[] DEFAULT ARRAY[]::INTEGER[], -- Empty array means all seasons
    requested_episodes JSONB DEFAULT '{}', -- Format: {"1": [1,2,3], "2": "all"}
    
    -- Request metadata
    requested_by VARCHAR(255) NOT NULL,
    requestor_email VARCHAR(255),
    requested_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    notes TEXT,
    
    -- Status tracking
    approved_at TIMESTAMP WITH TIME ZONE,
    rejected_at TIMESTAMP WITH TIME ZONE,
    available_at TIMESTAMP WITH TIME ZONE,
    archived_at TIMESTAMP WITH TIME ZONE,
    
    -- Plex integration
    is_available_on_plex BOOLEAN DEFAULT FALSE,
    is_manual_override BOOLEAN DEFAULT FALSE,
    plex_library_name VARCHAR(255),
    
    -- Put.io transfer tracking
    putio_transfer_id INTEGER,
    putio_transfer_status VARCHAR(50),
    putio_transfer_progress INTEGER DEFAULT 0,
    putio_transfer_speed BIGINT,
    putio_transfer_eta INTEGER,
    putio_transfer_added_at TIMESTAMP WITH TIME ZONE,
    putio_transfer_completed_at TIMESTAMP WITH TIME ZONE,
    
    -- Notification tracking
    notification_sent BOOLEAN DEFAULT FALSE,
    notification_sent_at TIMESTAMP WITH TIME ZONE,
    
    -- Audit fields
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_tv_show_requests_tmdb_id ON tv_show_requests(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_tv_show_requests_status ON tv_show_requests(status);
CREATE INDEX IF NOT EXISTS idx_tv_show_requests_requested_by ON tv_show_requests(requested_by);
CREATE INDEX IF NOT EXISTS idx_tv_show_requests_requested_at ON tv_show_requests(requested_at);
CREATE INDEX IF NOT EXISTS idx_tv_show_requests_is_available_on_plex ON tv_show_requests(is_available_on_plex);

-- Create trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_tv_show_requests_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_tv_show_requests_updated_at ON tv_show_requests;
CREATE TRIGGER update_tv_show_requests_updated_at
    BEFORE UPDATE ON tv_show_requests
    FOR EACH ROW
    EXECUTE FUNCTION update_tv_show_requests_updated_at();