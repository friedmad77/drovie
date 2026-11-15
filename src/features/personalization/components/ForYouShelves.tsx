import React, { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { TVShowListSection } from '../../../shared/components/ui/TVShowListSection';
import { Sparkles } from '../../../shared/components/ui/icons';
import type { Movie, TVShow } from '../../../shared/types';
import type { PersonalizedSection } from '../types';
import { useForYouShelves } from '../hooks/useForYouShelves';
import { toTitleCase } from '../../../shared/utils/titleCase';
import { ForYouShelfDrawer } from './ForYouShelfDrawer';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { StickyHeader } from '../../../shared/components/ui/StickyHeader';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useOptionalStickyHeaderContext } from '../../../shared/contexts/StickyHeaderContext';

const SHELF_EMPTY_STATE = {
  primary: 'Nothing to show here yet.',
  secondary: 'Rate a few more titles to refine this shelf.',
};

/** What the Plex player needs; same shape for movies and shows. */
interface PlayTarget {
  ratingKey: string;
  title: string;
  year?: number;
}

const yearOf = (date?: string) => (date ? new Date(date).getFullYear() : undefined);

interface ForYouShelfProps {
  shelf: PersonalizedSection;
  onOpenShelf: (id: string) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onPlay: (target: PlayTarget) => void;
}

/**
 * One For You shelf. The shelves are dynamic, so unlike the page's fixed
 * sections each one registers itself for sticky-header detection and renders
 * its own (fixed-position) sticky header.
 */
const ForYouShelf: React.FC<ForYouShelfProps> = ({ shelf, onOpenShelf, onRefresh, isRefreshing, onPlay }) => {
  const stickyId = `for-you:${shelf.id}`;
  const { sectionRef } = useSectionDetection(stickyId);
  const activeSection = useOptionalStickyHeaderContext()?.activeSection ?? null;
  const isTV = shelf.mediaType === 'tv';
  // The drawer only renders movies, so only movie shelves open it.
  const openShelf = isTV ? undefined : () => onOpenShelf(shelf.id);

  return (
    <>
      <StickyHeader
        icon={Sparkles}
        title={shelf.title}
        isSticky={activeSection === stickyId}
        shouldShow={activeSection === stickyId}
        headerRef={{ current: null }}
        onClick={openShelf}
        onRefresh={onRefresh}
        isRefreshing={isRefreshing}
        sectionId={shelf.id}
      />
      {isTV ? (
        <TVShowListSection
          sectionRef={sectionRef}
          sectionId={shelf.id}
          title={shelf.title}
          subtitle={shelf.reason}
          icon={Sparkles}
          tvShows={shelf.items as TVShow[]}
          loading={false}
          error={null}
          navigationContext="for-you"
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          emptyStateMessage={SHELF_EMPTY_STATE}
          showPlayButton
          onPlayClick={(show: TVShow) => {
            if (show.plexRatingKey) onPlay({ ratingKey: show.plexRatingKey, title: show.name, year: yearOf(show.first_air_date) });
          }}
        />
      ) : (
        <MovieListSection
          sectionRef={sectionRef}
          sectionId={shelf.id}
          title={shelf.title}
          subtitle={shelf.reason}
          icon={Sparkles}
          movies={shelf.items as Movie[]}
          loading={false}
          error={null}
          navigationContext="for-you"
          onTitleClick={openShelf}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          emptyStateMessage={SHELF_EMPTY_STATE}
          showPlayButton
          onPlayClick={(movie: Movie) => {
            if (movie.plexRatingKey) onPlay({ ratingKey: movie.plexRatingKey, title: movie.title, year: yearOf(movie.release_date) });
          }}
        />
      )}
    </>
  );
};

ForYouShelf.displayName = 'ForYouShelf';

interface ForYouShelvesProps {
  limit?: number;
}

export const ForYouShelves: React.FC<ForYouShelvesProps> = ({ limit = 10 }) => {
  const { data, loading, error, refresh } = useForYouShelves(limit);
  const [openShelfId, setOpenShelfId] = useState<string | null>(null);
  const [playing, setPlaying] = useState<PlayTarget | null>(null);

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

      {shelves.map((shelf) => (
        <ForYouShelf
          key={shelf.id}
          shelf={shelf}
          onOpenShelf={setOpenShelfId}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
          onPlay={setPlaying}
        />
      ))}

      <ForYouShelfDrawer
        isOpen={openShelf !== null}
        onClose={() => setOpenShelfId(null)}
        title={openShelf?.title ?? ''}
        movies={(openShelf?.items as Movie[] | undefined) ?? []}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

      {playing && createPortal(
        <PlexPlayerModal
          isOpen={true}
          onClose={() => setPlaying(null)}
          ratingKey={playing.ratingKey}
          title={playing.title}
          year={playing.year}
        />,
        document.body,
      )}
    </>
  );
};
