import React, { useState, useEffect } from 'react';
import { User, LocalActivity, TvGen } from '../../../shared/components/ui/icons';
import { ContentListSection } from '../../../shared/components/ui/ContentListSection';
import { Movie, TVShow, CastMember } from '../../../shared/types';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { excludeRelatedTitles, useRelatedTitles, MediaKind } from '../utils/relatedShelfDedupe';

interface ActorMoviesProps {
  actor: CastMember;
  defaultFilter?: ContentFilter;
  excludeContentId?: number;
  /** Custom title override. Defaults to "More from {actor.name}" */
  title?: string;
  /**
   * Movie details pages: hide titles Related Movies already shows for this
   * movie. Pass only while Related Movies is enabled; undefined filters nothing.
   */
  dedupeAgainstRelatedOf?: number;
}

type ContentItem = Movie | TVShow;
type ContentFilter = 'movies' | 'tv';

const isMovieItem = (item: ContentItem): item is Movie => 'title' in item && 'release_date' in item;
const isTVItem = (item: ContentItem): item is TVShow => 'name' in item && 'first_air_date' in item;
const kindOf = (item: ContentItem): MediaKind => (isMovieItem(item) ? 'movie' : 'tv');

export const ActorMovies: React.FC<ActorMoviesProps> = ({ actor, defaultFilter = 'movies', excludeContentId, title, dedupeAgainstRelatedOf }) => {
  const [allContent, setAllContent] = useState<ContentItem[]>([]);
  const [filter, setFilter] = useState<ContentFilter>(defaultFilter);
  const [hoveredButton, setHoveredButton] = useState<ContentFilter | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canHover, setCanHover] = useState<boolean>(() => {
    return typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();
  const { getActorMovies, getCachedActorMovies, getActorTVShows, getCachedActorTVShows } = useMovieCache();
  const related = useRelatedTitles(dedupeAgainstRelatedOf);

  // Only enable hover-driven UI affordances on devices that support hover.
  // Touch browsers can "stick" :hover states after taps; this prevents that for actor sections.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia('(hover: hover) and (pointer: fine)');
    const handleChange = (event: MediaQueryListEvent) => setCanHover(event.matches);

    setCanHover(mql.matches);

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }

    // Safari < 14 fallback
    mql.addListener(handleChange);
    return () => mql.removeListener(handleChange);
  }, []);

  // Everything this shelf may show: minus the current title, then minus what
  // Related Movies shows. Filtered at render time because Related may land
  // after this shelf.
  const visibleContent = React.useMemo(() => {
    const withoutCurrent = excludeContentId !== undefined
      ? allContent.filter(item => item.id !== excludeContentId)
      : allContent;
    return excludeRelatedTitles(withoutCurrent, related, kindOf);
  }, [allContent, excludeContentId, related]);

  // True when the actor has titles but Related Movies already shows all of them.
  const emptiedByRelated = React.useMemo(() => {
    if (visibleContent.length > 0 || !related || related.length === 0) return false;
    return allContent.some(item => item.id !== excludeContentId);
  }, [visibleContent, related, allContent, excludeContentId]);

  // Filter content based on selected type
  const content = React.useMemo(
    () => visibleContent.filter(filter === 'movies' ? isMovieItem : isTVItem),
    [visibleContent, filter],
  );

  useEffect(() => {
    const fetchActorContent = async () => {
      if (!actor) return;
      
      // Check cache first and load instantly if available
      const cachedMovies = getCachedActorMovies(actor.id);
      const cachedTVShows = getCachedActorTVShows(actor.id);
      
      // If both are cached, show immediately without loading state
      if (cachedMovies && cachedTVShows) {
        // Combine and sort by popularity
        const combined = [...cachedMovies, ...cachedTVShows].sort((a, b) => {
          const aPop = (a as Movie | TVShow).popularity || 0;
          const bPop = (b as Movie | TVShow).popularity || 0;
          return bPop - aPop;
        });
        setAllContent(combined);
        setLoading(false);
        return;
      }
      
      // If we have partial cache, show it immediately and fetch the rest
      if (cachedMovies || cachedTVShows) {
        const partialContent = [
          ...(cachedMovies || []),
          ...(cachedTVShows || [])
        ].sort((a, b) => {
          const aPop = (a as Movie | TVShow).popularity || 0;
          const bPop = (b as Movie | TVShow).popularity || 0;
          return bPop - aPop;
        });
        setAllContent(partialContent);
        setLoading(false); // Don't show loading skeleton when we have partial data
      } else {
        // Only set loading when we have no cached data at all
        setLoading(true);
      }
      
      setError(null);
      
      try {
        // Fetch both in parallel, using cached data if available
        const [movies, tvShows] = await Promise.all([
          cachedMovies ? Promise.resolve(cachedMovies) : getActorMovies(actor.id),
          cachedTVShows ? Promise.resolve(cachedTVShows) : getActorTVShows(actor.id)
        ]);
        
        // Combine and sort by popularity
        const combined = [...movies, ...tvShows].sort((a, b) => {
          const aPop = (a as Movie | TVShow).popularity || 0;
          const bPop = (b as Movie | TVShow).popularity || 0;
          return bPop - aPop;
        });
        
        setAllContent(combined);
      } catch (err) {
        console.error('Error fetching actor content:', err);
        setError('Failed to load actor content');
      } finally {
        setLoading(false);
      }
    };

    fetchActorContent();
  }, [actor, getActorMovies, getCachedActorMovies, getActorTVShows, getCachedActorTVShows]);

  const handleContentClick = (item: ContentItem) => {
    if ('title' in item && 'release_date' in item) {
      // It's a Movie
      navigateToMovie({ movie: item as Movie, context: 'list' });
    } else if ('name' in item && 'first_air_date' in item) {
      // It's a TVShow
      navigateToTVShow({ tvShow: item as TVShow, context: 'list' });
    }
  };

  // Don't render if no actor provided, or if the dedupe left nothing to show
  if (!actor || emptiedByRelated) {
    return null;
  }

  // Create toggle control
  const toggleControl = (
    <div className="ml-4 flex items-center gap-1 bg-plex-gray/30 rounded-lg p-0.5">
      <button
        onClick={() => setFilter('movies')}
        onMouseEnter={canHover ? () => setHoveredButton('movies') : undefined}
        onMouseLeave={canHover ? () => setHoveredButton(null) : undefined}
        className={`px-2 py-1 rounded transition-all duration-200 flex items-center gap-1.5 overflow-hidden ${
          filter === 'movies'
            ? 'bg-plex-orange text-white'
            : 'text-gray-400 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
        }`}
      >
        <LocalActivity className="h-5 w-5 flex-shrink-0" />
        <span
          className={`text-sm font-medium whitespace-nowrap transition-all duration-200 ${
            filter === 'movies' || hoveredButton === 'movies'
              ? 'max-w-[100px] opacity-100'
              : 'max-w-0 opacity-0'
          }`}
        >
          Movies
        </span>
      </button>
      <button
        onClick={() => setFilter('tv')}
        onMouseEnter={canHover ? () => setHoveredButton('tv') : undefined}
        onMouseLeave={canHover ? () => setHoveredButton(null) : undefined}
        className={`px-2 py-1 rounded transition-all duration-200 flex items-center gap-1.5 overflow-hidden ${
          filter === 'tv'
            ? 'bg-plex-orange text-white'
            : 'text-gray-400 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
        }`}
      >
        <TvGen className="h-5 w-5 flex-shrink-0" />
        <span
          className={`text-sm font-medium whitespace-nowrap transition-all duration-200 ${
            filter === 'tv' || hoveredButton === 'tv'
              ? 'max-w-[100px] opacity-100'
              : 'max-w-0 opacity-0'
          }`}
        >
          TV Shows
        </span>
      </button>
    </div>
  );

  return (
    <ContentListSection
      title={title || `More from ${actor.name}`}
      icon={User}
      content={content}
      loading={loading}
      error={error}
      navigationContext="actor"
      onContentClick={handleContentClick}
      customHeaderContent={toggleControl}
      forceHorizontalScroll={true}
      emptyStateMessage={{
        primary: filter === 'movies' 
          ? `No movies found for ${actor.name}.`
          : `No TV shows found for ${actor.name}.`,
        secondary: 'Try searching for another actor.'
      }}
    />
  );
};