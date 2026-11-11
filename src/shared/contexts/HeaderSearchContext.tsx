import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';

interface HeaderSearchContextType {
  headerSearchContent: ReactNode | null;
  setHeaderSearchContent: (content: ReactNode | null) => void;
  isSearchInHeader: boolean;
  setSearchInHeader: (value: boolean) => void;
}

const HeaderSearchContext = createContext<HeaderSearchContextType | undefined>(undefined);

interface HeaderSearchProviderProps {
  children: ReactNode;
}

export const HeaderSearchProvider: React.FC<HeaderSearchProviderProps> = ({ children }) => {
  const [headerSearchContent, setHeaderSearchContentState] = useState<ReactNode | null>(null);
  const [isSearchInHeader, setSearchInHeaderState] = useState(false);

  const setHeaderSearchContent = useCallback((content: ReactNode | null) => {
    setHeaderSearchContentState(content);
  }, []);

  const setSearchInHeader = useCallback((value: boolean) => {
    setSearchInHeaderState(value);
  }, []);

  return (
    <HeaderSearchContext.Provider value={{
      headerSearchContent,
      setHeaderSearchContent,
      isSearchInHeader,
      setSearchInHeader,
    }}>
      {children}
    </HeaderSearchContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useHeaderSearch = (): HeaderSearchContextType => {
  const context = useContext(HeaderSearchContext);
  if (!context) {
    throw new Error('useHeaderSearch must be used within a HeaderSearchProvider');
  }
  return context;
};
