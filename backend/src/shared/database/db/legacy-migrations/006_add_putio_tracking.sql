-- Add put.io transfer tracking columns to requests table
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_id INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_status VARCHAR(50);
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_progress DECIMAL(5,2) DEFAULT 0.00;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_speed BIGINT DEFAULT 0;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_eta INTEGER;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_added_at TIMESTAMP;
ALTER TABLE public.requests ADD COLUMN IF NOT EXISTS putio_transfer_completed_at TIMESTAMP;

-- Add index for efficient queries
CREATE INDEX IF NOT EXISTS idx_requests_putio_transfer_id ON public.requests(putio_transfer_id);
CREATE INDEX IF NOT EXISTS idx_requests_putio_transfer_status ON public.requests(putio_transfer_status);