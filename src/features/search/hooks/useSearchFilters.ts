import { useState, useCallback } from 'react';
import { Movie, TVShow } from '../../../shared/types';

export interface UseSearchFiltersResult {
  // Filter state
  selectedGenres: number[];
  yearRange: [number, number];
  ratingRange: [number, number];
  rtScoreRange: [number, number];
  sortBy: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes';
  sortOrder: 'asc' | 'desc';
  selectedJob: string;
  showAdvancedFilters: boolean;
  
  // Filter actions
  setSelectedGenres: (genres: number[]) => void;
  setYearRange: (range: [number, number]) => void;
  setRatingRange: (range: [number, number]) => void;
  setRtScoreRange: (range: [number, number]) => void;
  setSortBy: (sortBy: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes') => void;
  setSortOrder: (order: 'asc' | 'desc') => void;
  setSelectedJob: (job: string) => void;
  setShowAdvancedFilters: (show: boolean) => void;
  
  // Filter utilities
  shouldUseDiscovery: () => boolean;
  buildDiscoveryParams: () => Record<string, string | number>;
  applyClientSideFilters: (movies: Movie[]) => Movie[];
  applyTVShowFilters: (shows: TVShow[]) => TVShow[];
  getActiveFilterCount: () => number;
  clearAllFilters: () => void;
}

interface UseSearchFiltersParams {
  searchField: 'movie' | 'person' | 'company' | 'tv';
  query: string;
  jobMovieSets: { [key: string]: Set<number> };
  initialState?: {
    selectedGenres?: number[];
    yearRange?: [number, number];
    ratingRange?: [number, number];
    rtScoreRange?: [number, number];
    sortBy?: 'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes';
    sortOrder?: 'asc' | 'desc';
    selectedJob?: string;
    showAdvancedFilters?: boolean;
  };
}

export const useSearchFilters = ({
  searchField,
  query,
  jobMovieSets,
  initialState = {}
}: UseSearchFiltersParams): UseSearchFiltersResult => {
  
  const currentYear = new Date().getFullYear();
  
  const [selectedGenres, setSelectedGenres] = useState<number[]>(initialState.selectedGenres || []);
  const [yearRange, setYearRange] = useState<[number, number]>(initialState.yearRange || [1900, currentYear]);
  const [ratingRange, setRatingRange] = useState<[number, number]>(initialState.ratingRange || [0, 10]);
  const [rtScoreRange, setRtScoreRange] = useState<[number, number]>(initialState.rtScoreRange || [0, 100]);
  const [sortBy, setSortBy] = useState<'popularity' | 'title' | 'release_date' | 'vote_average' | 'rotten_tomatoes'>(
    initialState.sortBy || 'popularity'
  );
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(initialState.sortOrder || 'desc');
  const [selectedJob, setSelectedJob] = useState<string>(initialState.selectedJob || '');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(initialState.showAdvancedFilters || false);

  const shouldUseDiscovery = useCallback(() => {
    return (
      selectedGenres.length > 0 ||
      yearRange[0] > 1900 || yearRange[1] < currentYear
    );
  }, [selectedGenres, yearRange, currentYear]);

  const buildDiscoveryParams = useCallback(() => {
    const params: Record<string, string | number> = {
      sort_by: `${sortBy}.${sortOrder}`,
      'primary_release_date.gte': `${yearRange[0]}-01-01`,
      'primary_release_date.lte': `${yearRange[1]}-12-31`,
    };

    if (selectedGenres.length > 0) {
      params.with_genres = selectedGenres.join(',');
    }

    if (query.trim()) {
      params.query = query.trim();
    }

    return params;
  }, [selectedGenres, yearRange, sortBy, sortOrder, query]);

  const applyClientSideFilters = useCallback((movies: Movie[]) => {
    let filteredMovies = [...movies];

    // Apply genre filter for non-discovery searches
    if (selectedGenres.length > 0) {
      filteredMovies = filteredMovies.filter(movie => {
        if (!movie.genre_ids) return false;
        return movie.genre_ids && movie.genre_ids.some(genreId => selectedGenres.includes(genreId));
      });
    }

    // Apply job filter for person searches
    if (searchField === 'person' && selectedJob && jobMovieSets[selectedJob]) {
      filteredMovies = filteredMovies.filter(movie => jobMovieSets[selectedJob].has(movie.id));
    }

    // Apply year range filter
    if (yearRange[0] > 1900 || yearRange[1] < currentYear) {
      filteredMovies = filteredMovies.filter(movie => {
        const releaseYear = movie.release_date ? new Date(movie.release_date).getFullYear() : 0;
        return releaseYear >= yearRange[0] && releaseYear <= yearRange[1];
      });
    }

    // Apply rating filter
    if (ratingRange[0] > 0 || ratingRange[1] < 10) {
      filteredMovies = filteredMovies.filter(movie => 
        movie.vote_average >= ratingRange[0] && movie.vote_average <= ratingRange[1]
      );
    }

    // Apply Rotten Tomatoes score filter
    if (rtScoreRange[0] > 0 || rtScoreRange[1] < 100) {
      filteredMovies = filteredMovies.filter(movie => {
        if (movie.rotten_tomatoes?.critics_score === undefined || movie.rotten_tomatoes?.critics_score === null) {
          return rtScoreRange[0] === 0; // Include movies with no RT data only if filter starts at 0
        }
        return movie.rotten_tomatoes.critics_score >= rtScoreRange[0] && movie.rotten_tomatoes.critics_score <= rtScoreRange[1];
      });
    }

    // Apply sorting
    filteredMovies.sort((a, b) => {
      let comparison = 0;
      
      switch (sortBy) {
        case 'title': {
          comparison = a.title.localeCompare(b.title);
          break;
        }
        case 'release_date': {
          const dateA = a.release_date ? new Date(a.release_date).getTime() : 0;
          const dateB = b.release_date ? new Date(b.release_date).getTime() : 0;
          comparison = dateA - dateB;
          break;
        }
        case 'vote_average': {
          comparison = a.vote_average - b.vote_average;
          break;
        }
        case 'rotten_tomatoes': {
          const rtA = a.rotten_tomatoes?.critics_score || 0;
          const rtB = b.rotten_tomatoes?.critics_score || 0;
          comparison = rtA - rtB;
          break;
        }
        case 'popularity':
        default: {
          comparison = (a.popularity || 0) - (b.popularity || 0);
          break;
        }
      }
      
      return sortOrder === 'desc' ? -comparison : comparison;
    });

    return filteredMovies;
  }, [selectedGenres, searchField, selectedJob, jobMovieSets, ratingRange, rtScoreRange, sortBy, sortOrder, yearRange, currentYear]);

  const applyTVShowFilters = useCallback((shows: TVShow[]) => {
    let filteredShows = [...shows];

    // Apply genre filter
    if (selectedGenres.length > 0) {
      filteredShows = filteredShows.filter(show => {
        if (!show.genre_ids) return false;
        return show.genre_ids && show.genre_ids.some(genreId => selectedGenres.includes(genreId));
      });
    }

    // Apply year range filter
    if (yearRange[0] > 1900 || yearRange[1] < currentYear) {
      filteredShows = filteredShows.filter(show => {
        const firstAirYear = show.first_air_date ? new Date(show.first_air_date).getFullYear() : 0;
        return firstAirYear >= yearRange[0] && firstAirYear <= yearRange[1];
      });
    }

    // Apply rating filter
    if (ratingRange[0] > 0 || ratingRange[1] < 10) {
      filteredShows = filteredShows.filter(show => 
        show.vote_average >= ratingRange[0] && show.vote_average <= ratingRange[1]
      );
    }

    // Apply sorting
    filteredShows.sort((a, b) => {
      let comparison = 0;
      
      switch (sortBy) {
        case 'title': {
          comparison = a.name.localeCompare(b.name);
          break;
        }
        case 'release_date': {
          const dateA = a.first_air_date ? new Date(a.first_air_date).getTime() : 0;
          const dateB = b.first_air_date ? new Date(b.first_air_date).getTime() : 0;
          comparison = dateA - dateB;
          break;
        }
        case 'vote_average': {
          comparison = a.vote_average - b.vote_average;
          break;
        }
        case 'popularity':
        default: {
          comparison = (a.popularity || 0) - (b.popularity || 0);
          break;
        }
      }
      
      return sortOrder === 'desc' ? -comparison : comparison;
    });

    return filteredShows;
  }, [selectedGenres, ratingRange, sortBy, sortOrder, yearRange, currentYear]);

  const getActiveFilterCount = useCallback(() => {
    let count = 0;
    if (selectedGenres.length > 0) count++;
    if (yearRange[0] > 1900 || yearRange[1] < currentYear) count++;
    if (ratingRange[0] > 0 || ratingRange[1] < 10) count++;
    if (rtScoreRange[0] > 0 || rtScoreRange[1] < 100) count++;
    if (searchField === 'person' && selectedJob) count++;
    return count;
  }, [selectedGenres, yearRange, ratingRange, rtScoreRange, selectedJob, searchField, currentYear]);

  const clearAllFilters = useCallback(() => {
    setSelectedGenres([]);
    setYearRange([1900, currentYear]);
    setRatingRange([0, 10]);
    setRtScoreRange([0, 100]);
    setSelectedJob('');
    setSortBy('popularity');
    setSortOrder('desc');
  }, [currentYear]);

  return {
    // Filter state
    selectedGenres,
    yearRange,
    ratingRange,
    rtScoreRange,
    sortBy,
    sortOrder,
    selectedJob,
    showAdvancedFilters,
    
    // Filter actions
    setSelectedGenres,
    setYearRange,
    setRatingRange,
    setRtScoreRange,
    setSortBy,
    setSortOrder,
    setSelectedJob,
    setShowAdvancedFilters,
    
    // Filter utilities
    shouldUseDiscovery,
    buildDiscoveryParams,
    applyClientSideFilters,
    applyTVShowFilters,
    getActiveFilterCount,
    clearAllFilters
  };
};