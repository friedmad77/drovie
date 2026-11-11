// GET   /api/taste/preferences  — fetch (lazy-creates defaults).
// PATCH /api/taste/preferences  — partial update of muted/boosted genres
//                                 and personalization_enabled.

import express from 'express';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import tasteSignalService from '../services/tasteSignalService';
import {
  UserTastePreferences,
  UserTastePreferencesResponse,
  UserTastePreferencesUpdate,
} from '../types';

const logger = createServiceLogger('Personalization-PreferencesRoute');
const router = express.Router();


interface TmdbGenre { id: number; name: string }

// Process-local cache for the TMDB movie genre catalog. ~20 entries, changes
// rarely. 24h TTL — hitting TMDB once per process per day is fine.
let genreCache: { genres: TmdbGenre[]; fetchedAt: number } | null = null;
const GENRE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

async function getAvailableGenres(): Promise<TmdbGenre[]> {
  if (genreCache && Date.now() - genreCache.fetchedAt < GENRE_CACHE_TTL_MS) {
    return genreCache.genres;
  }
  const apiKey = await configHelper.getTmdbApiKey();
  if (!apiKey) {
    logger.warn('TMDB API key missing; returning empty genre list');
    return [];
  }
  try {
    const response = await tmdbGet(`/genre/movie/list`, {
      params: { api_key: apiKey, language: 'en-US' },
      timeout: 5000,
    });
    const genres: TmdbGenre[] = (response.data?.genres ?? []).map((g: { id: number; name: string }) => ({
      id: g.id,
      name: g.name,
    }));
    genreCache = { genres, fetchedAt: Date.now() };
    return genres;
  } catch (error) {
    logger.warn('Failed to fetch TMDB genres:', error);
    return genreCache?.genres ?? [];
  }
}

const DEFAULT_PREFS: UserTastePreferences = {
  mutedGenreIds: [],
  boostedGenreIds: [],
  personalizationEnabled: true,
};

async function loadOrCreatePreferences(userId: number): Promise<UserTastePreferences> {
  const result = await pool.query(
    `SELECT muted_genre_ids, boosted_genre_ids, personalization_enabled
     FROM user_taste_preferences
     WHERE user_id = $1`,
    [userId]
  );

  if (result.rows.length === 0) {
    await pool.query(
      `INSERT INTO user_taste_preferences (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );
    return { ...DEFAULT_PREFS };
  }

  const row = result.rows[0];
  return {
    mutedGenreIds: row.muted_genre_ids ?? [],
    boostedGenreIds: row.boosted_genre_ids ?? [],
    personalizationEnabled: row.personalization_enabled ?? true,
  };
}

function validateGenreIds(value: unknown, field: string): { ok: true; ids: number[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: `${field} must be an array of integers` };
  const ids: number[] = [];
  for (const v of value) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
      return { ok: false, error: `${field} must contain non-negative integers` };
    }
    ids.push(v);
  }
  return { ok: true, ids };
}

router.get('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const [prefs, availableGenres] = await Promise.all([
      loadOrCreatePreferences(user.id),
      getAvailableGenres(),
    ]);

    // Touching the preferences endpoint is also a fine moment to trigger the
    // PMS warm-up — covers the case where a user opens Settings before
    // submitting any signals.
    void tasteSignalService.countForUser(user.id).catch(() => 0);

    const response: UserTastePreferencesResponse = { ...prefs, availableGenres };
    res.json(response);
  } catch (error) {
    logger.error('Error fetching taste preferences:', error);
    res.status(500).json({ error: 'Failed to fetch taste preferences' });
  }
});

router.patch('/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const body = (req.body ?? {}) as Partial<Record<keyof UserTastePreferencesUpdate, unknown>>;

    // Build SET clauses dynamically so partial updates don't clobber omitted
    // fields. updated_at always bumps.
    const setClauses: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [user.id];
    let paramIdx = 2;

    if (body.mutedGenreIds !== undefined) {
      const result = validateGenreIds(body.mutedGenreIds, 'mutedGenreIds');
      if (!result.ok) return res.status(400).json({ error: result.error });
      setClauses.push(`muted_genre_ids = $${paramIdx}`);
      params.push(result.ids);
      paramIdx++;
    }
    if (body.boostedGenreIds !== undefined) {
      const result = validateGenreIds(body.boostedGenreIds, 'boostedGenreIds');
      if (!result.ok) return res.status(400).json({ error: result.error });
      setClauses.push(`boosted_genre_ids = $${paramIdx}`);
      params.push(result.ids);
      paramIdx++;
    }
    if (body.personalizationEnabled !== undefined) {
      if (typeof body.personalizationEnabled !== 'boolean') {
        return res.status(400).json({ error: 'personalizationEnabled must be a boolean' });
      }
      setClauses.push(`personalization_enabled = $${paramIdx}`);
      params.push(body.personalizationEnabled);
      paramIdx++;
    }

    // Upsert: if the row doesn't exist yet, INSERT defaults then ON CONFLICT
    // applies the patched fields. This is two paths fused — keeps the route
    // idempotent for first-time users.
    if (setClauses.length === 1) {
      // Only updated_at — nothing to patch. Return current state.
      const prefs = await loadOrCreatePreferences(user.id);
      const availableGenres = await getAvailableGenres();
      return res.json({ ...prefs, availableGenres });
    }

    await pool.query(
      `INSERT INTO user_taste_preferences (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id]
    );
    await pool.query(
      `UPDATE user_taste_preferences SET ${setClauses.join(', ')} WHERE user_id = $1`,
      params
    );

    const [prefs, availableGenres] = await Promise.all([
      loadOrCreatePreferences(user.id),
      getAvailableGenres(),
    ]);
    res.json({ ...prefs, availableGenres });
  } catch (error) {
    logger.error('Error updating taste preferences:', error);
    res.status(500).json({ error: 'Failed to update taste preferences' });
  }
});

export default router;
