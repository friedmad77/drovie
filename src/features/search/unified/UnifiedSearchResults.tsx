/**
 * Results surface for the unified search, laid out like the iOS Search tab:
 * a People row on top, an All / Movies / TV Shows pill, then one mixed stream
 * of movies and shows in relevance order, paged by an infinite-scroll
 * sentinel.
 *
 * `layout="list"` is the phone-width search sheet and mirrors iOS row for
 * row (small poster, title, "Movie · Genre · Year", availability chip).
 * `layout="grid"` is the desktop pages, where the stream uses the app's
 * regular poster cards so request state, play buttons and menus behave the
 * same as everywhere else.
 */
import React, { useEffect, useRef } from 'react';
import type { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { Search, History, ChevronRight, X, AlertCircle, User, Loader2, Building2 } from '../../../shared/components/ui/icons';
import { GENRE_MAP } from '../../../constants/movieSearchConstants';
import { itemTitle, itemYear } from './mapping';
import { MEDIA_FILTER_LABELS, type MediaFilter, type SearchItem } from './types';
import type { UnifiedSearch } from './useUnifiedSearch';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';

export interface UnifiedSearchResultsProps {
  search: UnifiedSearch;
  layout: 'list' | 'grid';
  onSelectMovie: (movie: Movie) => void;
  onSelectShow: (show: TVShow) => void;
  onSelectPerson: (person: PersonSearchResult) => void;
  onPlayShow?: (show: TVShow) => void;
  /** Horizontal padding class applied to rows/headers (the list bleeds edge to edge). */
  gutterClass?: string;
}

// TMDB TV genre ids that don't exist on the movie side.
const TV_GENRES: Record<number, string> = {
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

const genreNames = (ids: number[] | undefined, limit: number) =>
  (ids ?? []).map((id) => GENRE_MAP[id] ?? TV_GENRES[id]).filter(Boolean).slice(0, limit);

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

const MediaFilterPills: React.FC<{ value: MediaFilter; onChange: (f: MediaFilter) => void; className?: string }> = ({ value, onChange, className = '' }) => (
  <div role="radiogroup" aria-label="Filter results" className={`flex items-center gap-2 ${className}`}>
    {(Object.keys(MEDIA_FILTER_LABELS) as MediaFilter[]).map((option) => {
      const selected = option === value;
      return (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={selected}
          onClick={() => onChange(option)}
          className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors duration-200 ${
            selected ? 'bg-white text-black' : 'bg-white/10 text-gray-300 hover:bg-white/20 hover:text-white'
          }`}
        >
          {MEDIA_FILTER_LABELS[option]}
        </button>
      );
    })}
  </div>
);

const PersonTile: React.FC<{ person: PersonSearchResult; onClick: () => void; width: string }> = ({ person, onClick, width }) => (
  <button type="button" onClick={onClick} className={`group flex-shrink-0 ${width} text-left`} title={person.name}>
    <div className="aspect-[2/3] w-full overflow-hidden rounded-[45%/30%] border border-white/10 bg-plex-gray group-hover:border-plex-orange transition-colors">
      {person.profile_path ? (
        <img src={person.profile_path} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <User className="h-8 w-8 text-gray-500" />
        </div>
      )}
    </div>
    <p className="mt-1.5 text-center text-xs font-medium text-white line-clamp-2">{person.name}</p>
    {person.known_for_department && (
      <p className="text-center text-[11px] text-gray-500 truncate">{person.known_for_department}</p>
    )}
  </button>
);

const PeopleRow: React.FC<{ people: PersonSearchResult[]; onSelect: (p: PersonSearchResult) => void; gutterClass: string; layout: 'list' | 'grid' }> = ({ people, onSelect, gutterClass, layout }) => (
  <section aria-label="People">
    <h3 className={`text-base font-semibold text-white mb-2.5 ${gutterClass}`}>People</h3>
    <div className={`flex items-start gap-3 overflow-x-auto pb-1 scrollbar-hide ${gutterClass}`}>
      {people.map((person) => (
        <PersonTile key={person.id} person={person} onClick={() => onSelect(person)} width={layout === 'list' ? 'w-[88px]' : 'w-[120px]'} />
      ))}
    </div>
  </section>
);

type ChipStyle = { label: string; className: string } | null;

function useAvailabilityChip(item: SearchItem): ChipStyle {
  const { getMovieRequestStatus, getMovieReadySources } = useRequests();
  const onPlex = item.kind === 'movie' ? item.movie.isAvailableOnPlex : item.show.isAvailableOnPlex;
  if (onPlex) return { label: 'On Plex', className: 'bg-green-700 text-white' };
  if (item.kind !== 'movie') return null;
  // Same words as the iOS search chip (PLX-356).
  if (getMovieReadySources(item.movie.id)) return { label: 'Ready to download', className: 'bg-green-600 text-white' };
  switch (getMovieRequestStatus(item.movie.id)) {
    case 'pending': return { label: REQUEST_STATUS_LABELS.pending, className: 'bg-gray-300 text-black' };
    case 'wanted': return { label: REQUEST_STATUS_LABELS.wanted, className: 'bg-yellow-400 text-black' };
    case 'acquiring': return { label: REQUEST_STATUS_LABELS.acquiring, className: 'bg-sky-400 text-black' };
    case 'available':
    case 'downloaded': return { label: REQUEST_STATUS_LABELS.downloaded, className: 'bg-sky-400 text-black' };
    default: return null;
  }
}

const SearchResultRow: React.FC<{ item: SearchItem; onClick: () => void; gutterClass: string }> = ({ item, onClick, gutterClass }) => {
  const chip = useAvailabilityChip(item);
  const poster = item.kind === 'movie' ? item.movie.poster_path : item.show.poster_path;
  const genres = item.kind === 'movie' ? item.movie.genre_ids : item.show.genre_ids;
  const year = itemYear(item);
  const subtitle = [item.kind === 'movie' ? 'Movie' : 'TV Show', ...genreNames(genres, 2), ...(year ? [String(year)] : [])].join(' · ');
  const title = itemTitle(item);

  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 text-left hover:bg-white/5 active:bg-white/10 transition-colors ${gutterClass}`}>
      <div className="my-2 h-[78px] w-[52px] flex-shrink-0 overflow-hidden rounded-md border border-white/10 bg-plex-gray">
        {poster && poster !== 'undefined' ? (
          <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : null}
      </div>
      {/* Divider starts at the text column, as in the iOS list. */}
      <div className="flex min-w-0 flex-1 items-center gap-2 self-stretch border-b border-white/[0.08]">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-white line-clamp-2">{title}</p>
          <div className="mt-1 flex items-center gap-2 min-w-0">
            <span className="truncate text-xs text-white/60">{subtitle}</span>
            {chip && (
              <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.className}`}>{chip.label}</span>
            )}
          </div>
        </div>
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-white/30" />
      </div>
    </button>
  );
};

const EmptyState: React.FC<{ icon: React.ComponentType<{ className?: string }>; title: string; message: string; onRetry?: () => void }> = ({ icon: Icon, title, message, onRetry }) => (
  <div className="flex flex-col items-center justify-center text-center py-16 px-6">
    <Icon className="h-12 w-12 text-gray-500 mb-3" />
    <p className="text-lg font-semibold text-white">{title}</p>
    <p className="mt-1 text-sm text-gray-400 max-w-xs">{message}</p>
    {onRetry && (
      <button type="button" onClick={onRetry} className="mt-4 rounded-full bg-plex-orange px-5 py-2 text-sm font-semibold text-black hover:bg-plex-orange-light">
        Try again
      </button>
    )}
  </div>
);

/** Fires `onVisible` whenever the sentinel scrolls into view. */
const LoadMoreSentinel: React.FC<{ onVisible: () => void }> = ({ onVisible }) => {
  const ref = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onVisible);
  callbackRef.current = onVisible;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) callbackRef.current();
    }, { rootMargin: '400px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="h-px" aria-hidden />;
};

// ---------------------------------------------------------------------------
// Skeletons
// ---------------------------------------------------------------------------

const Shimmer: React.FC<{ className: string; style?: React.CSSProperties }> = ({ className, style }) => (
  <div className={`animate-pulse bg-white/[0.08] ${className}`} style={style} />
);

const LoadingState: React.FC<{ layout: 'list' | 'grid'; gutterClass: string }> = ({ layout, gutterClass }) => (
  <div className="space-y-5" aria-busy="true" aria-label="Searching">
    <div className={gutterClass}>
      <Shimmer className="h-[18px] w-[70px] rounded mb-2.5" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: layout === 'list' ? 4 : 8 }).map((_, i) => (
          <Shimmer key={i} className={`${layout === 'list' ? 'w-[88px]' : 'w-[120px]'} aspect-[2/3] flex-shrink-0 rounded-[45%/30%]`} />
        ))}
      </div>
    </div>
    <div className={`flex gap-2 ${gutterClass}`}>
      {[44, 72, 84].map((w) => <Shimmer key={w} className="h-8 rounded-full" style={{ width: w }} />)}
    </div>
    {layout === 'list' ? (
      <div>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className={`flex items-center gap-3 py-2 ${gutterClass}`}>
            <Shimmer className="h-[78px] w-[52px] rounded-md flex-shrink-0" />
            <div className="flex-1 space-y-2">
              <Shimmer className="h-3.5 w-full max-w-[180px] rounded" />
              <Shimmer className="h-3 w-full max-w-[120px] rounded" />
            </div>
          </div>
        ))}
      </div>
    ) : (
      <div className="responsive-media-grid-compact">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i}>
            <Shimmer className="aspect-[2/3] rounded-lg mb-3" />
            <Shimmer className="h-4 w-3/4 rounded mb-2" />
            <Shimmer className="h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
    )}
  </div>
);

// ---------------------------------------------------------------------------

export const UnifiedSearchResults: React.FC<UnifiedSearchResultsProps> = ({
  search,
  layout,
  onSelectMovie,
  onSelectShow,
  onSelectPerson,
  onPlayShow,
  gutterClass = '',
}) => {
  const { phase } = search;

  const select = (item: SearchItem) => {
    search.commit();
    if (item.kind === 'movie') onSelectMovie(item.movie);
    else onSelectShow(item.show);
  };
  const selectPerson = (person: PersonSearchResult) => {
    search.commit();
    onSelectPerson(person);
  };

  const studioBanner = search.studio && (
    <div className={gutterClass}>
      <div className="inline-flex items-center gap-2 rounded-full bg-white/10 pl-3 pr-1 py-1 text-sm text-white">
        <Building2 className="h-4 w-4 text-gray-300" />
        <span>Movies from <span className="font-semibold">{search.studio.name}</span></span>
        <button type="button" onClick={search.clear} aria-label="Clear studio" className="rounded-full p-1 text-gray-300 hover:bg-white/10 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  if (phase.kind === 'idle') {
    // The desktop pages show their own content when idle (recents live in
    // the field's dropdown there); the search sheet mirrors iOS.
    if (layout === 'grid') return null;
    if (search.recents.length === 0) {
      return <EmptyState icon={Search} title="Find something to watch" message="Search across TMDB and your Plex library." />;
    }
    return (
      <section aria-label="Recent searches">
        <div className={`flex items-center justify-between mb-1 ${gutterClass}`}>
          <h3 className="text-xs font-medium uppercase tracking-wider text-gray-400">Recent searches</h3>
          <button type="button" onClick={search.clearRecents} className="text-xs text-plex-orange hover:text-plex-orange-light">Clear</button>
        </div>
        <div className={gutterClass}>
          <ul className="rounded-xl bg-white/[0.04] overflow-hidden">
            {search.recents.map((entry) => (
              <li key={entry} className="flex items-center border-b border-white/[0.06] last:border-b-0">
                <button type="button" onClick={() => search.runRecent(entry)} className="flex flex-1 min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-white/5">
                  <History className="h-4 w-4 flex-shrink-0 text-white/50" />
                  <span className="truncate text-white">{entry}</span>
                </button>
                <button type="button" onClick={() => search.removeRecent(entry)} aria-label={`Remove ${entry}`} className="p-3 text-white/30 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  if (phase.kind === 'loading') {
    return (
      <div className="space-y-4">
        {studioBanner}
        <LoadingState layout={layout} gutterClass={gutterClass} />
      </div>
    );
  }

  if (phase.kind === 'empty') {
    return (
      <div className="space-y-4">
        {studioBanner}
        <EmptyState icon={Search} title="No results" message={search.studio ? 'No movies found for this studio.' : 'Try a different title or actor name.'} />
      </div>
    );
  }

  if (phase.kind === 'error') {
    return <EmptyState icon={AlertCircle} title="Search failed" message={phase.message} onRetry={search.retry} />;
  }

  const items = search.filteredItems;

  return (
    <div className="space-y-5 pb-3">
      {studioBanner}
      {search.people.length > 0 && (
        <PeopleRow people={search.people} onSelect={selectPerson} gutterClass={gutterClass} layout={layout} />
      )}
      {!search.studio && (
        <MediaFilterPills value={search.mediaFilter} onChange={search.setMediaFilter} className={gutterClass} />
      )}

      {items.length === 0 ? (
        <p className={`pt-2 text-sm text-white/60 ${gutterClass}`}>
          No {MEDIA_FILTER_LABELS[search.mediaFilter].toLowerCase()} match this search.
        </p>
      ) : layout === 'list' ? (
        <div>
          {items.map((item) => (
            <SearchResultRow key={item.key} item={item} onClick={() => select(item)} gutterClass={gutterClass} />
          ))}
        </div>
      ) : (
        <div className="responsive-media-grid-compact">
          {items.map((item) =>
            item.kind === 'movie' ? (
              <MovieCard key={item.key} movie={item.movie} onClick={() => select(item)} hideRequestButton />
            ) : (
              <TVShowCard
                key={item.key}
                tvShow={item.show}
                onClick={() => select(item)}
                showPlayButton={Boolean(onPlayShow)}
                onPlayClick={onPlayShow}
              />
            )
          )}
        </div>
      )}

      {search.canLoadMore && items.length > 0 && <LoadMoreSentinel onVisible={search.loadMore} />}
      {search.loadingMore && (
        <div className="flex items-center justify-center py-4 text-gray-400">
          <Loader2 className="h-5 w-5 animate-spin text-plex-orange" />
        </div>
      )}
    </div>
  );
};

UnifiedSearchResults.displayName = 'UnifiedSearchResults';
