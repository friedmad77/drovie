/**
 * Results section that replaces the Home/Discover shelves on desktop while a
 * search is active. Wiring for the field itself lives in usePageSearch.
 */
import React, { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Search } from '../../../shared/components/ui/icons';
import type { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { UnifiedSearchResults } from './UnifiedSearchResults';
import type { UnifiedSearch } from './useUnifiedSearch';

export const PageSearchResults: React.FC<{ search: UnifiedSearch }> = ({ search }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { navigateToPerson } = useDetailsNavigation();
  const { sectionRef } = useSectionDetection('search-results');

  const from = location.pathname + location.search;
  const openMovie = useCallback((movie: Movie) => {
    navigate(`/movie/${movie.id}`, { state: { movie, context: 'search', from } });
  }, [navigate, from]);
  const openShow = useCallback((tvShow: TVShow) => {
    navigate(`/tv/${tvShow.id}`, { state: { tvShow, context: 'search', from } });
  }, [navigate, from]);
  const openPerson = useCallback((person: PersonSearchResult) => {
    navigateToPerson({ person, context: 'search' });
  }, [navigateToPerson]);

  const count = search.phase.kind === 'results' ? search.filteredItems.length : null;

  return (
    <div ref={sectionRef} className="space-y-4">
      <div className="flex items-center space-x-3 py-4">
        <div className="flex items-center space-x-2">
          <Search className="h-6 w-6 text-plex-orange" />
          <h3 className="text-2xl font-bold text-white">Search Results</h3>
          {count !== null && (
            <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
              {count.toLocaleString()}{search.canLoadMore ? '+' : ''} results
            </span>
          )}
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent" />
      </div>
      <UnifiedSearchResults
        search={search}
        layout="grid"
        onSelectMovie={openMovie}
        onSelectShow={openShow}
        onSelectPerson={openPerson}
      />
    </div>
  );
};

PageSearchResults.displayName = 'PageSearchResults';
