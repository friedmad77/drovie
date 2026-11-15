import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { Sparkles, Check, X, Loader2 } from '../../../shared/components/ui/icons';
import { getPosterUrl } from '../../../shared/utils/posterUtils';
import {
  getSurveyPair,
  getTastePreferences,
  postSurveyResponse,
  updateTastePreferences,
} from '../services/tasteApi';
import type { SurveyCard, SurveyPair, UserTastePreferencesResponse } from '../types';

type Status = 'idle' | 'loading' | 'saving' | 'error';

/** `embedded`: rendered inside the Your taste page, which supplies the page chrome and title. */
export const PersonalizationPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [prefs, setPrefs] = useState<UserTastePreferencesResponse | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Draft values so users can toggle chips locally before saving.
  const [enabled, setEnabled] = useState(true);
  const [boostedIds, setBoostedIds] = useState<Set<number>>(new Set());
  const [mutedIds, setMutedIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setStatus('loading');
        const response = await getTastePreferences();
        if (cancelled) return;
        setPrefs(response);
        setEnabled(response.personalizationEnabled);
        setBoostedIds(new Set(response.boostedGenreIds));
        setMutedIds(new Set(response.mutedGenreIds));
        setStatus('idle');
      } catch (err) {
        if (cancelled) return;
        console.error('[PersonalizationPage] load failed:', err);
        setError(err instanceof Error ? err.message : 'Failed to load preferences');
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleBoosted = useCallback((id: number) => {
    setBoostedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        // A genre can't be both boosted and muted.
        setMutedIds((muted) => {
          if (!muted.has(id)) return muted;
          const m = new Set(muted);
          m.delete(id);
          return m;
        });
      }
      return next;
    });
  }, []);

  const toggleMuted = useCallback((id: number) => {
    setMutedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        setBoostedIds((boosted) => {
          if (!boosted.has(id)) return boosted;
          const b = new Set(boosted);
          b.delete(id);
          return b;
        });
      }
      return next;
    });
  }, []);

  const isDirty = useMemo(() => {
    if (!prefs) return false;
    if (prefs.personalizationEnabled !== enabled) return true;
    const sameSet = (a: Set<number>, b: number[]) =>
      a.size === b.length && b.every((id) => a.has(id));
    return !(sameSet(boostedIds, prefs.boostedGenreIds) && sameSet(mutedIds, prefs.mutedGenreIds));
  }, [prefs, enabled, boostedIds, mutedIds]);

  const handleSave = useCallback(async () => {
    if (!prefs || !isDirty) return;
    setStatus('saving');
    setError(null);
    try {
      const response = await updateTastePreferences({
        personalizationEnabled: enabled,
        boostedGenreIds: Array.from(boostedIds),
        mutedGenreIds: Array.from(mutedIds),
      });
      setPrefs(response);
      setBoostedIds(new Set(response.boostedGenreIds));
      setMutedIds(new Set(response.mutedGenreIds));
      setEnabled(response.personalizationEnabled);
      setToast('Preferences saved');
      window.setTimeout(() => setToast(null), 2500);
      setStatus('idle');
    } catch (err) {
      console.error('[PersonalizationPage] save failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to save preferences');
      setStatus('error');
    }
  }, [prefs, isDirty, enabled, boostedIds, mutedIds]);

  const genres = prefs?.availableGenres ?? [];

  const content = (
      <div className="space-y-6">
        {!embedded && (
          <div className="flex items-center gap-3">
            <Sparkles className="h-6 w-6 text-plex-orange" />
            <h1 className="text-2xl font-bold">Personalization</h1>
          </div>
        )}

        <p className="text-gray-400 text-sm">
          Control how your taste signals shape the <span className="text-white">For You</span>{' '}
          recommendations on the homepage.
        </p>

        {status === 'loading' && (
          <Card className="p-6 flex items-center gap-3 text-gray-300">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Loading your preferences…</span>
          </Card>
        )}

        {status === 'error' && !prefs && (
          <Card className="p-6 border-red-500/40">
            <p className="text-red-300 text-sm">{error ?? 'Something went wrong.'}</p>
          </Card>
        )}

        {prefs && <TasteSurveySection enabled={enabled} />}

        {prefs && (
          <>
            <Card className="p-6">
              <label className="flex items-start gap-4 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-plex-orange"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                <div className="flex-1">
                  <div className="text-white font-medium">Enable personalization</div>
                  <p className="text-gray-400 text-sm mt-1">
                    When turned off, the For You shelves are hidden and no new implicit signals
                    influence ranking. Your existing signals remain stored and will resume taking
                    effect if you turn this back on.
                  </p>
                </div>
              </label>
            </Card>

            <Card className="p-6 space-y-3">
              <div>
                <h2 className="text-lg font-semibold">Boost genres</h2>
                <p className="text-gray-400 text-sm mt-1">
                  Titles in these genres get a higher ranking in For You.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {genres.map((g) => {
                  const active = boostedIds.has(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleBoosted(g.id)}
                      disabled={!enabled}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm border transition-colors ${
                        active
                          ? 'bg-plex-orange text-black border-plex-orange'
                          : 'bg-white/5 text-gray-200 border-white/20 hover:bg-white/10'
                      } ${!enabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      <span>{g.name}</span>
                    </button>
                  );
                })}
                {genres.length === 0 && (
                  <span className="text-gray-500 text-sm">No genres available yet.</span>
                )}
              </div>
            </Card>

            <Card className="p-6 space-y-3">
              <div>
                <h2 className="text-lg font-semibold">Mute genres</h2>
                <p className="text-gray-400 text-sm mt-1">
                  Titles in these genres are down-weighted in For You.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {genres.map((g) => {
                  const active = mutedIds.has(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleMuted(g.id)}
                      disabled={!enabled}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm border transition-colors ${
                        active
                          ? 'bg-red-600 text-white border-red-500'
                          : 'bg-white/5 text-gray-200 border-white/20 hover:bg-white/10'
                      } ${!enabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      {active && <X className="h-3.5 w-3.5" />}
                      <span>{g.name}</span>
                    </button>
                  );
                })}
                {genres.length === 0 && (
                  <span className="text-gray-500 text-sm">No genres available yet.</span>
                )}
              </div>
            </Card>

            {error && status !== 'loading' && (
              <p className="text-red-300 text-sm">{error}</p>
            )}

            {toast && (
              <p className="text-green-300 text-sm flex items-center gap-2">
                <Check className="h-4 w-4" />
                {toast}
              </p>
            )}

            <div className="flex items-center justify-end gap-3">
              <Button
                variant="primary"
                onClick={handleSave}
                disabled={!isDirty || status === 'saving'}
              >
                {status === 'saving' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Saving…
                  </>
                ) : (
                  'Save preferences'
                )}
              </Button>
            </div>
          </>
        )}
      </div>
  );

  if (embedded) return content;

  return (
    <div
      className="min-h-screen bg-plex-black text-white px-4 sm:px-6 lg:px-8 pb-32 sm:pb-24 lg:pb-8"
      style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}
    >
      <div className="max-w-3xl mx-auto">{content}</div>
    </div>
  );
};

interface TasteSurveySectionProps {
  enabled: boolean;
}

const TasteSurveySection: React.FC<TasteSurveySectionProps> = ({ enabled }) => {
  const [pair, setPair] = useState<SurveyPair | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadNext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await getSurveyPair();
      setPair(response.pair);
    } catch (err) {
      console.error('[TasteSurvey] failed to load pair:', err);
      setError(err instanceof Error ? err.message : 'Failed to load survey');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  const handlePick = useCallback(
    async (pickedTmdbId: number, droppedTmdbId: number) => {
      if (submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await postSurveyResponse(pickedTmdbId, droppedTmdbId, 'movie');
        await loadNext();
      } catch (err) {
        console.error('[TasteSurvey] failed to record response:', err);
        setError(err instanceof Error ? err.message : 'Failed to record pick');
      } finally {
        setSubmitting(false);
      }
    },
    [loadNext, submitting]
  );

  // Hide the card once the candidate pool is exhausted — every popular
  // title in rotation already has a signal from this user.
  const exhausted = !loading && !error && !pair;
  if (!enabled || exhausted) return null;

  return (
    <Card className="p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Quick taste check</h2>
        <p className="text-gray-400 text-sm mt-1">
          Pick the movie you'd rather watch. Each tap teaches your For You shelves —
          stop whenever you like.
        </p>
      </div>

      {loading && (
        <div className="flex items-center gap-3 text-gray-300 py-8 justify-center">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading next pair…</span>
        </div>
      )}

      {!loading && error && (
        <p className="text-red-300 text-sm">{error}</p>
      )}

      {!loading && pair && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <SurveyCardButton
              card={pair.a}
              disabled={submitting}
              onPick={() => handlePick(pair.a.tmdbId, pair.b.tmdbId)}
            />
            <SurveyCardButton
              card={pair.b}
              disabled={submitting}
              onPick={() => handlePick(pair.b.tmdbId, pair.a.tmdbId)}
            />
          </div>
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => void loadNext()}
              disabled={submitting}
              className="text-sm text-gray-400 hover:text-white disabled:opacity-40"
            >
              Skip pair
            </button>
          </div>
        </>
      )}
    </Card>
  );
};

interface SurveyCardButtonProps {
  card: SurveyCard;
  disabled: boolean;
  onPick: () => void;
}

const SurveyCardButton: React.FC<SurveyCardButtonProps> = ({ card, disabled, onPick }) => {
  // sizeIndex=1 => w342, the smallest TMDB size that still looks crisp at
  // the 2-up grid width on desktop.
  const posterUrl = getPosterUrl(card.posterPath, 1);
  const year = card.releaseDate ? card.releaseDate.slice(0, 4) : '';

  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className="group relative block overflow-hidden rounded-lg bg-white/5 border border-white/10 hover:border-plex-orange transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-left"
    >
      <img
        src={posterUrl}
        alt={card.title}
        className="w-full aspect-[2/3] object-cover"
        loading="lazy"
      />
      <div className="p-3">
        <div className="text-white text-sm font-medium line-clamp-2">{card.title}</div>
        {year && <div className="text-gray-400 text-xs mt-0.5">{year}</div>}
      </div>
    </button>
  );
};
