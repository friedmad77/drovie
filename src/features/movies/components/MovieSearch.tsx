import React from 'react';
import { MovieSearchContainer } from '../../../features/search/components/MovieSearchContainer';
import type { SearchResultsData } from '../../../features/search/components/SearchResultsRenderer';
import type { ExposedSearchState } from '../../../features/search/components/MovieSearchContainer';

interface MovieSearchProps {
  onSearchStateChange?: (hasResults: boolean) => void;
  renderSearchOnly?: boolean;
  renderResultsOnly?: boolean;
  onSearchResults?: (results: SearchResultsData) => void;
  onClearSearchRef?: React.MutableRefObject<() => void>;
  onControlsVisibilityChange?: (visible: boolean) => void;
  onSearchStateExpose?: (state: ExposedSearchState | null) => void;
}

// New refactored MovieSearch component that uses the container
export const MovieSearch: React.FC<MovieSearchProps> = (props) => {
  return <MovieSearchContainer {...props} />;
};