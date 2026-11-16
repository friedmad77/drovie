import React, { useEffect, useState } from 'react';

type Field = 'movies' | 'tv';

interface Props {
  userId: number;
  /** This person's own limits; null uses the default. */
  movies: number | null | undefined;
  tv: number | null | undefined;
  /** The weekly defaults from General › Requests; null or 0 is no limit. */
  defaults: { movies: number | null; tv: number | null } | null;
  onSaved: (userId: number, field: Field, value: number | null) => void;
  onError: (message: string) => void;
}

const LABELS: Record<Field, string> = { movies: 'Movies', tv: 'TV seasons' };

function placeholderFor(defaultLimit: number | null | undefined): string {
  return defaultLimit && defaultLimit > 0 ? `Default ${defaultLimit}` : 'No limit';
}

/**
 * Per-person weekly request limits on the Users page (PLX-291). Blank uses the
 * default from General › Requests, 0 means no limit for this person, any other
 * number is their own limit. Saves when the field loses focus.
 */
export const UserRequestLimits: React.FC<Props> = ({ userId, movies, tv, defaults, onSaved, onError }) => {
  const toText = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [draft, setDraft] = useState<Record<Field, string>>({ movies: toText(movies), tv: toText(tv) });
  const [saving, setSaving] = useState<Field | null>(null);

  useEffect(() => {
    setDraft({ movies: toText(movies), tv: toText(tv) });
  }, [movies, tv]);

  const save = async (field: Field) => {
    const text = draft[field].trim();
    const current = field === 'movies' ? movies : tv;
    const value = text === '' ? null : Number(text);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 1000)) {
      onError('A limit is a whole number from 0 to 1000, or blank for the default.');
      setDraft(d => ({ ...d, [field]: toText(current) }));
      return;
    }
    if (value === (current ?? null)) return;

    setSaving(field);
    try {
      const response = await fetch(`/api/users/${userId}/request-limits`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [field]: value }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update the request limit');
      }
      onSaved(userId, field, value);
    } catch (err) {
      setDraft(d => ({ ...d, [field]: toText(current) }));
      onError(err instanceof Error ? err.message : 'Failed to update the request limit');
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400" data-testid={`request-limits-${userId}`}>
      <span>Weekly limit:</span>
      {(['movies', 'tv'] as const).map(field => (
        <label key={field} className="inline-flex items-center gap-1">
          <span>{LABELS[field]}</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={draft[field]}
            placeholder={placeholderFor(defaults?.[field])}
            disabled={saving === field}
            aria-label={`${LABELS[field]} per week`}
            onChange={e => setDraft(d => ({ ...d, [field]: e.target.value }))}
            onBlur={() => save(field)}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            className="w-24 px-2 py-0.5 rounded bg-gray-800 text-gray-200 border border-gray-600 focus:border-plex-orange focus:outline-none placeholder:text-gray-500 disabled:opacity-50"
          />
        </label>
      ))}
    </div>
  );
};

UserRequestLimits.displayName = 'UserRequestLimits';
