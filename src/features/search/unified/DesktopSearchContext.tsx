/**
 * The desktop search lives in the app header on every page, so its state is
 * app-wide: one useUnifiedSearch instance shared by the header field and by
 * the Home/Discover pages that render its results in place of their shelves.
 *
 * Typing on any other page takes the user to Home, where results show. Only a
 * change to the query does that; opening a result keeps the query in the
 * header and doesn't bounce back.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSearch } from '../../../shared/contexts/SearchContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { queueSearchHandoff, useUnifiedSearch, type SearchHandoff, type UnifiedSearch } from './useUnifiedSearch';

/** Pages that render search results in place of their own content. */
export const SEARCH_RESULT_PATHS = ['/', '/discover'];

const DesktopSearchContext = createContext<UnifiedSearch | null>(null);

export const DesktopSearchProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const search = useUnifiedSearch({ persistKey: 'drovie.search.desktop' });
  const { clearSearchRef } = useSearch();
  const { isDesktop } = useViewportDetection();
  const navigate = useNavigate();
  const location = useLocation();

  // The header logo and some menu items clear the search.
  const { clear } = search;
  useEffect(() => {
    clearSearchRef.current = clear;
  }, [clearSearchRef, clear]);

  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;
  // Compare against the last seen query rather than "skip the first run", so
  // a restored query on reload (or StrictMode's double effect) never navigates.
  const queryKey = `${search.studio?.name ?? ''}|${search.query}`;
  const lastKeyRef = useRef(queryKey);

  useEffect(() => {
    if (lastKeyRef.current === queryKey) return;
    lastKeyRef.current = queryKey;
    if (!isDesktopRef.current || !search.isActive) return;
    if (!SEARCH_RESULT_PATHS.includes(pathRef.current)) navigate('/');
  }, [queryKey, search.isActive, navigate]);

  return <DesktopSearchContext.Provider value={search}>{children}</DesktopSearchContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useDesktopSearch(): UnifiedSearch {
  const ctx = useContext(DesktopSearchContext);
  if (!ctx) throw new Error('useDesktopSearch must be used within a DesktopSearchProvider');
  return ctx;
}

/**
 * Start a search from elsewhere in the app (a director, creator or studio
 * link): the header field on desktop, the search sheet on phones and tablets.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useOpenSearch(): (handoff: SearchHandoff) => void {
  const search = useDesktopSearch();
  const { isDesktop } = useViewportDetection();
  const { modals: { openSearchDrawer } } = useUI();
  const { setQuery, searchStudio } = search;

  return useCallback((handoff: SearchHandoff) => {
    if (isDesktop) {
      if ('studio' in handoff) searchStudio(handoff.studio);
      else setQuery(handoff.query);
      window.scrollTo({ top: 0 });
      return;
    }
    queueSearchHandoff(handoff);
    openSearchDrawer();
  }, [isDesktop, searchStudio, setQuery, openSearchDrawer]);
}
