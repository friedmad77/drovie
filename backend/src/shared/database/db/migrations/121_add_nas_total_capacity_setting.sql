-- Add manual NAS total capacity setting to work around Docker Desktop for Mac limitation
-- Docker bind mounts of SMB network shares don't expose correct filesystem stats via df
-- This setting allows manual configuration of total NAS capacity in GB

-- Add NAS total capacity setting (16 TiB = ~17,592 GB, round to 17,000 GB for cleaner display)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('nas_total_capacity_gb', '17000', 'Total NAS storage capacity in GB (manually configured)', 'storage', false)
ON CONFLICT (key) DO NOTHING;

-- Add comment explaining the limitation
COMMENT ON COLUMN settings.value IS 'Setting value as string. For nas_total_capacity_gb: total capacity in GB (Docker cannot read NAS stats via df on macOS).';
