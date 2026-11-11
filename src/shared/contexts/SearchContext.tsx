import React, { createContext, useContext, useRef, ReactNode } from 'react';
import { useSettings } from './SettingsContext';

interface SearchContextType {
  clearSearchRef: React.MutableRefObject<() => void>;
  isTVShowsEnabled: boolean;
}

const SearchContext = createContext<SearchContextType | undefined>(undefined);

interface SearchProviderProps {
  children: ReactNode;
}

export const SearchProvider: React.FC<SearchProviderProps> = ({ children }) => {
  const clearSearchRef = useRef<() => void>(() => {});
  const { isTVShowsEnabled } = useSettings();

  return (
    <SearchContext.Provider value={{ 
      clearSearchRef, 
      isTVShowsEnabled
    }}>
      {children}
    </SearchContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSearch = (): SearchContextType => {
  const context = useContext(SearchContext);
  if (!context) {
    throw new Error('useSearch must be used within a SearchProvider');
  }
  return context;
};