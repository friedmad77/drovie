import React, { useRef, useEffect, useState, useLayoutEffect } from 'react';
import { useDetailsDrawer, DrawerNavigationEntry, createEntryId, SlideDirection } from '../../contexts/DetailsDrawerContext';
import { Movie, TVShow, CuratedList, PersonDetails } from '../../types';
import { Loader2 } from '../ui/icons';
import { MovieDetailsContent } from '../../../features/movies/components/MovieDetailsContent';
import { TVShowDetailsContent } from '../../../features/tv-shows/components/TVShowDetailsContent';
import { SeasonDetailsContent } from '../../../features/tv-shows/components/SeasonDetailsContent';
import { EpisodeDetailsContent } from '../../../features/tv-shows/components/EpisodeDetailsContent';
import { ListDetailsContent } from '../../../features/search/components/ListDetailsContent';
import { PersonDetailsContent } from '../../../features/person/components/PersonDetailsContent';

interface DrawerNavigationStackProps {
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  onScrollChange?: (scrollTop: number) => void;
  onSubtitleChange?: (subtitle: string | null) => void;
}

/**
 * DrawerNavigationStack - Manages content sliding animations within the drawer.
 *
 * Renders the current content from the navigation stack with slide transitions:
 * - Forward navigation: New content slides in from right
 * - Back navigation: Previous content slides in from left
 *
 * Uses CSS transitions for smooth 60fps animations.
 */
export const DrawerNavigationStack: React.FC<DrawerNavigationStackProps> = ({
  scrollContainerRef,
  onScrollChange,
  onSubtitleChange,
}) => {
  const { state, setAnimating, navigateForward, navigateBack } = useDetailsDrawer();
  const { navigationStack, currentIndex, slideDirection } = state;
  // Note: Safe area padding is handled by content components or intentionally omitted
  // when using fixed positioning that extends to viewport edges

  // Track previous index for animation
  const prevIndexRef = useRef(currentIndex);

  // Animation phases:
  // 'idle' - no transition happening
  // 'setup' - position elements at starting positions (no transition)
  // 'animating' - animate to final positions
  const [animationPhase, setAnimationPhase] = useState<'idle' | 'setup' | 'animating'>('idle');
  const [activeSlideDirection, setActiveSlideDirection] = useState<SlideDirection>('none');

  // Handle scroll events for title banner
  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer || !onScrollChange) return;

    const handleScroll = () => {
      onScrollChange(scrollContainer.scrollTop);
    };

    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => scrollContainer.removeEventListener('scroll', handleScroll);
  }, [scrollContainerRef, onScrollChange]);

  // Detect index changes and trigger two-phase transition
  useLayoutEffect(() => {
    if (prevIndexRef.current !== currentIndex && navigationStack.length > 0) {
      // Phase 1: Setup - position elements at starting positions (no transition)
      setActiveSlideDirection(slideDirection);
      setAnimationPhase('setup');

      // Reset scroll position for new content
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }

      // Reset title banner opacity
      onScrollChange?.(0);
    }
  }, [currentIndex, navigationStack.length, slideDirection, scrollContainerRef, onScrollChange]);

  // Phase 2: After setup, trigger animation
  useEffect(() => {
    if (animationPhase === 'setup') {
      // Use double RAF to ensure browser has painted the initial positions
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setAnimationPhase('animating');
        });
      });
    }
  }, [animationPhase]);

  // Phase 3: Clean up after animation completes
  useEffect(() => {
    if (animationPhase === 'animating') {
      const timer = setTimeout(() => {
        setAnimationPhase('idle');
        setActiveSlideDirection('none');
        setAnimating(false);
        prevIndexRef.current = currentIndex;
      }, 300);

      return () => clearTimeout(timer);
    }
  }, [animationPhase, currentIndex, setAnimating]);

  // Calculate transform for each entry based on animation phase and direction
  const getEntryTransform = (index: number): string => {
    const isEntering = index === currentIndex;
    const isExiting = index === prevIndexRef.current && index !== currentIndex;
    const isForward = activeSlideDirection === 'right';
    const isBack = activeSlideDirection === 'left';

    if (animationPhase === 'setup') {
      // Position at starting locations (before animation)
      if (isEntering) {
        // New content starts offscreen
        return isForward ? 'translateX(100%)' : isBack ? 'translateX(-100%)' : 'translateX(0)';
      }
      if (isExiting) {
        // Exiting content starts in view
        return 'translateX(0)';
      }
    }

    if (animationPhase === 'animating') {
      // Animate to final positions
      if (isEntering) {
        // New content slides into view
        return 'translateX(0)';
      }
      if (isExiting) {
        // Exiting content slides out
        return isForward ? 'translateX(-100%)' : isBack ? 'translateX(100%)' : 'translateX(0)';
      }
    }

    // Idle state - only current is visible at center
    if (index === currentIndex) {
      return 'translateX(0)';
    }
    return index < currentIndex ? 'translateX(-100%)' : 'translateX(100%)';
  };

  // Determine which entries to render (current and previous during animation)
  const getVisibleEntries = (): { entry: DrawerNavigationEntry; index: number }[] => {
    const visible: { entry: DrawerNavigationEntry; index: number }[] = [];

    // Always render current
    if (navigationStack[currentIndex]) {
      visible.push({ entry: navigationStack[currentIndex], index: currentIndex });
    }

    // During animation, also render the entry we're transitioning from
    if (animationPhase !== 'idle') {
      const prevIndex = prevIndexRef.current;
      if (prevIndex !== currentIndex && navigationStack[prevIndex]) {
        visible.push({ entry: navigationStack[prevIndex], index: prevIndex });
      }
    }

    return visible;
  };

  // Handle navigation within the drawer (for related movies, actor movies, seasons, episodes, lists, persons, etc.)
  const handleDrawerNavigate = (
    type: 'movie' | 'tvshow' | 'season' | 'list' | 'person' | 'episode',
    id: number,
    data?: Movie | TVShow | CuratedList | PersonDetails,
    seasonNumber?: number,
    episodeNumber?: number
  ) => {
    if (type === 'episode' && seasonNumber !== undefined && episodeNumber !== undefined) {
      // Episode navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('episode', id, seasonNumber, episodeNumber),
        type: 'episode',
        contentId: id, // TV show ID
        seasonNumber,
        episodeNumber,
        data: data || null,
        title: (data as TVShow)?.name ? `${(data as TVShow).name} \u00B7 S${seasonNumber}E${episodeNumber}` : `S${seasonNumber}E${episodeNumber}`,
      };
      navigateForward(entry);
    } else if (type === 'season' && seasonNumber !== undefined) {
      // Season navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('season', id, seasonNumber),
        type: 'season',
        contentId: id, // TV show ID
        seasonNumber,
        data: data || null,
        title: (data as TVShow)?.name ? `${(data as TVShow).name} \u00B7 Season ${seasonNumber}` : `Season ${seasonNumber}`,
      };
      navigateForward(entry);
    } else if (type === 'list') {
      // List navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('list', id),
        type: 'list',
        contentId: id,
        data: data || null,
        title: (data as CuratedList)?.name || `List ${id}`,
      };
      navigateForward(entry);
    } else if (type === 'person') {
      // Person navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId('person', id),
        type: 'person',
        contentId: id,
        data: data || null,
        title: (data as PersonDetails)?.name || `Person ${id}`,
      };
      navigateForward(entry);
    } else {
      // Movie or TV show navigation
      const entry: DrawerNavigationEntry = {
        id: createEntryId(type === 'movie' ? 'movie' : 'tvshow', id),
        type: type === 'movie' ? 'movie' : 'tvshow',
        contentId: id,
        data: data || null,
        title: type === 'movie' ? (data as Movie)?.title || `Movie ${id}` : (data as TVShow)?.name || `TV Show ${id}`,
      };
      navigateForward(entry);
    }
  };

  const renderContent = (entry: DrawerNavigationEntry) => {
    switch (entry.type) {
      case 'movie':
        return (
          <MovieDetailsContent
            movieId={entry.contentId}
            initialMovie={entry.data as Movie | undefined}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
          />
        );
      case 'tvshow':
        return (
          <TVShowDetailsContent
            tvShowId={entry.contentId}
            initialTVShow={entry.data as TVShow | undefined}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
          />
        );
      case 'season':
        return (
          <SeasonDetailsContent
            tvShowId={entry.contentId}
            seasonNumber={entry.seasonNumber || 1}
            tvShowName={(entry.data as TVShow)?.name}
            initialTVShow={entry.data as TVShow | undefined}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
          />
        );
      case 'episode':
        return (
          <EpisodeDetailsContent
            tvShowId={entry.contentId}
            seasonNumber={entry.seasonNumber || 1}
            episodeNumber={entry.episodeNumber || 1}
            tvShowName={(entry.data as TVShow)?.name}
            initialTVShow={entry.data as TVShow | undefined}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
          />
        );
      case 'list':
        return (
          <ListDetailsContent
            listId={entry.contentId}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
          />
        );
      case 'person':
        return (
          <PersonDetailsContent
            personId={entry.contentId}
            initialPerson={entry.data as Partial<PersonDetails> | undefined}
            isInDrawer={true}
            scrollContainerRef={scrollContainerRef}
            onBack={navigateBack}
            onNavigate={handleDrawerNavigate}
            onSubtitleChange={onSubtitleChange}
          />
        );
      default:
        return (
          <div className="flex items-center justify-center h-full text-white">
            Unknown content type
          </div>
        );
    }
  };

  const visibleEntries = getVisibleEntries();

  if (visibleEntries.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-plex-orange animate-spin" />
      </div>
    );
  }

  return (
    <div className="absolute inset-0" style={{ overflow: 'hidden' }}>
      {visibleEntries.map(({ entry, index }) => (
        <div
          key={entry.id}
          ref={index === currentIndex ? scrollContainerRef : undefined}
          className={`
            absolute inset-0 overflow-y-scroll overflow-x-hidden bg-plex-dark
            ${animationPhase === 'animating' ? 'transition-transform duration-300 ease-out' : ''}
            ${animationPhase === 'idle' && index !== currentIndex ? 'invisible' : ''}
          `}
          style={{
            transform: getEntryTransform(index),
            // iOS scroll properties
            WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain',
            touchAction: 'pan-y',
          }}
        >
          {renderContent(entry)}
        </div>
      ))}
    </div>
  );
};

DrawerNavigationStack.displayName = 'DrawerNavigationStack';
