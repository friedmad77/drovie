import React, { createContext, useContext, useReducer, ReactNode, useMemo } from 'react';
import type { AvailableTitle } from '../types';

// UI State Types
interface ModalState {
  trailerModal: {
    isOpen: boolean;
    movieId?: string;
    trailerKey?: string;
  };
  processingModal: {
    isOpen: boolean;
    movieTitle?: string;
    moviePoster?: string;
    steps?: ProcessingStep[];
    torrentAvailability?: TorrentAvailabilityResult;
    isComplete?: boolean;
  };
  torrentSearchModal: {
    isOpen: boolean;
    movieTitle?: string;
    searchQuery?: string;
  };
  blockedMoviesModal: {
    isOpen: boolean;
  };
  listsManagementModal: {
    isOpen: boolean;
  };
  searchDrawer: {
    isOpen: boolean;
  };
  settingsDrawer: {
    isOpen: boolean;
  };
  requestHistoryDrawer: {
    isOpen: boolean;
  };
  watchlistDrawer: {
    isOpen: boolean;
  };
  collectionsDrawer: {
    isOpen: boolean;
  };
  nasStorageDrawer: {
    isOpen: boolean;
  };
  newlyAvailableModal: {
    isOpen: boolean;
    requests: AvailableTitle[];
  };
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastState {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
  duration: number;
  action?: ToastAction;
}

interface UIState {
  modals: ModalState;
  toasts: ToastState[];
  loading: {
    global: boolean;
    operations: Record<string, boolean>;
  };
}

// Action Types
type UIAction =
  | { type: 'OPEN_TRAILER_MODAL'; payload: { movieId: string; trailerKey: string } }
  | { type: 'CLOSE_TRAILER_MODAL' }
  | { 
      type: 'OPEN_PROCESSING_MODAL'; 
      payload: { 
        movieTitle: string; 
        moviePoster?: string;
        steps?: ProcessingStep[];
        torrentAvailability?: TorrentAvailabilityResult;
        isComplete?: boolean;
      } 
    }
  | { type: 'UPDATE_PROCESSING_MODAL'; payload: Partial<ModalState['processingModal']> }
  | { type: 'CLOSE_PROCESSING_MODAL' }
  | { type: 'OPEN_TORRENT_SEARCH_MODAL'; payload: { movieTitle: string; searchQuery?: string } }
  | { type: 'CLOSE_TORRENT_SEARCH_MODAL' }
  | { type: 'OPEN_BLOCKED_MOVIES_MODAL' }
  | { type: 'CLOSE_BLOCKED_MOVIES_MODAL' }
  | { type: 'OPEN_LISTS_MANAGEMENT_MODAL' }
  | { type: 'CLOSE_LISTS_MANAGEMENT_MODAL' }
  | { type: 'OPEN_SEARCH_DRAWER' }
  | { type: 'CLOSE_SEARCH_DRAWER' }
  | { type: 'OPEN_SETTINGS_DRAWER' }
  | { type: 'CLOSE_SETTINGS_DRAWER' }
  | { type: 'OPEN_REQUEST_HISTORY_DRAWER' }
  | { type: 'CLOSE_REQUEST_HISTORY_DRAWER' }
  | { type: 'OPEN_WATCHLIST_DRAWER' }
  | { type: 'CLOSE_WATCHLIST_DRAWER' }
  | { type: 'OPEN_COLLECTIONS_DRAWER' }
  | { type: 'CLOSE_COLLECTIONS_DRAWER' }
  | { type: 'OPEN_NAS_STORAGE_DRAWER' }
  | { type: 'CLOSE_NAS_STORAGE_DRAWER' }
  | { type: 'OPEN_NEWLY_AVAILABLE_MODAL'; payload: { requests: AvailableTitle[] } }
  | { type: 'CLOSE_NEWLY_AVAILABLE_MODAL' }
  | { type: 'SHOW_TOAST'; payload: { id: string; message: string; type: ToastState['type']; duration?: number; action?: ToastAction } }
  | { type: 'HIDE_TOAST'; payload: { id: string } }
  | { type: 'SET_GLOBAL_LOADING'; payload: boolean }
  | { type: 'SET_OPERATION_LOADING'; payload: { operation: string; loading: boolean } };

// Import types from existing components
interface ProcessingStep {
  id: string;
  label: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  icon?: React.ReactNode;
  errorMessage?: string;
}

interface TorrentAvailabilityResult {
  count: number;
  healthScore: number;
  bestQuality: string | null;
  bestSeeders: number;
}

// Initial State
const initialState: UIState = {
  modals: {
    trailerModal: { isOpen: false },
    processingModal: { isOpen: false },
    torrentSearchModal: { isOpen: false },
    blockedMoviesModal: { isOpen: false },
    listsManagementModal: { isOpen: false },
    searchDrawer: { isOpen: false },
    settingsDrawer: { isOpen: false },
    requestHistoryDrawer: { isOpen: false },
    watchlistDrawer: { isOpen: false },
    collectionsDrawer: { isOpen: false },
    nasStorageDrawer: { isOpen: false },
    newlyAvailableModal: { isOpen: false, requests: [] },
  },
  toasts: [],
  loading: {
    global: false,
    operations: {},
  },
};

// Reducer
function uiReducer(state: UIState, action: UIAction): UIState {
  switch (action.type) {
    case 'OPEN_TRAILER_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          trailerModal: {
            isOpen: true,
            movieId: action.payload.movieId,
            trailerKey: action.payload.trailerKey,
          },
        },
      };
    
    case 'CLOSE_TRAILER_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          trailerModal: { isOpen: false },
        },
      };

    case 'OPEN_PROCESSING_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          processingModal: {
            isOpen: true,
            ...action.payload,
          },
        },
      };

    case 'UPDATE_PROCESSING_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          processingModal: {
            ...state.modals.processingModal,
            ...action.payload,
          },
        },
      };

    case 'CLOSE_PROCESSING_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          processingModal: { isOpen: false },
        },
      };

    case 'OPEN_TORRENT_SEARCH_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          torrentSearchModal: {
            isOpen: true,
            movieTitle: action.payload.movieTitle,
            searchQuery: action.payload.searchQuery,
          },
        },
      };

    case 'CLOSE_TORRENT_SEARCH_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          torrentSearchModal: { isOpen: false },
        },
      };

    case 'OPEN_BLOCKED_MOVIES_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          blockedMoviesModal: { isOpen: true },
        },
      };

    case 'CLOSE_BLOCKED_MOVIES_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          blockedMoviesModal: { isOpen: false },
        },
      };

    case 'OPEN_LISTS_MANAGEMENT_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          listsManagementModal: { isOpen: true },
        },
      };

    case 'CLOSE_LISTS_MANAGEMENT_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          listsManagementModal: { isOpen: false },
        },
      };

    case 'OPEN_SEARCH_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          searchDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_SEARCH_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          searchDrawer: { isOpen: false },
        },
      };

    case 'OPEN_SETTINGS_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          settingsDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_SETTINGS_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          settingsDrawer: { isOpen: false },
        },
      };

    case 'OPEN_REQUEST_HISTORY_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          requestHistoryDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_REQUEST_HISTORY_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          requestHistoryDrawer: { isOpen: false },
        },
      };

    case 'OPEN_WATCHLIST_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          watchlistDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_WATCHLIST_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          watchlistDrawer: { isOpen: false },
        },
      };

    case 'OPEN_COLLECTIONS_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          collectionsDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_COLLECTIONS_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          collectionsDrawer: { isOpen: false },
        },
      };

    case 'OPEN_NAS_STORAGE_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          nasStorageDrawer: { isOpen: true },
        },
      };

    case 'CLOSE_NAS_STORAGE_DRAWER':
      return {
        ...state,
        modals: {
          ...state.modals,
          nasStorageDrawer: { isOpen: false },
        },
      };

    case 'OPEN_NEWLY_AVAILABLE_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          newlyAvailableModal: {
            isOpen: true,
            requests: action.payload.requests,
          },
        },
      };

    case 'CLOSE_NEWLY_AVAILABLE_MODAL':
      return {
        ...state,
        modals: {
          ...state.modals,
          newlyAvailableModal: { isOpen: false, requests: [] },
        },
      };

    case 'SHOW_TOAST':
      return {
        ...state,
        toasts: [
          ...state.toasts,
          {
            id: action.payload.id,
            message: action.payload.message,
            type: action.payload.type,
            duration: action.payload.duration ?? 3000,
            action: action.payload.action,
          },
        ],
      };

    case 'HIDE_TOAST':
      return {
        ...state,
        toasts: state.toasts.filter(t => t.id !== action.payload.id),
      };

    case 'SET_GLOBAL_LOADING':
      return {
        ...state,
        loading: {
          ...state.loading,
          global: action.payload,
        },
      };

    case 'SET_OPERATION_LOADING':
      return {
        ...state,
        loading: {
          ...state.loading,
          operations: {
            ...state.loading.operations,
            [action.payload.operation]: action.payload.loading,
          },
        },
      };

    default:
      return state;
  }
}

// Context
interface UIContextType {
  state: UIState;
  dispatch: React.Dispatch<UIAction>;
  
  // Convenience methods for common actions
  modals: {
    openTrailerModal: (movieId: string, trailerKey: string) => void;
    closeTrailerModal: () => void;
    openProcessingModal: (movieTitle: string, moviePoster?: string) => void;
    updateProcessingModal: (updates: Partial<ModalState['processingModal']>) => void;
    closeProcessingModal: () => void;
    openTorrentSearchModal: (movieTitle: string, searchQuery?: string) => void;
    closeTorrentSearchModal: () => void;
    openBlockedMoviesModal: () => void;
    closeBlockedMoviesModal: () => void;
    openSearchDrawer: () => void;
    closeSearchDrawer: () => void;
    openSettingsDrawer: () => void;
    closeSettingsDrawer: () => void;
    openRequestHistoryDrawer: () => void;
    closeRequestHistoryDrawer: () => void;
    openWatchlistDrawer: () => void;
    closeWatchlistDrawer: () => void;
    openCollectionsDrawer: () => void;
    closeCollectionsDrawer: () => void;
    openNASStorageDrawer: () => void;
    closeNASStorageDrawer: () => void;
    openNewlyAvailableModal: (requests: AvailableTitle[]) => void;
    closeNewlyAvailableModal: () => void;
  };
  
  toast: {
    showToast: (
      message: string,
      type: ToastState['type'],
      duration?: number,
      action?: ToastAction
    ) => string;
    hideToast: (id: string) => void;
  };
  
  loading: {
    setGlobalLoading: (loading: boolean) => void;
    setOperationLoading: (operation: string, loading: boolean) => void;
    isOperationLoading: (operation: string) => boolean;
  };
}

const UIContext = createContext<UIContextType | undefined>(undefined);

// Monotonic counter for toast ids. Module-scoped so two showToasts dispatched in the
// same render pass get distinct ids without colliding.
let nextToastId = 0;
const generateToastId = () => `toast-${++nextToastId}`;

// Provider Component
interface UIProviderProps {
  children: ReactNode;
}

export const UIProvider: React.FC<UIProviderProps> = ({ children }) => {
  const [state, dispatch] = useReducer(uiReducer, initialState);

  const contextValue: UIContextType = useMemo(() => ({
    state,
    dispatch,
    
    modals: {
      openTrailerModal: (movieId: string, trailerKey: string) => 
        dispatch({ type: 'OPEN_TRAILER_MODAL', payload: { movieId, trailerKey } }),
      closeTrailerModal: () => dispatch({ type: 'CLOSE_TRAILER_MODAL' }),
      
      openProcessingModal: (movieTitle: string, moviePoster?: string) => 
        dispatch({ type: 'OPEN_PROCESSING_MODAL', payload: { movieTitle, moviePoster } }),
      updateProcessingModal: (updates) => 
        dispatch({ type: 'UPDATE_PROCESSING_MODAL', payload: updates }),
      closeProcessingModal: () => dispatch({ type: 'CLOSE_PROCESSING_MODAL' }),
      
      openTorrentSearchModal: (movieTitle: string, searchQuery?: string) => 
        dispatch({ type: 'OPEN_TORRENT_SEARCH_MODAL', payload: { movieTitle, searchQuery } }),
      closeTorrentSearchModal: () => dispatch({ type: 'CLOSE_TORRENT_SEARCH_MODAL' }),
      
      openBlockedMoviesModal: () => dispatch({ type: 'OPEN_BLOCKED_MOVIES_MODAL' }),
      closeBlockedMoviesModal: () => dispatch({ type: 'CLOSE_BLOCKED_MOVIES_MODAL' }),

      openSearchDrawer: () => dispatch({ type: 'OPEN_SEARCH_DRAWER' }),
      closeSearchDrawer: () => dispatch({ type: 'CLOSE_SEARCH_DRAWER' }),
      openSettingsDrawer: () => dispatch({ type: 'OPEN_SETTINGS_DRAWER' }),
      closeSettingsDrawer: () => dispatch({ type: 'CLOSE_SETTINGS_DRAWER' }),
      openRequestHistoryDrawer: () => dispatch({ type: 'OPEN_REQUEST_HISTORY_DRAWER' }),
      closeRequestHistoryDrawer: () => dispatch({ type: 'CLOSE_REQUEST_HISTORY_DRAWER' }),
      openWatchlistDrawer: () => dispatch({ type: 'OPEN_WATCHLIST_DRAWER' }),
      closeWatchlistDrawer: () => dispatch({ type: 'CLOSE_WATCHLIST_DRAWER' }),
      openCollectionsDrawer: () => dispatch({ type: 'OPEN_COLLECTIONS_DRAWER' }),
      closeCollectionsDrawer: () => dispatch({ type: 'CLOSE_COLLECTIONS_DRAWER' }),
      openNASStorageDrawer: () => dispatch({ type: 'OPEN_NAS_STORAGE_DRAWER' }),
      closeNASStorageDrawer: () => dispatch({ type: 'CLOSE_NAS_STORAGE_DRAWER' }),

      openNewlyAvailableModal: (requests: AvailableTitle[]) =>
        dispatch({ type: 'OPEN_NEWLY_AVAILABLE_MODAL', payload: { requests } }),
      closeNewlyAvailableModal: () => dispatch({ type: 'CLOSE_NEWLY_AVAILABLE_MODAL' }),
    },
    
    toast: {
      showToast: (
        message: string,
        type: ToastState['type'],
        duration?: number,
        action?: ToastAction
      ) => {
        const id = generateToastId();
        dispatch({ type: 'SHOW_TOAST', payload: { id, message, type, duration, action } });
        return id;
      },
      hideToast: (id: string) => dispatch({ type: 'HIDE_TOAST', payload: { id } }),
    },
    
    loading: {
      setGlobalLoading: (loading: boolean) => 
        dispatch({ type: 'SET_GLOBAL_LOADING', payload: loading }),
      setOperationLoading: (operation: string, loading: boolean) => 
        dispatch({ type: 'SET_OPERATION_LOADING', payload: { operation, loading } }),
      isOperationLoading: (operation: string) => !!state.loading.operations[operation],
    },
  }), [state, dispatch]);

  return (
    <UIContext.Provider value={contextValue}>
      {children}
    </UIContext.Provider>
  );
};

// Custom Hook
// eslint-disable-next-line react-refresh/only-export-components
export const useUI = (): UIContextType => {
  const context = useContext(UIContext);
  if (!context) {
    throw new Error('useUI must be used within a UIProvider');
  }
  return context;
};

// Export types for use in components
export type { ProcessingStep, TorrentAvailabilityResult, ToastState };