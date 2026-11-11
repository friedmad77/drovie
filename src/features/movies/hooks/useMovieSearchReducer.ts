import { useReducer } from 'react';
import { Movie, TVShow } from '../../../shared/types';

// State interface
interface MovieSearchState {
  // Movie data
  movies: Movie[];
  allMovies: Movie[];
  tvShows: TVShow[];
  allTVShows: TVShow[];
  
  // Loading states
  loading: boolean;
  loadingMore: boolean;
  
  // Error state
  error: string | null;
  
  // Search state
  hasSearched: boolean;
  currentPage: number;
  totalResults: number;
  totalPages: number;
  
  // UI state
  searchType: 'movie' | 'tv' | 'multi';
  searchField: string;
  selectedGenres: number[];
  selectedJob: string;
  
  // Filters
  showOnlyPlex: boolean;
  showOnlyRequested: boolean;
}

// Action types
type MovieSearchAction =
  // Search actions
  | { type: 'SEARCH_START'; payload: { searchType: 'movie' | 'tv' | 'multi'; query: string } }
  | { type: 'SEARCH_SUCCESS'; payload: { movies: Movie[]; tvShows: TVShow[]; totalResults: number; totalPages: number; page: number } }
  | { type: 'SEARCH_ERROR'; payload: string }
  | { type: 'SEARCH_RESET' }
  
  // Load more actions
  | { type: 'LOAD_MORE_START' }
  | { type: 'LOAD_MORE_SUCCESS'; payload: { movies: Movie[]; tvShows: TVShow[]; page: number } }
  | { type: 'LOAD_MORE_ERROR'; payload: string }
  
  // Filter actions
  | { type: 'SET_SEARCH_TYPE'; payload: 'movie' | 'tv' | 'multi' }
  | { type: 'SET_SEARCH_FIELD'; payload: string }
  | { type: 'SET_SELECTED_GENRES'; payload: number[] }
  | { type: 'SET_SELECTED_JOB'; payload: string }
  | { type: 'SET_SHOW_ONLY_PLEX'; payload: boolean }
  | { type: 'SET_SHOW_ONLY_REQUESTED'; payload: boolean }
  
  // Data actions
  | { type: 'SET_ALL_MOVIES'; payload: Movie[] }
  | { type: 'SET_ALL_TV_SHOWS'; payload: TVShow[] }
  | { type: 'FILTER_MOVIES'; payload: Movie[] }
  | { type: 'FILTER_TV_SHOWS'; payload: TVShow[] }
  
  // State restoration
  | { type: 'RESTORE_STATE'; payload: Partial<MovieSearchState> };

// Initial state
const initialState: MovieSearchState = {
  movies: [],
  allMovies: [],
  tvShows: [],
  allTVShows: [],
  loading: false,
  loadingMore: false,
  error: null,
  hasSearched: false,
  currentPage: 1,
  totalResults: 0,
  totalPages: 0,
  searchType: 'movie',
  searchField: '',
  selectedGenres: [],
  selectedJob: '',
  showOnlyPlex: false,
  showOnlyRequested: false,
};

// Reducer function
function movieSearchReducer(state: MovieSearchState, action: MovieSearchAction): MovieSearchState {
  switch (action.type) {
    case 'SEARCH_START':
      return {
        ...state,
        loading: true,
        error: null,
        searchType: action.payload.searchType,
        currentPage: 1,
        movies: [],
        tvShows: [],
        allMovies: [],
        allTVShows: [],
      };
    
    case 'SEARCH_SUCCESS':
      return {
        ...state,
        loading: false,
        hasSearched: true,
        movies: action.payload.movies,
        tvShows: action.payload.tvShows,
        allMovies: action.payload.movies, // Store original unfiltered results
        allTVShows: action.payload.tvShows, // Store original unfiltered results
        totalResults: action.payload.totalResults,
        totalPages: action.payload.totalPages,
        currentPage: action.payload.page,
        error: null,
      };
    
    case 'SEARCH_ERROR':
      return {
        ...state,
        loading: false,
        error: action.payload,
      };
    
    case 'SEARCH_RESET':
      return {
        ...initialState,
        searchType: state.searchType, // Preserve search type
        selectedGenres: state.selectedGenres, // Preserve filters
        selectedJob: state.selectedJob,
        showOnlyPlex: state.showOnlyPlex,
        showOnlyRequested: state.showOnlyRequested,
      };
    
    case 'LOAD_MORE_START':
      return {
        ...state,
        loadingMore: true,
        error: null,
      };
    
    case 'LOAD_MORE_SUCCESS':
      return {
        ...state,
        loadingMore: false,
        movies: [...state.movies, ...action.payload.movies],
        tvShows: [...state.tvShows, ...action.payload.tvShows],
        allMovies: [...state.allMovies, ...action.payload.movies],
        allTVShows: [...state.allTVShows, ...action.payload.tvShows],
        currentPage: action.payload.page,
        error: null,
      };
    
    case 'LOAD_MORE_ERROR':
      return {
        ...state,
        loadingMore: false,
        error: action.payload,
      };
    
    case 'SET_SEARCH_TYPE':
      return {
        ...state,
        searchType: action.payload,
      };
    
    case 'SET_SEARCH_FIELD':
      return {
        ...state,
        searchField: action.payload,
      };
    
    case 'SET_SELECTED_GENRES':
      return {
        ...state,
        selectedGenres: action.payload,
      };
    
    case 'SET_SELECTED_JOB':
      return {
        ...state,
        selectedJob: action.payload,
      };
    
    case 'SET_SHOW_ONLY_PLEX':
      return {
        ...state,
        showOnlyPlex: action.payload,
      };
    
    case 'SET_SHOW_ONLY_REQUESTED':
      return {
        ...state,
        showOnlyRequested: action.payload,
      };
    
    case 'SET_ALL_MOVIES':
      return {
        ...state,
        allMovies: action.payload,
      };
    
    case 'SET_ALL_TV_SHOWS':
      return {
        ...state,
        allTVShows: action.payload,
      };
    
    case 'FILTER_MOVIES':
      return {
        ...state,
        movies: action.payload,
      };
    
    case 'FILTER_TV_SHOWS':
      return {
        ...state,
        tvShows: action.payload,
      };
    
    case 'RESTORE_STATE':
      return {
        ...state,
        ...action.payload,
      };
    
    default:
      return state;
  }
}

// Custom hook
export const useMovieSearchReducer = (storedState?: Partial<MovieSearchState>) => {
  const [state, dispatch] = useReducer(movieSearchReducer, {
    ...initialState,
    ...storedState,
  });

  return { state, dispatch };
};

// Export types
export type { MovieSearchState, MovieSearchAction };
export { movieSearchReducer };