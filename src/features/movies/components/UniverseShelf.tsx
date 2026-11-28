import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, Building2 } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { excludeRelatedTitles, useRelatedTitles } from '../utils/relatedShelfDedupe';

/** Response of GET /api/movies/:id/universe (see docs/API.md). */
interface UniverseShelfData {
  kind: 'universe' | 'studio';
  title: string;
  results: Movie[];
}

/**
 * Session cache, so going back to a details page doesn't refetch. `null`
 * means "this movie has no shelf".
 */
const shelfCache = new Map<number, UniverseShelfData | null>();

async function fetchUniverseShelf(movieId: number): Promise<UniverseShelfData | null> {
  if (shelfCache.has(movieId)) return shelfCache.get(movieId)!;
  try {
    const response = await fetch(`/api/movies/${movieId}/universe`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const shelf: UniverseShelfData | null =
      data?.shelf && Array.isArray(data.shelf.results) && data.shelf.results.length > 0 ? data.shelf : null;
    shelfCache.set(movieId, shelf);
    return shelf;
  } catch (error) {
    // An optional shelf: on failure show nothing, and let a later visit retry.
    console.error('Failed to fetch universe shelf:', error);
    return null;
  }
}

interface UniverseShelfProps {
  movieId: number;
  /** Wrapper classes; each details layout sets its own width and padding. */
  className?: string;
  /**
   * Hide films Related Movies already shows for this movie. Pass only while
   * Related Movies is enabled; undefined filters nothing.
   */
  dedupeAgainstRelatedOf?: number;
}

/**
 * The movie's shared-universe shelf ("Marvel Cinematic Universe") or studio
 * shelf ("More from Pixar"). Renders nothing until it knows there is one, and
 * nothing at all for most movies, so the page never shows a skeleton that then
 * disappears.
 */
export const UniverseShelf: React.FC<UniverseShelfProps> = ({ movieId, className, dedupeAgainstRelatedOf }) => {
  const [shelf, setShelf] = useState<UniverseShelfData | null>(() => shelfCache.get(movieId) ?? null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const { navigateToMovie } = useDetailsNavigation();
  const related = useRelatedTitles(dedupeAgainstRelatedOf);

  useEffect(() => {
    let cancelled = false;
    setShelf(shelfCache.get(movieId) ?? null);
    fetchUniverseShelf(movieId).then(result => {
      if (!cancelled) setShelf(result);
    });
    return () => { cancelled = true; };
  }, [movieId]);

  const handleMovieClick = useCallback((movie: Movie) => {
    navigateToMovie({ movie, context: 'list' });
  }, [navigateToMovie]);

  const handlePlayClick = useCallback((movie: Movie) => {
    if (movie.plexRatingKey) setPlayerMovie(movie);
  }, []);

  // Filter at render time: Related may land after the shelf.
  const movies = useMemo(
    () => (shelf ? excludeRelatedTitles(shelf.results, related, () => 'movie') : []),
    [shelf, related],
  );

  if (!shelf || movies.length === 0) return null;

  return (
    <div className={className}>
      <MovieListSection
        title={shelf.title}
        icon={shelf.kind === 'universe' ? Sparkles : Building2}
        movies={movies}
        loading={false}
        error={null}
        navigationContext="related"
        onMovieClick={handleMovieClick}
        showPlayButton={true}
        onPlayClick={handlePlayClick}
      />

      {playerMovie && playerMovie.plexRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={true}
          onClose={() => setPlayerMovie(null)}
          ratingKey={playerMovie.plexRatingKey}
          title={playerMovie.title}
          year={playerMovie.release_date ? new Date(playerMovie.release_date).getFullYear() : undefined}
        />,
        document.body
      )}
    </div>
  );
};

UniverseShelf.displayName = 'UniverseShelf';
