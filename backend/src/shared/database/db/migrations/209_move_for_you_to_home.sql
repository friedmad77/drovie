-- Migration: 209_move_for_you_to_home
-- Created: 2026-11-14
--
-- Web IA (Option A): For You now renders on Home instead of Discover. The web
-- renders Home shelves in homepage_section_order, where for-you sat in front of
-- the first catalog shelf, i.e. after every Home shelf. Move it to just after
-- continue-watching (or user-requests) so it lands near the top of Home.
--
-- iOS reads the same list but only acts on catalog ids and pinned lists, so
-- this move changes nothing there. Rerunning gives the same result.

WITH cur AS (
  SELECT value::jsonb AS v
  FROM settings
  WHERE key = 'homepage_section_order'
    AND value LIKE '[%'
),
items AS (
  SELECT t.e, t.o
  FROM cur, jsonb_array_elements_text(cur.v) WITH ORDINALITY AS t(e, o)
),
anchor AS (
  SELECT COALESCE(
    (SELECT o FROM items WHERE e = 'continue-watching'),
    (SELECT o FROM items WHERE e = 'user-requests'),
    0
  ) AS a
),
reordered AS (
  SELECT e, CASE WHEN e = 'for-you' THEN (SELECT a FROM anchor) + 0.5 ELSE o END AS k
  FROM items
)
UPDATE settings
SET value = (SELECT jsonb_agg(e ORDER BY k)::text FROM reordered)
WHERE key = 'homepage_section_order'
  AND value LIKE '[%'
  AND value::jsonb ? 'for-you';
