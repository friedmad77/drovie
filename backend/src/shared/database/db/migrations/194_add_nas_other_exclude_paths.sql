-- Migration 194: Paths the "Other" storage walk skips
-- Migration 122 counted everything under /media outside Movies and TV as
-- "Other", which includes a downloader's staging folder. Walking it is not
-- free on Docker Desktop for macOS: every file the walk stats leaves the VM
-- holding a host-side handle that outlives the container, so when the
-- downloader deletes the file on the SMB share, macOS cannot finish the
-- delete and parks it as a full-size .smbdelete* tombstone until Docker
-- restarts. Comma- or newline-separated container paths; a path that does not
-- exist is harmless.

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('nas_other_exclude_paths', '/media/Put.io Downloads', 'Paths the "Other" storage scan skips (comma-separated), e.g. a downloader''s staging folder', 'storage', false)
ON CONFLICT (key) DO NOTHING;
