import React, { useMemo } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Sparkles } from '../../../shared/components/ui/icons';
import { getPosterUrl, handlePosterError } from '../../../shared/utils/posterUtils';
import { titleDetailHref } from '../utils/detailHref';
import type { TasteSummary, ProfileTitleReference } from '../types';

interface Props {
  summary: TasteSummary | null;
  recentLoves: ProfileTitleReference[];
  generatedAt: string | null;
  isStale: boolean;
  apiKeyMissing: boolean;
}

const friendlyAge = (iso: string | null): string => {
  if (!iso) return '';
  const generated = new Date(iso).getTime();
  const ageMs = Date.now() - generated;
  const minutes = Math.round(ageMs / (1000 * 60));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.round(days / 30);
  return `${months} month${months === 1 ? '' : 's'} ago`;
};

export const TasteProfileHero: React.FC<Props> = ({
  summary,
  recentLoves,
  generatedAt,
  isStale,
  apiKeyMissing,
}) => {
  const titlesById = useMemo(() => {
    const map = new Map<number, ProfileTitleReference>();
    for (const t of recentLoves) map.set(t.tmdbId, t);
    return map;
  }, [recentLoves]);

  if (apiKeyMissing && !summary) {
    return (
      <Card className="p-6 border-white/10">
        <div className="flex items-start gap-3">
          <Sparkles className="h-5 w-5 text-gray-500 mt-0.5 flex-shrink-0" />
          <div className="text-gray-400 text-sm">
            <div className="font-medium text-gray-300 mb-1">AI summary unavailable</div>
            <p>
              The personalized prose summary needs an Anthropic API key configured in admin
              settings. The structured panels below still reflect your taste from your signals.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (!summary) {
    return (
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <Sparkles className="h-5 w-5 text-plex-orange mt-0.5 flex-shrink-0" />
          <div className="text-sm text-gray-300">
            <div className="font-medium text-white mb-1">Your portrait is being painted</div>
            <p>
              We're learning your taste. Keep liking, requesting, and rating titles — the first
              summary will be generated once you've left a few more signals.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Sparkles className="h-5 w-5 text-plex-orange mt-1 flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-gray-500 uppercase text-xs tracking-wide font-semibold">
              {summary.tone}
            </div>
            <h2 className="text-2xl font-bold text-white leading-tight mt-1">
              {summary.headline}
            </h2>
          </div>
        </div>
        {generatedAt && (
          <div className="text-xs text-gray-500 text-right flex-shrink-0 pt-1">
            Updated {friendlyAge(generatedAt)}
          </div>
        )}
      </div>

      {isStale && (
        <div className="flex items-center gap-2 text-xs text-amber-400/80 bg-amber-400/10 border border-amber-400/20 rounded-md px-3 py-2">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          Refreshing your summary in the background based on recent activity…
        </div>
      )}

      <div className="space-y-4">
        {summary.paragraphs.map((p, idx) => (
          <div key={idx} className="space-y-3">
            <p className="text-gray-200 leading-relaxed">{p.text}</p>
            {p.referencedTmdbIds.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-hide">
                {p.referencedTmdbIds
                  .map(id => titlesById.get(id))
                  .filter((t): t is ProfileTitleReference => t !== undefined)
                  .map(t => (
                    <a
                      key={`${t.mediaType}-${t.tmdbId}`}
                      href={titleDetailHref(t)}
                      className="group flex-shrink-0 w-20 hover:opacity-90"
                      title={t.title}
                    >
                      <div className="aspect-[2/3] rounded overflow-hidden bg-white/5 border border-white/10 group-hover:border-plex-orange/60 transition-colors">
                        <img
                          src={getPosterUrl(t.posterPath, 1)}
                          alt={t.title}
                          onError={handlePosterError}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1 line-clamp-2 leading-tight">
                        {t.title}
                      </div>
                    </a>
                  ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="text-xs text-gray-500 pt-1 border-t border-white/5">
        Updates automatically as you watch, request, like, skip, and add to your watchlist.
      </div>
    </Card>
  );
};
