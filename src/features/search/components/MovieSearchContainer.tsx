import React, { useState, useEffect, useCallback, useRef, useLayoutEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ArrowUp, ArrowDown, ChevronDown, X, TrendingUp, Type, Calendar, Star } from '../../../shared/components/ui/icons';
import { Input } from '../../../shared/components/ui/Input';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useSearch } from '../../../shared/contexts/SearchContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { useMovieSearch } from '../../../features/movies/hooks/useMovieSearch';
import { useSearchFilters } from '../hooks/useSearchFilters';
import { useSearchPagination } from '../hooks/useSearchPagination';
import { useGridCalculation } from '../../../shared/hooks/useViewportSize';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { SearchTypeSelector } from './SearchTypeSelector';
import { SearchFilters } from './SearchFilters';
import { SearchResults } from './SearchResults';
import { SearchPagination } from './SearchPagination';
import type { SearchResultsData } from './SearchResultsRenderer';

export interface ExposedSearchState {
  query: string;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  activeFilterCount: number;
  isTVShowsEnabled: boolean;
  onQueryChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearSearch: () => void;
  onSearchFieldChange: (field: 'movie' | 'person' | 'company' | 'tv') => void;
  onSortByChange: (sortBy: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes') => void;
  onSortOrderToggle: () => void;
  onToggleFilters: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

interface MovieSearchContainerProps {
  onSearchStateChange?: (hasResults: boolean) => void;
  renderSearchOnly?: boolean;
  renderResultsOnly?: boolean;
  hideFilters?: boolean;
  onSearchResults?: (results: SearchResultsData) => void;
  onClearSearchRef?: React.MutableRefObject<() => void>;
  onFocusSearchRef?: React.MutableRefObject<() => void>;
  onControlsVisibilityChange?: (visible: boolean) => void;
  onSearchStateExpose?: (state: ExposedSearchState | null) => void;
}

// Helper function to get search type from sessionStorage
const getStoredSearchType = (): 'movie' | 'person' | 'company' | 'tv' => {
  try {
    const stored = sessionStorage.getItem('movie-search-type');
    if (stored && ['movie', 'person', 'company', 'tv'].includes(stored)) {
      return stored as 'movie' | 'person' | 'company' | 'tv';
    }
  } catch (error) {
    console.error('Failed to parse stored search type:', error);
  }
  return 'movie';
};

// Helper function to save search type to sessionStorage
const saveSearchType = (searchType: 'movie' | 'person' | 'company' | 'tv') => {
  try {
    sessionStorage.setItem('movie-search-type', searchType);
  } catch (error) {
    console.error('Failed to save search type:', error);
  }
};

// Helper function to get stored search state
const getStoredSearchState = () => {
  try {
    const stored = sessionStorage.getItem('movie-search-state');
    if (stored) {
      const parsed = JSON.parse(stored);
      return {
        movies: parsed.movies || [],
        allMovies: parsed.allMovies || [],
        tvShows: parsed.tvShows || [],
        allTVShows: parsed.allTVShows || [],
        people: parsed.people || [],
        hasSearched: parsed.hasSearched || false,
        currentPage: parsed.currentPage || 1,
        totalResults: parsed.totalResults || 0,
        hasMore: parsed.hasMore || false,
        query: parsed.query || '',
        searchField: parsed.searchField || getStoredSearchType(),
        sortBy: parsed.sortBy || 'popularity',
        sortOrder: parsed.sortOrder || 'desc',
        selectedGenres: parsed.selectedGenres || [],
        selectedJob: parsed.selectedJob || '',
        yearRange: parsed.yearRange || [1900, new Date().getFullYear()],
        ratingRange: parsed.ratingRange || [0, 10],
        rtScoreRange: parsed.rtScoreRange || [0, 100],
        showAdvancedFilters: parsed.showAdvancedFilters || false,
      };
    }
  } catch (error) {
    console.error('Failed to parse stored search state:', error);
  }
  return {};
};

// Helper function to save search state
const saveSearchState = (state: object) => {
  try {
    sessionStorage.setItem('movie-search-state', JSON.stringify(state));
  } catch (error) {
    console.error('Failed to save search state:', error);
  }
};

export const MovieSearchContainer: React.FC<MovieSearchContainerProps> = ({
  onSearchStateChange,
  renderSearchOnly,
  renderResultsOnly,
  hideFilters,
  onSearchResults,
  onClearSearchRef,
  onFocusSearchRef,
  onControlsVisibilityChange,
  onSearchStateExpose
}) => {
  
  const navigate = useNavigate();
  const { addRequestWithAvailability, deleteRequest, requests } = useRequests();
  const { isTVShowsEnabled } = useSearch();
  const { navigateToPerson } = useDetailsNavigation();
  
  // Get stored state
  const storedState = getStoredSearchState();
  
  // Basic state
  const [query, setQuery] = useState(storedState?.query || '');
  const [searchField, setSearchField] = useState<'movie' | 'person' | 'company' | 'tv'>(storedState?.searchField || getStoredSearchType());
  const [jobMovieCounts, setJobMovieCounts] = useState<{ [key: string]: number }>({});
  const [jobMovieSets, setJobMovieSets] = useState<{ [key: string]: Set<number> }>({});
  
  // UI state
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [showSearchTypeDropdown, setShowSearchTypeDropdown] = useState(false);
  const [jobDropdownOpen, setJobDropdownOpen] = useState(false);
  
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();
  
  // Refs
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastSearchParamsRef = useRef<string>('');
  const isInitialLoadRef = useRef<boolean>(true);
  const searchFunctionsRef = useRef<{
    progressiveSearch: (targetCount: number, forceReset?: boolean) => Promise<void>;
    clearSearch: () => void;
  }>({ progressiveSearch: async () => {}, clearSearch: () => {} });
  
  // Initialize custom hooks
  const filters = useSearchFilters({
    searchField,
    query,
    jobMovieSets,
    initialState: storedState
  });
  
  const search = useMovieSearch({
    query,
    searchField,
    selectedGenres: filters.selectedGenres,
    yearRange: filters.yearRange,
    sortBy: filters.sortBy,
    sortOrder: filters.sortOrder,
    selectedJob: filters.selectedJob,
    shouldUseDiscovery: filters.shouldUseDiscovery,
    buildDiscoveryParams: filters.buildDiscoveryParams,
    applyClientSideFilters: filters.applyClientSideFilters,
    applyTVShowFilters: filters.applyTVShowFilters,
    jobMovieSets,
    isTVShowsEnabled,
    initialState: storedState,
    onJobDataUpdate: (counts: { [key: string]: number }, sets: { [key: string]: Set<number> }) => {
      setJobMovieCounts(counts);
      setJobMovieSets(sets);
    }
  });
  
  // Update search functions ref
  useEffect(() => {
    searchFunctionsRef.current = {
      progressiveSearch: search.progressiveSearch,
      clearSearch: search.clearSearch
    };
  });
  
  // Calculate viewport grid for progressive loading
  const gridCalc = useGridCalculation();
  
  const pagination = useSearchPagination({
    hasMore: search.hasMore,
    loadingMore: search.loadingMore,
    loading: search.loading,
    hasSearched: search.hasSearched,
    currentPage: search.currentPage,
    searchMovies: search.searchMovies,
    searchField,
    tvShowsLength: search.tvShows.length,
    moviesLength: search.movies.length,
    peopleLength: search.people.length,
    totalResults: search.totalResults
  });

  // Search query change handler
  const handleQueryChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newQuery = e.target.value;
    setQuery(newQuery);
  }, []);

  // Clear search function
  const handleClearSearch = useCallback(() => {
    setQuery('');
    setJobMovieCounts({});
    setJobMovieSets({});
    search.clearSearch();
    filters.clearAllFilters();
  }, [search, filters]);

  // Movie card click handler
  const handleCardClick = useCallback((movie: Movie) => {
    console.log('🎬 Navigating to movie:', movie.id, movie.title);
    const currentPath = location.pathname + location.search;
    navigate(`/movie/${movie.id}`, {
      state: {
        movie,
        context: 'search',
        from: currentPath
      }
    });
  }, [navigate, location]);

  // TV show click handler
  const handleTVShowClick = useCallback((tvShow: TVShow) => {
    console.log('📺 Navigating to TV show:', tvShow.id, tvShow.name);
    const currentPath = location.pathname + location.search;
    navigate(`/tv/${tvShow.id}`, {
      state: {
        tvShow,
        context: 'search',
        from: currentPath
      }
    });
  }, [navigate, location]);

  // Person click handler - uses viewport-aware navigation (page on desktop, drawer on mobile)
  const handlePersonClick = useCallback((person: PersonSearchResult) => {
    console.log('👤 Navigating to person:', person.id, person.name);
    navigateToPerson({
      person,
      context: 'search',
    });
  }, [navigateToPerson]);

  // Movie request handler
  const handleRequestMovie = useCallback(async (movie: Movie) => {
    openProcessingModal(
      movie.title,
      movie.poster_path && movie.poster_path !== 'undefined' ? movie.poster_path : undefined
    );
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });

    try {
      await addRequestWithAvailability(
        movie, 
        undefined,
        (step: string, data?: unknown) => {
          if (step === 'creating') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'processing' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
              ]
            });
          } else if (step === 'checking-availability') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
              ]
            });
          } else if (step === 'completed') {
            const result = data as { count?: number; healthScore?: number; bestQuality?: string | null; bestSeeders?: number };
            const torrentResult = result ? {
              count: result.count || 0,
              healthScore: result.healthScore || 0,
              bestQuality: result.bestQuality || null,
              bestSeeders: result.bestSeeders || 0
            } : undefined;
            
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'completed' }
              ],
              torrentAvailability: torrentResult,
              isComplete: true
            });
          }
        }
      );
    } catch (error) {
      console.error('Failed to request movie:', error);
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating request...', status: 'error', errorMessage: 'Request failed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    }
  }, [addRequestWithAvailability, openProcessingModal, updateProcessingModal]);

  // Cancel request handler
  const handleCancelRequest = useCallback(async (movie: Movie) => {
    try {
      const movieRequest = requests.find(request => 
        request.movie.id === movie.id && request.status !== 'rejected'
      );
      if (movieRequest) {
        await deleteRequest(movieRequest.id);
      }
    } catch (error) {
      console.error('Failed to cancel request:', error);
    }
  }, [deleteRequest, requests]);

  // Sort utilities
  const getSortLabel = () => {
    const sortLabels = {
      'popularity': 'Popularity',
      'title': 'Title',
      'release_date': 'Release Date',
      'vote_average': 'TMDB Rating',
      'rotten_tomatoes': 'RT Score'
    };
    return sortLabels[filters.sortBy];
  };

  const getSortIcon = (sortType: string) => {
    const iconProps = { className: "h-4 w-4" };
    switch (sortType) {
      case 'popularity':
        return <TrendingUp {...iconProps} />;
      case 'title':
        return <Type {...iconProps} />;
      case 'release_date':
        return <Calendar {...iconProps} />;
      case 'vote_average':
        return <Star {...iconProps} />;
      case 'rotten_tomatoes':
        return <RottenTomatoesIcon score={100} className="h-4 w-4" />;
      default:
        return <TrendingUp {...iconProps} />;
    }
  };

  // Active filter labels for display
  const getActiveFilterLabels = () => {
    const labels = [];
    
    if (filters.selectedGenres.length > 0) {
      labels.push(`${filters.selectedGenres.length} genre${filters.selectedGenres.length > 1 ? 's' : ''}`);
    }
    
    if (searchField === 'person' && filters.selectedJob) {
      labels.push(filters.selectedJob);
    }
    
    const currentYear = new Date().getFullYear();
    if (filters.yearRange[0] > 1900 || filters.yearRange[1] < currentYear) {
      if (filters.yearRange[0] === filters.yearRange[1]) {
        labels.push(`${filters.yearRange[0]}`);
      } else {
        labels.push(`${filters.yearRange[0]}-${filters.yearRange[1]}`);
      }
    }
    
    if (filters.ratingRange[0] > 0 || filters.ratingRange[1] < 10) {
      labels.push(`${filters.ratingRange[0]}-${filters.ratingRange[1]}★`);
    }
    
    if (filters.rtScoreRange[0] > 0 || filters.rtScoreRange[1] < 100) {
      labels.push(`${filters.rtScoreRange[0]}-${filters.rtScoreRange[1]}% RT`);
    }
    
    return labels;
  };

  // Progressive loading when more content becomes visible
  useEffect(() => {
    if (!search.hasSearched || !search.hasMore || search.isProgressiveLoading) return;
    
    const handleScroll = () => {
      // Check if user has scrolled near bottom
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      const windowHeight = window.innerHeight;
      const documentHeight = document.documentElement.scrollHeight;

      // Trigger loading when 80% scrolled
      if (scrollTop + windowHeight >= documentHeight * 0.8) {
        const currentCount = searchField === 'tv'
          ? search.tvShows.length
          : searchField === 'person'
          ? search.people.length
          : search.movies.length;
        const targetCount = currentCount + gridCalc.totalWithBuffer;

        search.progressiveSearch(targetCount);
      }
    };
    
    const throttledScroll = throttle(handleScroll, 200);
    window.addEventListener('scroll', throttledScroll);
    
    return () => {
      window.removeEventListener('scroll', throttledScroll);
    };
  }, [search, searchField, gridCalc.totalWithBuffer]);

  // Simple throttle function
  const throttle = (func: (...args: unknown[]) => void, delay: number) => {
    let timeoutId: number;
    let lastExecTime = 0;
    return function (this: unknown, ...args: unknown[]) {
      const currentTime = Date.now();
      
      if (currentTime - lastExecTime > delay) {
        func.apply(this, args);
        lastExecTime = currentTime;
      } else {
        clearTimeout(timeoutId);
        timeoutId = window.setTimeout(() => {
          func.apply(this, args);
          lastExecTime = Date.now();
        }, delay - (currentTime - lastExecTime));
      }
    };
  };

  // Search field change handler
  const handleSearchFieldChange = useCallback((field: 'movie' | 'person' | 'company' | 'tv') => {
    // If TV shows are disabled and user tries to select TV, redirect to movies
    if (field === 'tv' && !isTVShowsEnabled) {
      field = 'movie';
    }
    
    setSearchField(field);
    saveSearchType(field);
    
    // Clear job-related state when switching away from person search
    if (field !== 'person') {
      setJobMovieCounts({});
      setJobMovieSets({});
    }
    
    // Reset sortBy to popularity if it's set to RT Score when switching to TV shows
    if (field === 'tv' && filters.sortBy === 'rotten_tomatoes') {
      filters.setSortBy('popularity');
    }
  }, [filters, isTVShowsEnabled]);

  // Set up clear search ref
  useEffect(() => {
    if (onClearSearchRef) {
      onClearSearchRef.current = handleClearSearch;
    }
  }, [onClearSearchRef, handleClearSearch]);

  // Set up focus search ref
  useLayoutEffect(() => {
    if (onFocusSearchRef) {
      onFocusSearchRef.current = () => {
        // iOS Safari is picky about focus timing; keep this sync and avoid scroll jumps.
        searchInputRef.current?.focus({ preventScroll: true });
      };
    }
  }, [onFocusSearchRef]);

  // Redirect from TV search if feature becomes disabled
  useEffect(() => {
    if (searchField === 'tv' && !isTVShowsEnabled) {
      setSearchField('movie');
      saveSearchType('movie');
      // Clear TV show results when switching away
      search.clearSearch();
    }
  }, [searchField, isTVShowsEnabled, search]);

  // Re-apply client-side filters to existing results for real-time feedback
  useEffect(() => {
    // Only re-apply filters if we have existing results and are not loading
    if (!search.hasSearched || search.loading || search.allMovies.length === 0) {
      return;
    }
    
    // Apply client-side filters (rating, runtime, RT score, job) - NOT sorting
    // Sorting is handled server-side via API to avoid double-jump UX issue
    const filteredMovies = filters.applyClientSideFilters(search.allMovies);
    const filteredTVShows = filters.applyTVShowFilters(search.allTVShows);
    
    search.setMovies(filteredMovies);
    search.setTVShows(filteredTVShows);
  }, [
    // Only depend on the specific filter values and raw data, not the search context itself
    filters.ratingRange,
    filters.rtScoreRange, 
    filters.selectedJob,
    filters.selectedGenres,
    filters.yearRange,
    search.allMovies,
    search.allTVShows,
    search.hasSearched,
    search.loading
  ]);

  // Auto-search effect - only trigger when search parameters actually change
  useEffect(() => {
    // Create a search params fingerprint using the raw query (not trimmed)
    const searchParams = JSON.stringify({
      query: query, // Use raw query to detect space changes
      searchField,
      genres: filters.selectedGenres,
      yearRange: filters.yearRange,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder
    });

    // Only proceed if search params actually changed
    const paramsChanged = searchParams !== lastSearchParamsRef.current;

    if (!paramsChanged) {
      return;
    }

    // Update refs
    lastSearchParamsRef.current = searchParams;
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
    }

    // Only proceed if there's a query or discovery filters (use trimmed for logic)
    const hasQuery = query.trim();
    const hasDiscoveryFilters = filters.selectedGenres.length > 0 ||
      filters.yearRange[0] > 1900 ||
      filters.yearRange[1] < new Date().getFullYear();

    const timeoutId = setTimeout(() => {
      if (!hasQuery && !hasDiscoveryFilters) {
        searchFunctionsRef.current.clearSearch();
        return;
      }

      // Check if this is the first load with stored state
      const isRestoringFromStorage = isInitialLoadRef.current && storedState &&
        storedState.hasSearched && (storedState.movies?.length > 0 || storedState.tvShows?.length > 0 || storedState.people?.length > 0);

      // If we're restoring from storage, trust the stored data and don't search
      if (isRestoringFromStorage) {
        return; // Don't trigger any search - just use restored data
      }

      // Always force a fresh search when parameters change
      searchFunctionsRef.current.progressiveSearch(gridCalc.totalWithBuffer, true);
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [
    query,
    searchField,
    filters.selectedGenres,
    filters.yearRange,
    filters.sortBy,
    filters.sortOrder,
    gridCalc.totalWithBuffer
    // Removed search.hasSearched, search.movies.length, search.tvShows.length
    // to prevent re-triggering when results change
  ]);

  // State persistence effect
  useEffect(() => {
    const state = {
      movies: search.movies,
      allMovies: search.allMovies,
      tvShows: search.tvShows,
      allTVShows: search.allTVShows,
      people: search.people,
      hasSearched: search.hasSearched,
      currentPage: search.currentPage,
      totalResults: search.totalResults,
      hasMore: search.hasMore,
      query,
      searchField,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
      selectedGenres: filters.selectedGenres,
      selectedJob: filters.selectedJob,
      yearRange: filters.yearRange,
      ratingRange: filters.ratingRange,
      rtScoreRange: filters.rtScoreRange,
      showAdvancedFilters: filters.showAdvancedFilters,
    };

    saveSearchState(state);
  }, [
    search.movies,
    search.allMovies,
    search.tvShows,
    search.allTVShows,
    search.people,
    search.hasSearched,
    search.currentPage,
    search.totalResults,
    search.hasMore,
    query,
    searchField,
    filters.sortBy,
    filters.sortOrder,
    filters.selectedGenres,
    filters.selectedJob,
    filters.yearRange,
    filters.ratingRange,
    filters.rtScoreRange,
    filters.showAdvancedFilters
  ]);

  // Search state change notification
  useEffect(() => {
    // Report that search is active if there's text in the search box or if search has been performed
    // This ensures search results container shows immediately when typing begins
    const hasSearchContent = query.trim().length > 0 || search.hasSearched;
    onSearchStateChange?.(hasSearchContent);
  }, [query, search.hasSearched, onSearchStateChange]);

  // Search results callback
  useEffect(() => {
    if (onSearchResults) {
      onSearchResults({
        movies: search.movies,
        tvShows: search.tvShows,
        people: search.people,
        loading: search.loading,
        error: search.error,
        loadingMore: search.loadingMore,
        totalResults: search.totalResults,
        hasSearched: search.hasSearched,
        searchQuery: query,
        searchField,
        handleCardClick,
        handleTVShowClick,
        handlePersonClick
      });
    }
  }, [
    search.movies,
    search.tvShows,
    search.people,
    search.loading,
    search.error,
    search.loadingMore,
    search.totalResults,
    search.hasSearched,
    query,
    searchField,
    onSearchResults,
    handleCardClick,
    handleTVShowClick,
    handlePersonClick
  ]);

  // Initial state restoration - notify parent of restored search results
  useEffect(() => {
    // If we have restored search results from sessionStorage, notify the parent immediately
    if (search.hasSearched && (search.movies.length > 0 || search.tvShows.length > 0 || search.people.length > 0)) {
      onSearchResults?.({
        movies: search.movies,
        tvShows: search.tvShows,
        people: search.people,
        loading: search.loading,
        error: search.error,
        loadingMore: search.loadingMore,
        totalResults: search.totalResults,
        hasSearched: search.hasSearched,
        searchField,
        handleCardClick,
        handleTVShowClick,
        handlePersonClick
      });

      // Also notify search state change
      onSearchStateChange?.(true);
    }
  }, [
    handleCardClick,
    handleTVShowClick,
    handlePersonClick,
    onSearchResults,
    onSearchStateChange,
    search.error,
    search.hasSearched,
    search.loading,
    search.loadingMore,
    search.movies,
    search.people,
    search.totalResults,
    search.tvShows,
    searchField
  ]); // Dependencies for search results notification

  // Controls visibility notification
  useEffect(() => {
    const controlsVisible = Boolean(query.trim());
    onControlsVisibilityChange?.(controlsVisible);
  }, [query, onControlsVisibilityChange]);

  // Ref + stable wrappers for callbacks exposed to parent.
  // Without this, unstable callback refs (handleClearSearch, handleSearchFieldChange, etc.)
  // cause the onSearchStateExpose effect to loop: effect fires → parent setState →
  // parent re-renders → child re-renders → new callback refs → effect fires again.
  const exposedCallbacksRef = useRef({
    onQueryChange: handleQueryChange,
    onClearSearch: handleClearSearch,
    onSearchFieldChange: handleSearchFieldChange,
    onSortByChange: filters.setSortBy as (sortBy: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes') => void,
    onSortOrderToggle: () => filters.setSortOrder(filters.sortOrder === 'asc' ? 'desc' : 'asc'),
    onToggleFilters: () => filters.setShowAdvancedFilters(!filters.showAdvancedFilters),
  });
  exposedCallbacksRef.current = {
    onQueryChange: handleQueryChange,
    onClearSearch: handleClearSearch,
    onSearchFieldChange: handleSearchFieldChange,
    onSortByChange: filters.setSortBy,
    onSortOrderToggle: () => filters.setSortOrder(filters.sortOrder === 'asc' ? 'desc' : 'asc'),
    onToggleFilters: () => filters.setShowAdvancedFilters(!filters.showAdvancedFilters),
  };

  const stableExposedCallbacks = useMemo(() => ({
    onQueryChange: (e: React.ChangeEvent<HTMLInputElement>) => exposedCallbacksRef.current.onQueryChange(e),
    onClearSearch: () => exposedCallbacksRef.current.onClearSearch(),
    onSearchFieldChange: (field: 'movie' | 'person' | 'company' | 'tv') => exposedCallbacksRef.current.onSearchFieldChange(field),
    onSortByChange: (sortBy: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes') => exposedCallbacksRef.current.onSortByChange(sortBy),
    onSortOrderToggle: () => exposedCallbacksRef.current.onSortOrderToggle(),
    onToggleFilters: () => exposedCallbacksRef.current.onToggleFilters(),
  }), []);

  // Expose search state to parent for compact header rendering
  const activeFilterCount = filters.getActiveFilterCount();
  useEffect(() => {
    if (!onSearchStateExpose) return;
    onSearchStateExpose({
      query,
      searchField,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
      activeFilterCount,
      isTVShowsEnabled,
      ...stableExposedCallbacks,
      inputRef: searchInputRef,
    });
  }, [
    onSearchStateExpose,
    query,
    searchField,
    filters.sortBy,
    filters.sortOrder,
    activeFilterCount,
    isTVShowsEnabled,
    stableExposedCallbacks,
  ]);

  // Handle Escape key to clear search box
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (query.trim() || search.hasSearched)) {
        handleClearSearch();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleClearSearch, query, search.hasSearched]);

  if (renderResultsOnly) {
    return (
      <SearchResults
        searchField={searchField}
        movies={search.movies}
        tvShows={search.tvShows}
        people={search.people}
        loading={search.loading}
        loadingMore={search.loadingMore}
        hasSearched={search.hasSearched}
        totalResults={search.totalResults}
        error={search.error}
        skeletonCount={search.skeletonCount}
        isProgressiveLoading={search.isProgressiveLoading}
        onCardClick={handleCardClick}
        onTVShowClick={handleTVShowClick}
        onPersonClick={handlePersonClick}
        onRequestMovie={handleRequestMovie}
        onCancelRequest={handleCancelRequest}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Search Input and Controls */}
      {!renderResultsOnly && (
        <div className="space-y-4">
          <div className="space-y-4">
            {/* Search Field Selector and Input */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <SearchTypeSelector
                searchField={searchField}
                showDropdown={showSearchTypeDropdown}
                onSearchFieldChange={handleSearchFieldChange}
                onToggleDropdown={() => setShowSearchTypeDropdown(!showSearchTypeDropdown)}
                isTVShowsEnabled={isTVShowsEnabled}
              />

              <div className="relative flex-1">
                <div className="relative p-[1px] rounded-lg rainbow-border-spin">
                  <div className="relative bg-plex-black rounded-lg">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5 z-10" />
                    <Input
                      ref={searchInputRef}
                      type="text"
                      placeholder={
                        searchField === 'tv' ? "Search for TV shows by title..." :
                        searchField === 'movie' ? "Search for movies by title..." :
                        searchField === 'person' ? "Search for people (actors, directors, etc.)..." :
                        "Search for production companies..."
                      }
                      value={query}
                      onChange={handleQueryChange}
                      className="pl-10 pr-10 bg-transparent border-none focus:ring-0 focus:ring-offset-0 focus:border-transparent focus:outline-none h-[44px] py-0"
                      style={{ boxShadow: 'none', color: '#ffffff' }}
                    />
                    
                    {/* Filter labels */}
                    {query && getActiveFilterLabels().length > 0 && (
                      <div className="absolute inset-y-0 left-0 flex items-center pointer-events-none z-5">
                        <div className="pl-10 flex items-center space-x-1">
                          <span className="invisible">{query}</span>
                          <div className="flex items-center space-x-1 ml-2">
                            {getActiveFilterLabels().map((label, index) => (
                              <span key={index} className="bg-plex-orange/20 text-plex-orange px-1.5 py-0.5 rounded text-xs">
                                {label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    
                    {/* Clear button */}
                    {query && (
                      <button
                        onClick={handleClearSearch}
                        className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-white transition-colors z-10"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Sort and Filter Controls - Only show when user has entered search text and filters not hidden */}
            {query.trim() && !hideFilters && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Sort Dropdown */}
              <div className="relative">
                <div className="flex items-center justify-between space-x-2 px-3 py-2 text-sm bg-plex-dark text-gray-300 hover:bg-plex-gray-light hover:text-white rounded-md transition-colors duration-200 border border-plex-gray-light w-full sm:w-auto min-w-[180px]">
                  <button
                    onClick={() => filters.setSortOrder(filters.sortOrder === 'asc' ? 'desc' : 'asc')}
                    className="flex items-center space-x-2 flex-1"
                  >
                    {getSortIcon(filters.sortBy)}
                    <span>{getSortLabel()}</span>
                    {filters.sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                  </button>
                  <button
                    onClick={() => setShowSortDropdown(!showSortDropdown)}
                    className="p-1 hover:bg-plex-orange hover:text-plex-black rounded transition-colors duration-200"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </div>
                
                {showSortDropdown && (
                  <div className="absolute top-full left-0 mt-1 w-full bg-plex-dark border border-plex-gray-light rounded-md shadow-lg z-50">
                    {[
                      { value: 'popularity', label: 'Popularity' },
                      { value: 'title', label: 'Title' },
                      { value: 'release_date', label: 'Release Date' },
                      { value: 'vote_average', label: 'TMDB Rating' },
                      ...(searchField !== 'tv' ? [{ value: 'rotten_tomatoes', label: 'RT Score' }] : [])
                    ].map((option) => (
                      <button
                        key={option.value}
                        onClick={() => {
                          filters.setSortBy(option.value as 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes');
                          setShowSortDropdown(false);
                        }}
                        className={`w-full flex items-center space-x-2 px-3 py-2 text-sm transition-colors duration-200 first:rounded-t-md last:rounded-b-md ${
                          filters.sortBy === option.value
                            ? 'bg-plex-orange text-plex-black font-medium'
                            : 'text-gray-300 hover:bg-plex-gray-light hover:text-white'
                        }`}
                      >
                        {getSortIcon(option.value)}
                        <span>{option.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filters */}
              <SearchFilters
                selectedGenres={filters.selectedGenres}
                yearRange={filters.yearRange}
                ratingRange={filters.ratingRange}
                rtScoreRange={filters.rtScoreRange}
                selectedJob={filters.selectedJob}
                showAdvancedFilters={filters.showAdvancedFilters}
                onGenresChange={filters.setSelectedGenres}
                onYearRangeChange={filters.setYearRange}
                onRatingRangeChange={filters.setRatingRange}
                onRtScoreRangeChange={filters.setRtScoreRange}
                onJobChange={filters.setSelectedJob}
                onToggleAdvancedFilters={() => filters.setShowAdvancedFilters(!filters.showAdvancedFilters)}
                onClearAllFilters={filters.clearAllFilters}
                jobMovieCounts={jobMovieCounts}
                searchField={searchField}
                activeFilterCount={filters.getActiveFilterCount()}
                jobDropdownOpen={jobDropdownOpen}
                onJobDropdownToggle={() => setJobDropdownOpen(!jobDropdownOpen)}
              />
              </div>
            )}
          </div>
        </div>
      )}


      {/* Search Results */}
      {!renderSearchOnly && (
        <>
          <SearchResults
            searchField={searchField}
            movies={search.movies}
            tvShows={search.tvShows}
            people={search.people}
            loading={search.loading}
            loadingMore={search.loadingMore}
            hasSearched={search.hasSearched}
            totalResults={search.totalResults}
            error={search.error}
            skeletonCount={search.skeletonCount}
            isProgressiveLoading={search.isProgressiveLoading}
            onCardClick={handleCardClick}
            onTVShowClick={handleTVShowClick}
            onPersonClick={handlePersonClick}
            onRequestMovie={handleRequestMovie}
            onCancelRequest={handleCancelRequest}
          />
          
          <SearchPagination
            hasMore={search.hasMore}
            loadingMore={search.loadingMore}
            loading={search.loading}
            hasSearched={search.hasSearched}
            onLoadMore={pagination.handleLoadMore}
            searchField={searchField}
            currentResults={searchField === 'tv' ? search.tvShows.length : searchField === 'person' ? search.people.length : search.movies.length}
            totalResults={search.totalResults}
          />
        </>
      )}

    </div>
  );
};