import React, { createContext, useContext, useReducer, useCallback, useMemo } from 'react';
import { Movie, TVShow, Season, Episode, CuratedList, PersonDetails } from '../types';

// Types for navigation entries
export type DrawerContentType = 'movie' | 'tvshow' | 'season' | 'episode' | 'list' | 'person';

export interface DrawerNavigationEntry {
  id: string;                    // Unique ID for this entry
  type: DrawerContentType;
  contentId: number;             // TMDB ID (or show ID for season, or list ID for list, or person ID)
  seasonNumber?: number;         // For season type
  episodeNumber?: number;        // For episode type
  data: Movie | TVShow | Season | Episode | CuratedList | PersonDetails | null; // Pre-loaded data (null if loading from URL)
  title?: string;                // Display title for header
}

export type SlideDirection = 'left' | 'right' | 'none';

export interface DetailsDrawerState {
  isOpen: boolean;
  navigationStack: DrawerNavigationEntry[];
  currentIndex: number;
  slideDirection: SlideDirection;
  originPath: string;            // Where to return when drawer closes
  isFromSearchDrawer: boolean;   // Special handling for search integration
  isAnimating: boolean;          // Track animation state
  savedScrollY: number;          // Scroll position captured BEFORE drawer opens
}

// Action types
type DetailsDrawerAction =
  | { type: 'OPEN_DRAWER'; entry: DrawerNavigationEntry; originPath: string; isFromSearchDrawer?: boolean; savedScrollY: number }
  | { type: 'CLOSE_DRAWER' }
  | { type: 'NAVIGATE_FORWARD'; entry: DrawerNavigationEntry }
  | { type: 'NAVIGATE_BACK' }
  | { type: 'SET_ANIMATING'; isAnimating: boolean }
  | { type: 'UPDATE_ENTRY_DATA'; id: string; data: Movie | TVShow | Season | Episode | CuratedList | PersonDetails; title?: string }
  | { type: 'RESET' };

// Initial state
const initialState: DetailsDrawerState = {
  isOpen: false,
  navigationStack: [],
  currentIndex: -1,
  slideDirection: 'none',
  originPath: '/',
  isFromSearchDrawer: false,
  isAnimating: false,
  savedScrollY: 0,
};

// Reducer
function detailsDrawerReducer(state: DetailsDrawerState, action: DetailsDrawerAction): DetailsDrawerState {
  switch (action.type) {
    case 'OPEN_DRAWER':
      return {
        ...state,
        isOpen: true,
        navigationStack: [action.entry],
        currentIndex: 0,
        slideDirection: 'none',
        originPath: action.originPath,
        isFromSearchDrawer: action.isFromSearchDrawer ?? false,
        isAnimating: true,
        savedScrollY: action.savedScrollY,
      };

    case 'CLOSE_DRAWER':
      return {
        ...state,
        isOpen: false,
        isAnimating: true,
        slideDirection: 'none',
      };

    case 'NAVIGATE_FORWARD':
      return {
        ...state,
        navigationStack: [...state.navigationStack.slice(0, state.currentIndex + 1), action.entry],
        currentIndex: state.currentIndex + 1,
        slideDirection: 'right',
        isAnimating: true,
      };

    case 'NAVIGATE_BACK':
      if (state.currentIndex <= 0) {
        // At root - close drawer
        return {
          ...state,
          isOpen: false,
          isAnimating: true,
          slideDirection: 'left',
        };
      }
      return {
        ...state,
        currentIndex: state.currentIndex - 1,
        slideDirection: 'left',
        isAnimating: true,
      };

    case 'SET_ANIMATING':
      return {
        ...state,
        isAnimating: action.isAnimating,
      };

    case 'UPDATE_ENTRY_DATA': {
      const updatedStack = state.navigationStack.map(entry =>
        entry.id === action.id
          ? { ...entry, data: action.data, title: action.title ?? entry.title }
          : entry
      );
      return {
        ...state,
        navigationStack: updatedStack,
      };
    }

    case 'RESET':
      return initialState;

    default:
      return state;
  }
}

// Context type
interface DetailsDrawerContextType {
  state: DetailsDrawerState;
  // Actions
  openDrawer: (entry: DrawerNavigationEntry, originPath: string, isFromSearchDrawer?: boolean) => void;
  closeDrawer: () => void;
  navigateForward: (entry: DrawerNavigationEntry) => void;
  navigateBack: () => void;
  setAnimating: (isAnimating: boolean) => void;
  updateEntryData: (id: string, data: Movie | TVShow | Season | Episode | CuratedList | PersonDetails, title?: string) => void;
  reset: () => void;
  // Helpers
  isAtRoot: boolean;
  currentEntry: DrawerNavigationEntry | null;
  canGoBack: boolean;
}

const DetailsDrawerContext = createContext<DetailsDrawerContextType | null>(null);

// Provider component
interface DetailsDrawerProviderProps {
  children: React.ReactNode;
}

export const DetailsDrawerProvider: React.FC<DetailsDrawerProviderProps> = ({ children }) => {
  const [state, dispatch] = useReducer(detailsDrawerReducer, initialState);

  const openDrawer = useCallback((
    entry: DrawerNavigationEntry,
    originPath: string,
    isFromSearchDrawer = false
  ) => {
    // Capture scroll position BEFORE dispatch triggers re-render
    // This is critical because useEffect in the drawer runs AFTER render,
    // by which time the scroll may have already reset
    const savedScrollY = window.scrollY;
    dispatch({ type: 'OPEN_DRAWER', entry, originPath, isFromSearchDrawer, savedScrollY });
  }, []);

  const closeDrawer = useCallback(() => {
    dispatch({ type: 'CLOSE_DRAWER' });
  }, []);

  const navigateForward = useCallback((entry: DrawerNavigationEntry) => {
    dispatch({ type: 'NAVIGATE_FORWARD', entry });
  }, []);

  const navigateBack = useCallback(() => {
    dispatch({ type: 'NAVIGATE_BACK' });
  }, []);

  const setAnimating = useCallback((isAnimating: boolean) => {
    dispatch({ type: 'SET_ANIMATING', isAnimating });
  }, []);

  const updateEntryData = useCallback((id: string, data: Movie | TVShow | Season | Episode | CuratedList | PersonDetails, title?: string) => {
    dispatch({ type: 'UPDATE_ENTRY_DATA', id, data, title });
  }, []);

  const reset = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  // Computed helpers
  const isAtRoot = state.currentIndex === 0;
  const currentEntry = state.navigationStack[state.currentIndex] ?? null;
  const canGoBack = state.currentIndex > 0;

  const contextValue = useMemo<DetailsDrawerContextType>(() => ({
    state,
    openDrawer,
    closeDrawer,
    navigateForward,
    navigateBack,
    setAnimating,
    updateEntryData,
    reset,
    isAtRoot,
    currentEntry,
    canGoBack,
  }), [
    state,
    openDrawer,
    closeDrawer,
    navigateForward,
    navigateBack,
    setAnimating,
    updateEntryData,
    reset,
    isAtRoot,
    currentEntry,
    canGoBack,
  ]);

  return (
    <DetailsDrawerContext.Provider value={contextValue}>
      {children}
    </DetailsDrawerContext.Provider>
  );
};

// Hook to use the context
export const useDetailsDrawer = (): DetailsDrawerContextType => {
  const context = useContext(DetailsDrawerContext);
  if (!context) {
    throw new Error('useDetailsDrawer must be used within a DetailsDrawerProvider');
  }
  return context;
};

// Helper to create entry IDs
export const createEntryId = (
  type: DrawerContentType,
  contentId: number,
  seasonNumber?: number,
  episodeNumber?: number
): string => {
  const base = `${type}-${contentId}`;
  if (type === 'season' && seasonNumber !== undefined) {
    return `${base}-s${seasonNumber}`;
  }
  if (type === 'episode' && seasonNumber !== undefined && episodeNumber !== undefined) {
    return `${base}-s${seasonNumber}-e${episodeNumber}`;
  }
  // List and person IDs are unique identifiers, so no timestamp needed
  if (type === 'list' || type === 'person') {
    return base;
  }
  return `${base}-${Date.now()}`;
};
