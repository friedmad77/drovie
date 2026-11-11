import { useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useViewportDetection } from './useViewportDetection';
import { useDetailsDrawer, createEntryId, DrawerNavigationEntry } from '../contexts/DetailsDrawerContext';
import { Movie, TVShow, Season, CuratedList, PersonDetails, Person, CastMember } from '../types';

type NavigationContext = 'home' | 'search' | 'list' | 'discover' | 'featured' | 'popular' | 'recent' | 'approval' | 'request' | 'admin' | 'history';

interface NavigateToMovieOptions {
  movie: Movie;
  context?: NavigationContext;
  fromSearchDrawer?: boolean;
}

interface NavigateToTVShowOptions {
  tvShow: TVShow;
  context?: NavigationContext;
  fromSearchDrawer?: boolean;
}

interface NavigateToSeasonOptions {
  tvShowId: number;
  seasonNumber: number;
  tvShow?: TVShow;
  season?: Season;
}

interface NavigateToEpisodeOptions {
  tvShowId: number;
  seasonNumber: number;
  episodeNumber: number;
  tvShow?: TVShow;
  episodeTitle?: string;
}

interface NavigateToListOptions {
  list: CuratedList;
  context?: NavigationContext;
  fromSearchDrawer?: boolean;
}

interface NavigateToPersonOptions {
  person: Person | PersonDetails | CastMember;
  context?: NavigationContext;
  fromSearchDrawer?: boolean;
}

/**
 * Hook for viewport-aware navigation to details pages.
 *
 * On desktop (>1024px): Uses full-page navigation (React Router)
 * On mobile/tablet (<1024px): Opens content in the details drawer
 *
 * This hook provides the unified entry point for all card click handlers,
 * abstracting away the viewport-specific implementation.
 */
export const useDetailsNavigation = () => {
  const { isDesktop } = useViewportDetection();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    state: drawerState,
    openDrawer,
    navigateForward
  } = useDetailsDrawer();

  /**
   * Navigate to a movie's details page.
   * Desktop: Full page navigation
   * Mobile/Tablet: Opens in drawer (or navigates forward if drawer is open)
   */
  const navigateToMovie = useCallback((options: NavigateToMovieOptions) => {
    const { movie, context = 'home', fromSearchDrawer = false } = options;

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/movie/${movie.id}`, {
        state: {
          movie,
          from: location.pathname,
          context,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('movie', movie.id),
        type: 'movie',
        contentId: movie.id,
        data: movie,
        title: movie.title,
      };

      if (drawerState.isOpen) {
        // Already in drawer - navigate forward
        navigateForward(entry);
      } else {
        // Open new drawer - don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, fromSearchDrawer);
      }
      // Note: We intentionally do NOT call navigate() here.
      // Changing the URL would cause React Router to re-render the underlying
      // route, which resets scroll position and reloads page components.
      // The drawer is a pure overlay that preserves the page state.
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Navigate to a TV show's details page.
   */
  const navigateToTVShow = useCallback((options: NavigateToTVShowOptions) => {
    const { tvShow, context = 'home', fromSearchDrawer = false } = options;

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/tv/${tvShow.id}`, {
        state: {
          tvShow,
          from: location.pathname,
          context,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('tvshow', tvShow.id),
        type: 'tvshow',
        contentId: tvShow.id,
        data: tvShow,
        title: tvShow.name,
      };

      if (drawerState.isOpen) {
        navigateForward(entry);
      } else {
        // Open new drawer - don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, fromSearchDrawer);
      }
      // Note: We intentionally do NOT call navigate() here.
      // The drawer is a pure overlay that preserves the page state.
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Navigate to a season's details page.
   * Note: Seasons are typically navigated to from within a TV show,
   * so this will usually be a forward navigation in an open drawer.
   */
  const navigateToSeason = useCallback((options: NavigateToSeasonOptions) => {
    const { tvShowId, seasonNumber, tvShow, season } = options;

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/tv/${tvShowId}/season/${seasonNumber}`, {
        state: {
          tvShow,
          season,
          from: location.pathname,
          fromSeason: true,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('season', tvShowId, seasonNumber),
        type: 'season',
        contentId: tvShowId,
        seasonNumber,
        data: tvShow || null,
        title: tvShow?.name ? `${tvShow.name} \u00B7 Season ${seasonNumber}` : `Season ${seasonNumber}`,
      };

      if (drawerState.isOpen) {
        navigateForward(entry);
      } else {
        // Unusual to open drawer directly to a season, but handle it
        // Don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, false);
      }
      // Note: We intentionally do NOT call navigate() here.
      // The drawer is a pure overlay that preserves the page state.
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Navigate to an episode's details page.
   */
  const navigateToEpisode = useCallback((options: NavigateToEpisodeOptions) => {
    const { tvShowId, seasonNumber, episodeNumber, tvShow, episodeTitle } = options;

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/tv/${tvShowId}/season/${seasonNumber}/episode/${episodeNumber}`, {
        state: {
          tvShow,
          from: location.pathname,
          fromEpisode: true,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('episode', tvShowId, seasonNumber, episodeNumber),
        type: 'episode',
        contentId: tvShowId,
        seasonNumber,
        episodeNumber,
        data: tvShow || null,
        title: tvShow?.name ? `${tvShow.name} \u00B7 S${seasonNumber}E${episodeNumber}` : (episodeTitle || `Episode ${episodeNumber}`),
      };

      if (drawerState.isOpen) {
        navigateForward(entry);
      } else {
        // Open new drawer - don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, false);
      }
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Navigate to a curated list's details page.
   * Desktop: Full page navigation
   * Mobile/Tablet: Opens in drawer
   */
  const navigateToList = useCallback((options: NavigateToListOptions) => {
    const { list, context = 'home', fromSearchDrawer = false } = options;

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/list/${list.id}`, {
        state: {
          list,
          from: location.pathname,
          context,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('list', list.id),
        type: 'list',
        contentId: list.id,
        data: list,
        title: list.name,
      };

      if (drawerState.isOpen) {
        navigateForward(entry);
      } else {
        // Open new drawer - don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, fromSearchDrawer);
      }
      // Note: We intentionally do NOT call navigate() here.
      // The drawer is a pure overlay that preserves the page state.
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Navigate to a person's details page.
   * Desktop: Full page navigation
   * Mobile/Tablet: Opens in drawer
   */
  const navigateToPerson = useCallback((options: NavigateToPersonOptions) => {
    const { person, context = 'home', fromSearchDrawer = false } = options;

    // Generate URL-friendly slug from person name
    const slug = person.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    if (isDesktop) {
      // Desktop: Full page navigation
      const currentState = location.state as { origin?: string } | null;
      navigate(`/person/${person.id}/${slug}`, {
        state: {
          person,
          from: location.pathname,
          context,
          origin: currentState?.origin || location.pathname,
        },
      });
    } else {
      // Mobile/Tablet: Drawer navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('person', person.id),
        type: 'person',
        contentId: person.id,
        data: null, // Will be loaded by the person details component
        title: person.name,
      };

      if (drawerState.isOpen) {
        navigateForward(entry);
      } else {
        // Open new drawer - don't change URL to preserve underlying page state
        openDrawer(entry, location.pathname, fromSearchDrawer);
      }
      // Note: We intentionally do NOT call navigate() here.
      // The drawer is a pure overlay that preserves the page state.
    }
  }, [isDesktop, navigate, location.pathname, drawerState.isOpen, openDrawer, navigateForward]);

  /**
   * Generic navigation that determines type from the content.
   * Useful for mixed content lists.
   */
  const navigateToContent = useCallback((
    content: Movie | TVShow,
    context: NavigationContext = 'home',
    fromSearchDrawer = false
  ) => {
    // Determine type by checking for movie-specific or TV-specific properties
    if ('title' in content && !('name' in content)) {
      navigateToMovie({ movie: content as Movie, context, fromSearchDrawer });
    } else if ('name' in content) {
      navigateToTVShow({ tvShow: content as TVShow, context, fromSearchDrawer });
    }
  }, [navigateToMovie, navigateToTVShow]);

  return {
    navigateToMovie,
    navigateToTVShow,
    navigateToSeason,
    navigateToEpisode,
    navigateToList,
    navigateToPerson,
    navigateToContent,
    isDesktop,
    isDrawerOpen: drawerState.isOpen,
  };
};
