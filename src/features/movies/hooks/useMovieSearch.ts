import { useState, useCallback, useRef } from 'react';
import { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { api } from '../../../shared/utils/api';

export interface UseMovieSearchResult {
  // State
  movies: Movie[];
  allMovies: Movie[];
  tvShows: TVShow[];
  allTVShows: TVShow[];
  people: PersonSearchResult[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasSearched: boolean;
  currentPage: number;
  totalResults: number;
  hasMore: boolean;
  skeletonCount: number;
  isProgressiveLoading: boolean;

  // Actions
  searchMovies: (page?: number, append?: boolean, queryOverride?: string) => Promise<void>;
  progressiveSearch: (targetCount: number, forceReset?: boolean) => Promise<void>;
  clearSearch: () => void;
  setMovies: (movies: Movie[]) => void;
  setTVShows: (tvShows: TVShow[]) => void;
  setAllMovies: (movies: Movie[]) => void;
  setAllTVShows: (tvShows: TVShow[]) => void;
  setPeople: (people: PersonSearchResult[]) => void;
  setLoading: (loading: boolean) => void;
  setLoadingMore: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setHasSearched: (hasSearched: boolean) => void;
  setCurrentPage: (page: number) => void;
  setTotalResults: (total: number) => void;
  setHasMore: (hasMore: boolean) => void;
  setSkeletonCount: (count: number) => void;
}

interface UseMovieSearchParams {
  query: string;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  selectedGenres: number[];
  yearRange: [number, number];
  sortBy: string;
  sortOrder: string;
  selectedJob: string;
  shouldUseDiscovery: () => boolean;
  buildDiscoveryParams: () => Record<string, string | number>;
  applyClientSideFilters: (movies: Movie[]) => Movie[];
  applyTVShowFilters: (shows: TVShow[]) => TVShow[];
  jobMovieSets: { [key: string]: Set<number> };
  isTVShowsEnabled?: boolean;
  initialState?: {
    movies?: Movie[];
    allMovies?: Movie[];
    tvShows?: TVShow[];
    allTVShows?: TVShow[];
    people?: PersonSearchResult[];
    hasSearched?: boolean;
    currentPage?: number;
    totalResults?: number;
    hasMore?: boolean;
  };
  onJobDataUpdate?: (counts: { [key: string]: number }, sets: { [key: string]: Set<number> }) => void;
}

export const useMovieSearch = ({
  query,
  searchField,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  selectedGenres: _selectedGenres, // Used indirectly via buildDiscoveryParams and applyClientSideFilters
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  yearRange: _yearRange, // Used indirectly via buildDiscoveryParams and applyClientSideFilters
  sortBy,
  sortOrder,
  selectedJob,
  shouldUseDiscovery,
  buildDiscoveryParams,
  applyClientSideFilters,
  applyTVShowFilters,
  jobMovieSets,
  isTVShowsEnabled = true,
  initialState = {},
  onJobDataUpdate
}: UseMovieSearchParams): UseMovieSearchResult => {
  
  const [movies, setMovies] = useState<Movie[]>(initialState.movies || []);
  const [allMovies, setAllMovies] = useState<Movie[]>(initialState.allMovies || []);
  const [tvShows, setTVShows] = useState<TVShow[]>(initialState.tvShows || []);
  const [allTVShows, setAllTVShows] = useState<TVShow[]>(initialState.allTVShows || []);
  const [people, setPeople] = useState<PersonSearchResult[]>(initialState.people || []);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(initialState.hasSearched || false);
  const [currentPage, setCurrentPage] = useState(initialState.currentPage || 1);
  const [totalResults, setTotalResults] = useState(initialState.totalResults || 0);
  const [hasMore, setHasMore] = useState(initialState.hasMore || false);
  const [skeletonCount, setSkeletonCount] = useState(0);
  const [isProgressiveLoading, setIsProgressiveLoading] = useState(false);

  // Use refs to track actual counts for progressive loading
  const moviesCountRef = useRef(0);
  const tvShowsCountRef = useRef(0);
  const peopleCountRef = useRef(0);

  const searchMovies = useCallback(async (page: number = 1, append: boolean = false, queryOverride?: string) => {
    const currentQuery = queryOverride || query;
    if (!append) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    setError(null);

    try {
      // Use hybrid approach: if we have both query and filters, use search API with client-side filtering
      const useDiscovery = shouldUseDiscovery();
      const hasQuery = currentQuery.trim().length > 0;
      
      if (useDiscovery && !hasQuery && searchField === 'movie') {
        // Pure discovery search (no query, just filters)
        const discoveryParams = buildDiscoveryParams();
        const response = await api.discoverMovies({ ...discoveryParams, page });
        
        const filteredMovies = applyClientSideFilters(response.results || []);
        
        if (append) {
          // Deduplicate movies when appending
          setMovies(prev => {
            const existingIds = new Set(prev.map(m => m.id));
            const newMovies = filteredMovies.filter(m => !existingIds.has(m.id));
            const updatedMovies = [...prev, ...newMovies];
            moviesCountRef.current = updatedMovies.length;
            return updatedMovies;
          });
          setAllMovies(prev => {
            const existingIds = new Set(prev.map(m => m.id));
            const newMovies = (response.results || []).filter(m => !existingIds.has(m.id));
            return [...prev, ...newMovies];
          });
        } else {
          setMovies(filteredMovies);
          moviesCountRef.current = filteredMovies.length;
          setAllMovies(response.results || []);
        }
        
        setTotalResults(response.total_results || 0);
        setHasMore((response.page || 1) < (response.total_pages || 1));
      } else if (searchField === 'person') {
        // Person search: return people directly with profile images
        // No longer fetch their movie credits - that happens on the person details page
        const peopleResponse = await api.searchPeople(currentQuery, page);

        if (peopleResponse.results && peopleResponse.results.length > 0) {
          // Map API response to PersonSearchResult type
          const personResults: PersonSearchResult[] = peopleResponse.results.map((person: {
            id: number;
            name: string;
            profile_path: string | null;
            known_for_department?: string;
            known_for?: PersonSearchResult['known_for'];
            popularity?: number;
            gender?: number;
          }) => ({
            id: person.id,
            name: person.name,
            profile_path: person.profile_path,
            known_for_department: person.known_for_department || 'Unknown',
            known_for: person.known_for || [],
            popularity: person.popularity,
            gender: person.gender,
          }));

          if (append) {
            // Deduplicate people when appending
            setPeople(prev => {
              const existingIds = new Set(prev.map(p => p.id));
              const newPeople = personResults.filter(p => !existingIds.has(p.id));
              const updatedPeople = [...prev, ...newPeople];
              peopleCountRef.current = updatedPeople.length;
              return updatedPeople;
            });
          } else {
            setPeople(personResults);
            peopleCountRef.current = personResults.length;
          }

          setTotalResults(peopleResponse.total_results || personResults.length);
          setHasMore((peopleResponse.page || 1) < (peopleResponse.total_pages || 1));
        } else {
          // Only reset state if this is not an append (pagination) request
          if (!append) {
            setPeople([]);
            peopleCountRef.current = 0;
            setTotalResults(0);
          }
          // No more results to load
          setHasMore(false);
        }
      } else if (searchField === 'company') {
        const response = await api.searchCompanies(currentQuery, page);
        
        if (response.results && response.results.length > 0) {
          // For company search, get movies for each company
          const companyMoviesPromises = response.results.slice(0, 5).map((company: { id: number }) => 
            api.discoverMovies({ with_companies: company.id.toString(), page: 1 })
          );
          
          const moviesResponses = await Promise.all(companyMoviesPromises);
          
          const allCompanyMovies: Movie[] = [];
          moviesResponses.forEach((moviesResponse, index) => {
            if (moviesResponse.results) {
              const company = response.results[index];
              const companyMovies = moviesResponse.results.map((movie: Movie) => ({
                ...movie,
                company_name: company.name,
                company_id: company.id
              }));
              allCompanyMovies.push(...companyMovies);
            }
          });

          // Remove duplicates
          const uniqueMovies = allCompanyMovies.filter((movie, index, self) =>
            index === self.findIndex(m => m.id === movie.id)
          );

          const filteredMovies = applyClientSideFilters(uniqueMovies);

          if (append) {
            setMovies(prev => {
              const updatedMovies = [...prev, ...filteredMovies];
              moviesCountRef.current = updatedMovies.length;
              return updatedMovies;
            });
            setAllMovies(prev => [...prev, ...uniqueMovies]);
          } else {
            setMovies(filteredMovies);
            moviesCountRef.current = filteredMovies.length;
            setAllMovies(uniqueMovies);
          }
          
          setTotalResults(filteredMovies.length);
          setHasMore(false);
        }
      } else if (searchField === 'tv') {
        // Check if TV shows are enabled
        if (!isTVShowsEnabled) {
          setTVShows([]);
          setAllTVShows([]);
          setTotalResults(0);
          setHasMore(false);
          setError('TV shows feature is disabled');
          return;
        }
        
        const response = await api.searchTVShows(currentQuery, page);
        
        const filteredShows = applyTVShowFilters(response.results || []);
        
        if (append) {
          // Deduplicate TV shows when appending
          setTVShows(prev => {
            const existingIds = new Set(prev.map(s => s.id));
            const newShows = filteredShows.filter(s => !existingIds.has(s.id));
            const updatedShows = [...prev, ...newShows];
            tvShowsCountRef.current = updatedShows.length;
            return updatedShows;
          });
          setAllTVShows(prev => {
            const existingIds = new Set(prev.map(s => s.id));
            const newShows = (response.results || []).filter((s: TVShow) => !existingIds.has(s.id));
            return [...prev, ...newShows];
          });
        } else {
          setTVShows(filteredShows);
          tvShowsCountRef.current = filteredShows.length;
          setAllTVShows(response.results || []);
        }
        
        setTotalResults(response.total_results || 0);
        setHasMore((response.page || 1) < (response.total_pages || 1));
      } else {
        // Movie search - pass sort parameters to backend
        const response = await api.searchMovies(currentQuery, page, sortBy, sortOrder);
        
        const filteredMovies = applyClientSideFilters(response.results || []);
        
        if (append) {
          // Deduplicate movies when appending
          setMovies(prev => {
            const existingIds = new Set(prev.map(m => m.id));
            const newMovies = filteredMovies.filter(m => !existingIds.has(m.id));
            const updatedMovies = [...prev, ...newMovies];
            moviesCountRef.current = updatedMovies.length;
            return updatedMovies;
          });
          setAllMovies(prev => {
            const existingIds = new Set(prev.map(m => m.id));
            const newMovies = (response.results || []).filter(m => !existingIds.has(m.id));
            return [...prev, ...newMovies];
          });
        } else {
          setMovies(filteredMovies);
          moviesCountRef.current = filteredMovies.length;
          setAllMovies(response.results || []);
        }
        
        setTotalResults(response.total_results || 0);
        // Use backend's corrected total_pages calculation which accounts for filtering
        const hasMoreResults = (response.page || 1) < (response.total_pages || 1);
        setHasMore(hasMoreResults);
      }
      
      setCurrentPage(page);
      setHasSearched(true);
    } catch (err) {
      console.error('Search error:', err);
      setError(err instanceof Error ? err.message : 'An error occurred while searching');
    } finally {
      // Add a small delay to ensure skeleton loaders are visible
      setTimeout(() => {
        setLoading(false);
        setLoadingMore(false);
      }, 500);
    }
  }, [
    query,
    searchField,
    sortBy,
    sortOrder,
    selectedJob,
    shouldUseDiscovery,
    buildDiscoveryParams,
    applyClientSideFilters,
    applyTVShowFilters,
    jobMovieSets,
    isTVShowsEnabled,
    onJobDataUpdate
  ]);

  const progressiveSearch = useCallback(async (targetCount: number, forceReset: boolean = false) => {
    const currentQuery = query.trim();
    // Allow progressive search if we have a query OR if we should use discovery (filters applied)
    if (!currentQuery && !shouldUseDiscovery()) {
      return;
    }
    
    setIsProgressiveLoading(true);
    setSkeletonCount(targetCount);
    
    try {
      let currentCount = searchField === 'tv'
        ? tvShowsCountRef.current
        : searchField === 'person'
        ? peopleCountRef.current
        : moviesCountRef.current;
      let page = currentPage;
      let consecutiveEmptyPages = 0;
      const MAX_EMPTY_PAGES = 3; // Stop after 3 consecutive empty pages
      
      // Force reset or if we're starting fresh, do initial search
      if (forceReset || currentCount === 0) {
        // Clear state synchronously
        setMovies([]);
        setAllMovies([]);
        setTVShows([]);
        setAllTVShows([]);
        setPeople([]);
        setHasSearched(false);
        setCurrentPage(1);
        setTotalResults(0);
        setHasMore(false);
        setError(null);
        moviesCountRef.current = 0;
        tvShowsCountRef.current = 0;
        peopleCountRef.current = 0;
        onJobDataUpdate?.({}, {});

        await searchMovies(1, false, currentQuery);
        currentCount = searchField === 'tv'
          ? tvShowsCountRef.current
          : searchField === 'person'
          ? peopleCountRef.current
          : moviesCountRef.current;
        page = 1;

        // If the first search returns no results, stop immediately
        if (currentCount === 0) {
          setIsProgressiveLoading(false);
          setSkeletonCount(0);
          return;
        }
      }

      // Keep loading pages until we have enough items or no more results
      while (currentCount < targetCount && consecutiveEmptyPages < MAX_EMPTY_PAGES) {
        const previousCount = currentCount;
        page += 1;
        
        try {
          await searchMovies(page, true, currentQuery);
          
          // Get the updated count from ref (this is now accurate)
          currentCount = searchField === 'tv'
            ? tvShowsCountRef.current
            : searchField === 'person'
            ? peopleCountRef.current
            : moviesCountRef.current;
          
          // Check if we got new results
          if (currentCount === previousCount) {
            consecutiveEmptyPages++;
          } else {
            consecutiveEmptyPages = 0; // Reset counter when we get results
          }
          
          // Safety valve - hard limit to prevent runaway
          if (page > 50) {
            setHasMore(false);
            break;
          }
          
        } catch (error) {
          console.error(`Error on page ${page}:`, error);
          consecutiveEmptyPages++;
          if (consecutiveEmptyPages >= MAX_EMPTY_PAGES) {
            break;
          }
        }
        
        // Check hasMore state after each search - this is critical for proper loop termination
        // We need to read the current hasMore value from state, not use a stale closure variable
        const currentHasMore = await new Promise<boolean>((resolve) => {
          setHasMore(prev => {
            resolve(prev);
            return prev;
          });
        });
        
        if (!currentHasMore) {
          break;
        }
      }
      
      if (consecutiveEmptyPages >= MAX_EMPTY_PAGES) {
        setHasMore(false);
      }
      
    } catch (error) {
      console.error('Progressive search error:', error);
    } finally {
      setIsProgressiveLoading(false);
      setSkeletonCount(0);
    }
  }, [query, currentPage, searchMovies, searchField, shouldUseDiscovery, onJobDataUpdate]);

  const clearSearch = useCallback(() => {
    setMovies([]);
    setAllMovies([]);
    setTVShows([]);
    setAllTVShows([]);
    setPeople([]);
    setHasSearched(false);
    setCurrentPage(1);
    setTotalResults(0);
    setHasMore(false);
    setError(null);
    setSkeletonCount(0);
    setIsProgressiveLoading(false);
    moviesCountRef.current = 0;
    tvShowsCountRef.current = 0;
    peopleCountRef.current = 0;
    onJobDataUpdate?.({}, {});
  }, [onJobDataUpdate]);

  return {
    // State
    movies,
    allMovies,
    tvShows,
    allTVShows,
    people,
    loading,
    loadingMore,
    error,
    hasSearched,
    currentPage,
    totalResults,
    hasMore,
    skeletonCount,
    isProgressiveLoading,

    // Actions
    searchMovies,
    progressiveSearch,
    clearSearch,
    setMovies,
    setTVShows,
    setAllMovies,
    setAllTVShows,
    setPeople,
    setLoading,
    setLoadingMore,
    setError,
    setHasSearched,
    setCurrentPage,
    setTotalResults,
    setHasMore,
    setSkeletonCount
  };
};