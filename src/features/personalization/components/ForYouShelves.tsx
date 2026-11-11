import React, { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { TVShowListSection } from '../../../shared/components/ui/TVShowListSection';
import { Sparkles } from '../../../shared/components/ui/icons';
import type { Movie, TVShow } from '../../../shared/types';
import { useForYouShelves } from '../hooks/useForYouShelves';
import { toTitleCase } from '../../../shared/utils/titleCase';
import { ForYouShelfDrawer } from './ForYouShelfDrawer';

interface ForYouShelvesProps {
  limit?: number;
}

export const ForYouShelves: React.FC<ForYouShelvesProps> = ({ limit = 10 }) => {
  const { data, loading, error, refresh } = useForYouShelves(limit);
  const [openShelfId, setOpenShelfId] = useState<string | null>(null);

  const shelves = useMemo(() => {
    if (!data) return [];
    return data.sections.map((section) => ({
      ...section,
      title: toTitleCase(section.title),
    }));
  }, [data]);

  const handleRefresh = useCallback(() => {
    void refresh({ force: true });
  }, [refresh]);

  // The drawer currently only renders movies via MovieListCard; TV shelves
  // are inline-only until a TV-capable drawer lands.
  const openShelf = useMemo(
    () => shelves.find((s) => s.id === openShelfId && s.mediaType === 'movie') ?? null,
    [shelves, openShelfId],
  );
  const isRefreshing = loading && data !== null;

  // While loading the very first time, render a single skeleton shelf so the
  // page doesn't jump when data arrives.
  if (loading && !data) {
    return (
      <MovieListSection
        sectionId="for-you"
        title="For You"
        icon={Sparkles}
        movies={[]}
        loading={true}
        error={null}
        navigationContext="for-you"
        emptyStateMessage={{
          primary: 'Personalizing your recommendations…',
          secondary: 'This only takes a moment.',
        }}
      />
    );
  }

  // Hide the block entirely on error — no banner, no empty shelf. Upstream
  // discovery sections still render.
  if (error || !data) return null;

  const showSurveyPrompt = data.promptSurvey;

  // No shelves AND no survey prompt → nothing meaningful to show.
  if (shelves.length === 0 && !showSurveyPrompt) return null;

  return (
    <>
      {showSurveyPrompt && (
        <div className="w-full pr-4 sm:pr-6 lg:pr-8">
          <div className="rounded-xl border border-plex-orange/40 bg-plex-orange/10 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-plex-orange flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-white text-sm font-semibold">
                  Tell us what you love
                </p>
                <p className="text-gray-300 text-xs mt-0.5">
                  Like a few movies to unlock personalized recommendations.
                </p>
              </div>
            </div>
            <Link
              to="/personalization"
              className="inline-flex items-center px-3 py-1.5 rounded-md bg-plex-orange text-black text-sm font-medium hover:bg-plex-orange/90 transition-colors"
            >
              Get started
            </Link>
          </div>
        </div>
      )}

      {!showSurveyPrompt && shelves.length > 0 && (
        <div className="w-full pr-4 sm:pr-6 lg:pr-8">
          <Link
            to="/personalization/profile"
            className="group flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-2.5 hover:border-plex-orange/40 hover:bg-plex-orange/5 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Sparkles className="h-4 w-4 text-plex-orange flex-shrink-0" />
              <p className="text-gray-300 text-sm line-clamp-2 sm:line-clamp-none sm:truncate">
                {data.tasteDriver ?? 'See what we know about your taste'}
              </p>
            </div>
            <span className="text-plex-orange text-sm font-medium group-hover:translate-x-0.5 transition-transform flex-shrink-0">
              View profile →
            </span>
          </Link>
        </div>
      )}

      {shelves.map((shelf) =>
        <React.Fragment key={shelf.id}>
          {shelf.mediaType === 'tv' ? (
              <TVShowListSection
                sectionId={shelf.id}
                title={shelf.title}
                subtitle={shelf.reason}
                icon={Sparkles}
                tvShows={shelf.items as TVShow[]}
                loading={false}
                error={null}
                navigationContext="for-you"
                onRefresh={handleRefresh}
                isRefreshing={isRefreshing}
                emptyStateMessage={{
                  primary: 'Nothing to show here yet.',
                  secondary: 'Rate a few more titles to refine this shelf.',
                }}
              />
            ) : (
              <MovieListSection
                sectionId={shelf.id}
                title={shelf.title}
                subtitle={shelf.reason}
                icon={Sparkles}
                movies={shelf.items as Movie[]}
                loading={false}
                error={null}
                navigationContext="for-you"
                onTitleClick={() => setOpenShelfId(shelf.id)}
                onRefresh={handleRefresh}
                isRefreshing={isRefreshing}
                emptyStateMessage={{
                  primary: 'Nothing to show here yet.',
                  secondary: 'Rate a few more titles to refine this shelf.',
                }}
              />
            )}
        </React.Fragment>
      )}

      <ForYouShelfDrawer
        isOpen={openShelf !== null}
        onClose={() => setOpenShelfId(null)}
        title={openShelf?.title ?? ''}
        movies={(openShelf?.items as Movie[] | undefined) ?? []}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />
    </>
  );
};
