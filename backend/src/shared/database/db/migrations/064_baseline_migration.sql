-- Baseline migration marker
-- This migration serves as a marker for the baseline schema.
-- All migrations before this point have been squashed into baseline_schema.sql

-- For fresh installations, the baseline schema is applied directly.
-- For existing installations, this migration acts as a no-op since
-- the database already contains all the structures from prior migrations.

-- No actual SQL changes needed - this is just a marker migration
SELECT 'Baseline migration marker - no changes needed' as message;