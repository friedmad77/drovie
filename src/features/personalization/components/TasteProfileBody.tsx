import React, { useEffect, useState } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Loader2, Sparkles } from '../../../shared/components/ui/icons';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { getTastePreferences } from '../services/tasteApi';
import type { TasteProfileResponse } from '../types';
import { TasteProfileHero } from './TasteProfileHero';
import { TopGenresPanel } from './TopGenresPanel';
import { FavoritePeoplePanel } from './FavoritePeoplePanel';
import { TitleCarousel } from './TitleCarousel';
import { DecadeHistogram } from './DecadeHistogram';

interface Props {
  /** The full /api/taste/profile response. */
  data: TasteProfileResponse | null;
  loading: boolean;
  error: string | null;
  /** Heading shown above the page (e.g. "Your Taste Profile" or admin variant). Empty hides it (the page supplies its own). */
  title: string;
  /** Optional subheading (e.g. "Built from N signals over X months"). */
  subtitle?: string;
  /** Optional banner shown above the hero (used by admin view). */
  banner?: React.ReactNode;
  /** Path to fall back to when the user has too few signals. */
  emptyStateActions?: React.ReactNode;
  /** Optional action rendered to the right of the page title (e.g. Regenerate). */
  headerAction?: React.ReactNode;
}

const monthsBetween = (fromIso: string, toIso: string): number => {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  const days = Math.max(0, Math.round((to - from) / (1000 * 60 * 60 * 24)));
  return Math.max(1, Math.round(days / 30));
};

export const TasteProfileBody: React.FC<Props> = ({
  data,
  loading,
  error,
  title,
  subtitle,
  banner,
  emptyStateActions,
  headerAction,
}) => {
  // Best-effort genre catalog for fallback labelling; empty on failure.
  const [availableGenres, setAvailableGenres] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    let cancelled = false;
    getTastePreferences()
      .then(prefs => {
        if (!cancelled) setAvailableGenres(prefs.availableGenres);
      })
      .catch(() => {
        /* non-fatal */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <Header title={title} subtitle={subtitle} action={headerAction} />
        <Card className="p-8 flex items-center justify-center gap-3 text-gray-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading your taste profile…</span>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Header title={title} subtitle={subtitle} action={headerAction} />
        <Card className="p-6 border-red-500/40">
          <p className="text-red-300 text-sm">{error}</p>
        </Card>
      </div>
    );
  }

  if (!data) return null;

  const { structured, summary, generatedAt, isStale, minSignalsRequired } = data;
  const apiKeyMissing = summary === null && structured.signalCount >= minSignalsRequired
    && generatedAt === null;

  // Empty state — too few signals to build a meaningful profile yet.
  if (structured.signalCount < minSignalsRequired) {
    return (
      <div className="space-y-6">
        <Header title={title} subtitle={subtitle} action={headerAction} />
        {banner}
        <Card className="p-8 space-y-4 text-center">
          <Sparkles className="h-8 w-8 text-plex-orange mx-auto" />
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-white">
              Your taste profile is just getting started
            </h2>
            <p className="text-gray-400 text-sm max-w-md mx-auto">
              We need at least {minSignalsRequired} taste signals (likes, dislikes, requests, watches)
              before we can paint a picture. You're at {structured.signalCount} so far.
            </p>
          </div>
          {emptyStateActions ?? (
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link to="/personalization">
                <Button variant="primary">Take the quick taste survey</Button>
              </Link>
              <Link to="/">
                <Button variant="secondary">Go like some titles</Button>
              </Link>
            </div>
          )}
        </Card>
      </div>
    );
  }

  const computedSubtitle = subtitle ?? (() => {
    if (!structured.firstSignalAt || !structured.lastSignalAt) return undefined;
    const months = monthsBetween(structured.firstSignalAt, structured.lastSignalAt);
    return `Built from ${structured.signalCount} signals over ${months} month${months === 1 ? '' : 's'}.`;
  })();

  return (
    <div className="space-y-6">
      <Header title={title} subtitle={computedSubtitle} action={headerAction} />
      {banner}
      <TasteProfileHero
        summary={summary}
        recentLoves={structured.recentLoves}
        generatedAt={generatedAt}
        isStale={isStale}
        apiKeyMissing={apiKeyMissing}
      />
      <TopGenresPanel genres={structured.topGenres} availableGenres={availableGenres} />
      <FavoritePeoplePanel people={structured.topPeople} />
      <TitleCarousel
        title="Recent Loves"
        description="Titles you've recently liked, watched, or requested."
        items={structured.recentLoves}
      />
      <TitleCarousel
        title="Things You Skip"
        description="What you've actively passed on."
        items={structured.skips}
        variant="muted"
        emptyText="You haven't skipped much yet."
      />
      <DecadeHistogram buckets={structured.decadeHistogram} />
    </div>
  );
};

const Header: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode }> = ({
  title,
  subtitle,
  action,
}) => (
  <div className="space-y-1">
    {(title || action) && (
      <div className={`flex items-center gap-3 flex-wrap ${title ? 'justify-between' : 'justify-end'}`}>
        {title && (
          <div className="flex items-center gap-3">
            <Sparkles className="h-6 w-6 text-plex-orange" />
            <h1 className="text-2xl font-bold text-white">{title}</h1>
          </div>
        )}
        {action}
      </div>
    )}
    {subtitle && <p className="text-gray-400 text-sm">{subtitle}</p>}
  </div>
);
