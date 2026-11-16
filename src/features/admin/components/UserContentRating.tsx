import React, { useState } from 'react';

const RATING_CAPS = ['G', 'PG', 'PG-13', 'R'] as const;
type RatingCap = typeof RATING_CAPS[number];

const TV_EQUIVALENT: Record<RatingCap, string> = { G: 'TV-G', PG: 'TV-PG', 'PG-13': 'TV-14', R: 'TV-MA' };

interface Props {
  userId: number;
  value: string | null | undefined;
  onSaved: (userId: number, value: RatingCap | null) => void;
  onError: (message: string) => void;
}

/**
 * Kid accounts (PLX-291): the highest age rating this person sees in
 * Discover, search and lists, and can request. Unrated titles are hidden
 * too. Plex playback is left to Plex's own managed-user restrictions.
 */
export const UserContentRating: React.FC<Props> = ({ userId, value, onSaved, onError }) => {
  const [saving, setSaving] = useState(false);
  const current = RATING_CAPS.includes(value as RatingCap) ? (value as RatingCap) : '';

  const save = async (next: string) => {
    const maxRating = next === '' ? null : (next as RatingCap);
    if (maxRating === (current || null)) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/users/${userId}/content-rating`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ maxRating }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update the age rating limit');
      }
      onSaved(userId, maxRating);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update the age rating limit');
    } finally {
      setSaving(false);
    }
  };

  return (
    <label className="inline-flex flex-wrap items-center gap-2 text-xs text-gray-400" data-testid={`content-rating-${userId}`}>
      <span>Age rating:</span>
      <select
        value={current}
        disabled={saving}
        aria-label="Highest age rating"
        onChange={e => save(e.target.value)}
        className="px-2 py-0.5 rounded bg-gray-800 text-gray-200 border border-gray-600 focus:border-plex-orange focus:outline-none disabled:opacity-50"
      >
        <option value="">No limit</option>
        {RATING_CAPS.map(cap => (
          <option key={cap} value={cap}>Up to {cap} / {TV_EQUIVALENT[cap]}</option>
        ))}
      </select>
      {current && <span className="text-gray-500">Unrated titles are hidden too</span>}
    </label>
  );
};

UserContentRating.displayName = 'UserContentRating';
