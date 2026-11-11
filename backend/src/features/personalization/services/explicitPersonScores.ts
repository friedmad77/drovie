// Shared loader for the user's explicit person thumbs — `media_type='person'`
// `source='explicit'` taste signals, recency-decayed and summed per person.
// Positive net score = like, negative = dislike. Reused by both the actor
// shelf and the director recommendation endpoint so the two surfaces stay
// in lockstep when the window, decay, or weight handling is tuned.

import { pool } from '../../../shared/database/db';
import { TASTE_HALF_LIFE_DAYS, recencyDecay } from '../types';

interface ExplicitPersonRow {
  tmdb_id: number;
  kind: 'like' | 'dislike';
  weight: string;
  occurred_at: Date;
}

export async function loadExplicitPersonScores(userId: number): Promise<Map<number, number>> {
  const result = await pool.query<ExplicitPersonRow>(
    `SELECT tmdb_id, kind, weight, occurred_at
     FROM taste_signals
     WHERE user_id = $1
       AND media_type = 'person'
       AND source = 'explicit'
       AND kind IN ('like', 'dislike')
       AND occurred_at > NOW() - ($2 || ' days')::interval`,
    [userId, TASTE_HALF_LIFE_DAYS * 4],
  );

  const scores = new Map<number, number>();
  const now = Date.now();
  for (const row of result.rows) {
    const w = parseFloat(row.weight);
    if (!Number.isFinite(w)) continue;
    scores.set(row.tmdb_id, (scores.get(row.tmdb_id) ?? 0) + w * recencyDecay(row.occurred_at, now));
  }
  return scores;
}
