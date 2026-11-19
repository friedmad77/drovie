import React, { useState, useEffect, useCallback, useRef } from 'react';
import { hasInAppHistory, restoreScrollState } from '../../../shared/utils/navigationHistory';
import { HeroQualityBadges } from '../../../shared/components/detail-hero/HeroQualityBadges';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { ArrowLeft, TMDBIcon, Home, Clock, X, Building2, ChevronDown } from '../../../shared/components/ui/icons';
import { createPortal } from 'react-dom';
import { TrailerIcon } from '../../../shared/components/ui/TrailerIcon';
import { TrailerModal } from '../../../shared/components/modals/TrailerModal';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { useAuth } from '../../authentication/AuthContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { EpisodeList } from '../components/EpisodeList';
import { ZoomablePoster } from '../../../shared/components/ui/ZoomablePoster';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { Season, Episode, TVShow, Network } from '../../../shared/types';
import { ExternalLinksSplitButton } from '../../../shared/components/ui/ExternalLinksSplitButton';
import { getSeasonStatus, getSeasonStatusStyles, calculateSingleSeasonAvailability } from '../../../shared/utils/seasonUtils';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { PlexAvailabilityBadge } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { List } from '../../../shared/components/ui/icons';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { useHeaderHeight } from '../../../shared/hooks/useHeaderHeight';
import { useDetailsDrawer } from '../../../shared/contexts/DetailsDrawerContext';
import { NextEpisodeButton } from '../components/NextEpisodeButton';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { useExplicitMark } from '../../personalization/hooks/useExplicitMark';
import { DetailTasteButtons } from '../../personalization/components/DetailTasteButtons';
import { DetailHero, DetailHeroSkeleton, HeroCredits, DetailLinks, HeroButton } from '../../../shared/components/detail-hero';

/** Hero layout: keep a gap between the content and the side nav and window edge. */
const HERO_CONTENT_WIDTH = 'mx-auto w-[calc(100%-3rem)] max-w-[1680px] xl:w-[calc(100%-4rem)]';
import { ExtrasSection } from '../../../shared/components/layout/ExtrasSection';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useOpenSearch } from '../../search/unified/DesktopSearchContext';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';
import { ReadyBadge } from '../../../shared/components/ui/ReadyBadge';
import { useShowReadySources } from '../contexts/DownloadingEpisodesContext';
import { requestFailureMessage } from '../../../shared/utils/requestFailureMessage';
import { seasonRequestLabel, isSeasonFullyOnPlex } from '../utils/seasonRequestLabel';

interface LocationState {
  tvShowName?: string;
  seasonNumber?: number;
  fromTVShow?: boolean;
  from?: string;
  origin?: string;
}

export const SeasonDetailsPage: React.FC = () => {
  const { tvShowId, seasonNumber } = useParams<{ tvShowId: string; seasonNumber: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState;
  const { addBreadcrumb } = useBreadcrumbs();

  // Origin-based navigation: detect if we're at the root of a details chain
  const isAtDetailsRoot = !state?.origin;
  const { user } = useAuth();
  const { addTVShowRequestWithAvailability, isEpisodeRequested, loading: tvRequestsLoading } = useTVShowRequests();
  const getShowReadySources = useShowReadySources();
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();

  // Taste signals for the parent show — liking a season marks the whole series.
  const parsedShowId = tvShowId ? Number(tvShowId) : NaN;
  const explicitMark = useExplicitMark(Number.isFinite(parsedShowId) ? parsedShowId : undefined, 'tv');
  
  // Core state
  const [season, setSeason] = useState<Season | null>(null);
  const [tvShow, setTVShow] = useState<TVShow | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Selection state
  const [selectedEpisodes, setSelectedEpisodes] = useState<number[]>([]);
  const [isRequestLoading, setIsRequestLoading] = useState(false);
  const [isReadyToRequest, setIsReadyToRequest] = useState(false);
  
  // Visual state for backdrop effect and parallax
  // Start as loaded if coming from TV show page (same backdrop image)
  const [backdropLoaded, setBackdropLoaded] = useState(!!state?.fromTVShow);
  const [scrollY, setScrollY] = useState(0);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);

  // Trailer modal state
  const [showTrailerModal, setShowTrailerModal] = useState(false);

  // Next Episode player modal state
  const [isNextEpisodePlayerOpen, setIsNextEpisodePlayerOpen] = useState(false);
  const [nextEpisodeRatingKey, setNextEpisodeRatingKey] = useState<string | null>(null);
  const [nextEpisodeTitle, setNextEpisodeTitle] = useState<string>('');

  // Season selector drawer/dropdown state
  const [isSeasonSelectorOpen, setIsSeasonSelectorOpen] = useState(false);
  const [isSeasonDrawerAnimating, setIsSeasonDrawerAnimating] = useState(false);
  const [seasonDropdownPosition, setSeasonDropdownPosition] = useState({ top: 0, left: 0 });
  const seasonSelectorButtonRef = useRef<HTMLButtonElement>(null);
  const seasonSelectorMenuRef = useRef<HTMLDivElement>(null);

  // Viewport detection for mobile/tablet UX
  const { isMobile, isTablet, isDesktop } = useViewportDetection();
  const { fixedWithRightStyle } = useSidebarLayout();
  const isSmallOrMedium = isMobile || isTablet;
  // Desktop gets the full-width hero header (the show's backdrop and trailer);
  // phones keep the square-image layout.
  const heroEnabled = !isSmallOrMedium;
  const { navigateToPerson } = useDetailsNavigation();
  const openSearch = useOpenSearch();
  const headerHeight = useHeaderHeight();
  const { state: drawerState } = useDetailsDrawer();

  // On mobile/tablet, if the drawer is open, it handles the display
  // so the page should not render (prevents duplicate content)
  const isDrawerHandlingDisplay = !isDesktop && drawerState.isOpen;

  // Mobile title banner opacity (tracks when poster scrolls out of view)
  const [mobileTitleBannerOpacity, setMobileTitleBannerOpacity] = useState(0);

  // BackgroundSquare/ClearLogo state for mobile UX
  const [backgroundSquareLoaded, setBackgroundSquareLoaded] = useState(false);
  const [clearLogoLoaded, setClearLogoLoaded] = useState(false);
  const [clearLogoLoadError, setClearLogoLoadError] = useState(false);
  const [parallaxScrollY, setParallaxScrollY] = useState(0);
  const backgroundSquareRef = useRef<HTMLDivElement>(null);
  const clearLogoContainerRef = useRef<HTMLDivElement>(null);
  const backgroundSquareImgRef = useRef<HTMLImageElement>(null);
  const clearLogoImgRef = useRef<HTMLImageElement>(null);

  // Computed backgroundSquare value from TV show
  const bgSquare = tvShow?.backgroundSquare?.trim() || null;

  // Drag-to-dismiss state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const [dragCurrentY, setDragCurrentY] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragCurrentYRef = useRef<number | null>(null);

  const extractYear = (dateString?: string): string | undefined => {
    if (!dateString) return undefined;
    try {
      const yearMatch = dateString.match(/^(\d{4})-/);
      if (yearMatch) {
        return yearMatch[1];
      }
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return undefined;
      return date.getFullYear().toString();
    } catch {
      return undefined;
    }
  };

  const formatYear = (dateString?: string) => {
    const year = extractYear(dateString);
    return year || 'TBA';
  };

  // Play handler for NextEpisodeButton
  const handlePlayNextEpisode = useCallback((ratingKey: string, _resumeOffset?: number, episodeTitle?: string) => {
    setNextEpisodeRatingKey(ratingKey);
    setNextEpisodeTitle(episodeTitle || '');
    setIsNextEpisodePlayerOpen(true);
  }, []);

  const handleNextEpisodePlayerClose = useCallback(() => {
    setIsNextEpisodePlayerOpen(false);
    setNextEpisodeRatingKey(null);
    setNextEpisodeTitle('');
    // Trigger refresh to update next episode - use existing refetch mechanism if available
    // The page likely already has a way to refresh season data
  }, []);

  // Season selector drawer open/close handlers
  const openSeasonDrawer = () => {
    setIsSeasonSelectorOpen(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsSeasonDrawerAnimating(true);
      });
    });
  };

  const closeSeasonDrawer = () => {
    setIsSeasonDrawerAnimating(false);
    setTimeout(() => {
      setIsSeasonSelectorOpen(false);
    }, 300);
  };

  const calculateSeasonDropdownPosition = () => {
    if (seasonSelectorButtonRef.current) {
      const rect = seasonSelectorButtonRef.current.getBoundingClientRect();
      const dropdownWidth = 280; // w-70 = 17.5rem = 280px
      setSeasonDropdownPosition({
        top: rect.bottom + 8,
        left: rect.left + (rect.width / 2) - (dropdownWidth / 2) // Center under button
      });
    }
  };

  const toggleSeasonSelector = () => {
    if (isSmallOrMedium) {
      if (isSeasonSelectorOpen) {
        closeSeasonDrawer();
      } else {
        openSeasonDrawer();
      }
    } else {
      if (!isSeasonSelectorOpen) {
        calculateSeasonDropdownPosition();
      }
      setIsSeasonSelectorOpen(!isSeasonSelectorOpen);
    }
  };

  const handleSeasonSelect = (selectedSeasonNumber: number) => {
    if (isSmallOrMedium) {
      closeSeasonDrawer();
    } else {
      setIsSeasonSelectorOpen(false);
    }
    // Navigate to the selected season
    navigate(`/tv/${tvShowId}/season/${selectedSeasonNumber}`, {
      state: { tvShowName: tvShow?.name, fromTVShow: true, origin: state?.origin }
    });
  };

  const handleGoToShow = () => {
    if (isSmallOrMedium) {
      closeSeasonDrawer();
    } else {
      setIsSeasonSelectorOpen(false);
    }
    navigate(`/tv/${tvShowId}`, {
      state: { tvShowName: tvShow?.name, origin: state?.origin }
    });
  };

  // Close season selector when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        seasonSelectorMenuRef.current &&
        !seasonSelectorMenuRef.current.contains(event.target as Node) &&
        seasonSelectorButtonRef.current &&
        !seasonSelectorButtonRef.current.contains(event.target as Node)
      ) {
        if (isSmallOrMedium) {
          closeSeasonDrawer();
        } else {
          setIsSeasonSelectorOpen(false);
        }
      }
    };

    const handleScroll = () => {
      if (!isSmallOrMedium && isSeasonSelectorOpen) {
        setIsSeasonSelectorOpen(false);
      }
    };

    if (isSeasonSelectorOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      if (!isSmallOrMedium) {
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleScroll);
      }

      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('resize', handleScroll);
      };
    }
  }, [isSeasonSelectorOpen, isSmallOrMedium]);

  // Reset image loaded states when TV show changes
  // Also check if images are already cached/complete to handle race conditions
  useEffect(() => {
    setClearLogoLoadError(false);
    setBackgroundSquareLoaded(false);
    setClearLogoLoaded(false);

    // Use requestAnimationFrame to check after browser has had a chance to load cached images
    // This handles the race condition where cached images load before React state updates
    requestAnimationFrame(() => {
      // Check if background square image is already loaded (cached)
      if (backgroundSquareImgRef.current?.complete && backgroundSquareImgRef.current?.naturalHeight > 0) {
        setBackgroundSquareLoaded(true);
      }
      // Check if clear logo is already loaded (cached)
      if (clearLogoImgRef.current?.complete && clearLogoImgRef.current?.naturalHeight > 0) {
        setClearLogoLoaded(true);
      }
    });
  }, [bgSquare, tvShow?.clearLogo, tvShow?.id]);

  // Scroll listener for the scrollable container (mobile/tablet)
  // Handles parallax effect and title banner opacity
  useEffect(() => {
    if (!isSmallOrMedium || !backgroundSquareRef.current) {
      return;
    }

    const scrollContainer = backgroundSquareRef.current;

    const handleContainerScroll = () => {
      const currentScrollY = scrollContainer.scrollTop;

      // Parallax effect: image moves at 0.5x scroll speed
      if (bgSquare) {
        const parallaxOffset = currentScrollY * 0.5;
        setParallaxScrollY(parallaxOffset);
      }

      // Calculate title banner opacity based on clearLogo or poster position
      if (bgSquare && clearLogoContainerRef.current) {
        // When backgroundSquare exists, track the clearLogo position
        const containerTop = scrollContainer.getBoundingClientRect().top;
        const logoRect = clearLogoContainerRef.current.getBoundingClientRect();
        const logoTopRelativeToContainer = logoRect.top - containerTop;

        // Start fading in when logo is 50px from top, fully visible when logo is at -30px
        const fadeStartPoint = 50;
        const fadeEndPoint = -30;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (logoTopRelativeToContainer <= fadeStartPoint) {
          const progress = (fadeStartPoint - logoTopRelativeToContainer) / fadeRange;
          const newOpacity = Math.min(1, Math.max(0, progress));
          setMobileTitleBannerOpacity(newOpacity);
        } else {
          setMobileTitleBannerOpacity(0);
        }
      } else if (posterRef.current) {
        // When no backgroundSquare, track the poster position
        const posterRect = posterRef.current.getBoundingClientRect();
        const headerHeight = 128;

        const fadeStartPoint = headerHeight + 100;
        const fadeEndPoint = headerHeight - 30;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (posterRect.top <= fadeStartPoint) {
          const progress = (fadeStartPoint - posterRect.top) / fadeRange;
          const newOpacity = Math.min(1, Math.max(0, progress));
          setMobileTitleBannerOpacity(newOpacity);
        } else {
          setMobileTitleBannerOpacity(0);
        }
      }
    };

    scrollContainer.addEventListener('scroll', handleContainerScroll, { passive: true });
    handleContainerScroll(); // Initial calculation

    return () => {
      scrollContainer.removeEventListener('scroll', handleContainerScroll);
    };
  }, [isSmallOrMedium, bgSquare]);


  // Load season data
  useEffect(() => {
    const loadSeasonData = async () => {
      if (!tvShowId || !seasonNumber) return;

      try {
        setLoading(true);
        setError(null);

        // Fetch both season data and TV show data for backdrop
        // Don't invalidate cache on every load - let hierarchical cache TTL handle freshness
        const [seasonData, tvShowData] = await Promise.all([
          apiClient.getTVShowSeason(parseInt(tvShowId), parseInt(seasonNumber)),
          apiClient.enrichTVShow(parseInt(tvShowId))
        ]);
        setSeason(seasonData);
        setTVShow(tvShowData);
        setEpisodes(seasonData.episodes || []);
        
        // Set breadcrumbs
        const showName = state?.tvShowName || tvShowData.name || 'TV Show';
        const seasonName = parseInt(seasonNumber) === 0 ? 'Specials' : `Season ${seasonNumber}`;

        // Only add TV show breadcrumb if we came from the show page
        if (state?.fromTVShow) {
          addBreadcrumb({
            id: `tv-${tvShowId}`,
            name: showName,
            path: `/tv/${tvShowId}`,
            state: { tvShowName: showName }
          });
        }

        // Add season breadcrumb
        addBreadcrumb({
          id: `season-${tvShowId}-${seasonNumber}`,
          name: seasonName,
          path: `/tv/${tvShowId}/season/${seasonNumber}`,
          state: { tvShowName: showName, seasonNumber: parseInt(seasonNumber) }
        });
        
      } catch (err) {
        console.error('Error loading season data:', err);
        setError('Failed to load season details');
      } finally {
        setLoading(false);
      }
    };

    loadSeasonData();

    // Poll for updates every 2 minutes to detect Plex availability changes
    // Hierarchical cache will serve cached data, reducing Plex API calls
    const pollInterval = setInterval(() => {
      loadSeasonData();
    }, 120000); // 2 minutes

    return () => clearInterval(pollInterval);
  }, [tvShowId, seasonNumber, state?.tvShowName, addBreadcrumb]);

  // Handle scroll for parallax effects and mobile title banner
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;
          setScrollY(currentScrollY);


          // Show sticky banner when scrolled past 50% of poster height (desktop only)
          if (posterRef.current) {
            const posterRect = posterRef.current.getBoundingClientRect();
            const posterHeight = posterRect.height;

            // Calculate the midpoint of the poster relative to the viewport
            // posterRect.top = distance from top of viewport to top of poster
            // posterRect.top + (posterHeight / 2) = distance to midpoint of poster
            // When midpoint scrolls above the header bottom, show sticky banner
            const posterMidpoint = posterRect.top + (posterHeight / 2);
            const scrolledPastHalfPoster = posterMidpoint < headerHeight;
            setShowStickyBanner(scrolledPastHalfPoster);
          }

          // Calculate mobile title banner opacity
          // Use clearLogo position when backgroundSquare is present, otherwise use poster
          if (isSmallOrMedium && bgSquare && clearLogoContainerRef.current) {
            // When backgroundSquare is shown, track the clearLogo position
            const logoRect = clearLogoContainerRef.current.getBoundingClientRect();

            // Start fading in when logo approaches header, fully visible when logo is behind header
            const fadeStartPoint = headerHeight + 100;
            const fadeEndPoint = headerHeight - 30;
            const fadeRange = fadeStartPoint - fadeEndPoint;

            if (logoRect.top <= fadeStartPoint) {
              const progress = (fadeStartPoint - logoRect.top) / fadeRange;
              const newOpacity = Math.min(1, Math.max(0, progress));
              setMobileTitleBannerOpacity(newOpacity);
            } else {
              setMobileTitleBannerOpacity(0);
            }
          } else if (posterRef.current) {
            // Fallback: use poster position when no backgroundSquare
            const posterRect = posterRef.current.getBoundingClientRect();
            const fadeStartPoint = 100;
            const fadeEndPoint = 0;
            const fadeRange = fadeStartPoint - fadeEndPoint;

            if (posterRect.top <= fadeStartPoint) {
              const progress = (fadeStartPoint - posterRect.top) / fadeRange;
              const newOpacity = Math.min(1, Math.max(0, progress));
              setMobileTitleBannerOpacity(newOpacity);
            } else {
              setMobileTitleBannerOpacity(0);
            }
          }

          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll(); // Initial calculation
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isSmallOrMedium, bgSquare, headerHeight]);

  // Handle Escape key to trigger back button
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        handleGoBack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Setup touch event listeners with passive: false to allow preventDefault
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      // Check the scroll position of the inner scrollable container (mobile) or window (desktop)
      const scrollContainer = backgroundSquareRef.current;
      const scrollPosition = scrollContainer ? scrollContainer.scrollTop : window.scrollY;

      // Only enable drag when at the top of the content
      if (scrollPosition > 10) return; // Don't enable when user has scrolled down

      const touch = e.touches[0];
      dragStartYRef.current = touch.clientY;
      setDragStartY(touch.clientY);
      setIsDragging(true);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (dragStartYRef.current === null) return;

      const touch = e.touches[0];
      const currentY = touch.clientY;
      const diff = currentY - dragStartYRef.current;

      // Only allow dragging down, not up
      if (diff > 0) {
        dragCurrentYRef.current = currentY;
        setDragCurrentY(currentY);
        // Prevent default scrolling when dragging
        e.preventDefault();
      }
    };

    const handleTouchEnd = () => {
      if (dragStartYRef.current === null || dragCurrentYRef.current === null) {
        setIsDragging(false);
        setDragStartY(null);
        setDragCurrentY(null);
        dragStartYRef.current = null;
        dragCurrentYRef.current = null;
        return;
      }

      const dragDistance = dragCurrentYRef.current - dragStartYRef.current;
      const threshold = window.innerHeight * 0.25; // 25% of viewport height

      // If dragged past threshold, navigate immediately without resetting state
      if (dragDistance > threshold) {
        navigate('/');
        // Don't reset state - let navigation unmount the component
        return;
      }

      // Only reset drag state if not navigating (spring back)
      setIsDragging(false);
      setDragStartY(null);
      setDragCurrentY(null);
      dragStartYRef.current = null;
      dragCurrentYRef.current = null;
    };

    // Add event listeners with passive: false to allow preventDefault
    container.addEventListener('touchstart', handleTouchStart, { passive: false });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd);

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
    };
  }, [navigate, loading]); // Re-run when loading completes and container ref is available

  // Calculate drag offset
  const getDragTransform = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return { transform: 'translateY(0px)', transition: 'all 0.3s ease-out' };
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return { transform: 'translateY(0px)', transition: 'none' };

    // Apply a slight damping effect for smoother feel
    const dampedDiff = diff * 0.8;

    return {
      transform: `translateY(${dampedDiff}px)`,
      transition: 'none'
    };
  };

  // Calculate backdrop opacity based on drag distance
  const getBackdropOpacity = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return 1; // Full opacity when not dragging
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return 1; // Full opacity when dragging up

    // Fade out as user drags down
    // Slower fade - reaches full black at 50% of viewport height
    const threshold = window.innerHeight * 0.5;
    const opacity = Math.max(0, 1 - (diff / threshold));

    return opacity;
  };

  // Calculate backdrop scale (zoom) based on drag distance
  const getBackdropScale = () => {
    if (!isDragging || dragStartY === null || dragCurrentY === null) {
      return 1; // No zoom when not dragging
    }

    const diff = dragCurrentY - dragStartY;
    if (diff <= 0) return 1; // No zoom when dragging up

    // Slowly zoom in as user drags down
    // Max scale of 1.15 (15% zoom) at 50% of viewport height
    const threshold = window.innerHeight * 0.5;
    const scale = 1 + Math.min(0.15, (diff / threshold) * 0.15);

    return scale;
  };

  const handleEpisodeSelect = useCallback((_seasonNum: number, episodeNumber: number, selected: boolean) => {
    setSelectedEpisodes(prev => {
      if (selected) {
        return [...prev, episodeNumber].sort((a, b) => a - b);
      } else {
        return prev.filter(ep => ep !== episodeNumber);
      }
    });
  }, []);

  const handleSelectAllEpisodes = useCallback(() => {
    if (!season || !tvShow || !episodes.length) return;
    
    // Compute available episodes (not on Plex and not already requested)
    const available = episodes.filter(ep => {
      const isRequested = isEpisodeRequested(parseInt(tvShowId!), season.season_number, ep.episode_number);
      return !ep.isAvailableOnPlex && !isRequested;
    });
    
    // Select all available episodes
    // isReadyToRequest will be set automatically by useEffect based on selectedEpisodes.length
    const allAvailable = available.map(ep => ep.episode_number);
    setSelectedEpisodes(allAvailable);
  }, [season, tvShow, episodes, tvShowId, isEpisodeRequested]);

  const handleRequestSeason = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!season || !tvShow) return;
    
    // If not ready to request, select all episodes first
    if (!isReadyToRequest) {
      handleSelectAllEpisodes();
      return;
    }
    
    if (selectedEpisodes.length === 0) return;
    
    // Initialize processing modal
    const episodeCount = selectedEpisodes.length;
    const seasonNum = season.season_number;
    const title = episodeCount === 1 
      ? `${tvShow.name} - S${seasonNum.toString().padStart(2, '0')}E${selectedEpisodes[0].toString().padStart(2, '0')}`
      : `${tvShow.name} - Season ${seasonNum} (${episodeCount} episodes)`;
    
    openProcessingModal(title, tvShow.poster_path || undefined, 'tv');
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating episode requests...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });

    setIsRequestLoading(true);
    try {
      // Create episode request mapping
      const requestedEpisodes = {
        [season.season_number]: selectedEpisodes
      };

      // Extract episode metadata (title and air date) from episodes array
      const episodeMetadata: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } } = {};
      episodeMetadata[season.season_number.toString()] = {};

      selectedEpisodes.forEach(episodeNum => {
        const episodeData = episodes.find(ep => ep.episode_number === episodeNum);
        if (episodeData) {
          episodeMetadata[season.season_number.toString()][episodeNum] = {
            title: episodeData.name || undefined,
            airDate: episodeData.air_date || undefined
          };
        }
      });

      // Update modal to show creating
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'processing' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ]
      });

      // Make the request - availability checking happens asynchronously in background
      await addTVShowRequestWithAvailability({
        tvShowId: parseInt(tvShowId!),
        tvshow: tvShow,
        requestedEpisodes,
        episodeMetadata,
        notes: undefined
      });

      // Request created, now check availability status
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'completed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
        ]
      });

      // Poll for availability data (backend is checking asynchronously)
      // Give it a few seconds to complete the checks
      await new Promise(resolve => setTimeout(resolve, 3000));

      // Fetch the episode requests to get availability data
      const episodeRequestsResponse = await apiClient.getTVEpisodeRequests();

      // Find the requests we just created
      const ourEpisodes = episodeRequestsResponse.filter(req =>
        req.tvshow.id === parseInt(tvShowId!) &&
        selectedEpisodes.includes(req.episodeNumber)
      );

      // Calculate aggregate availability for the modal
      const totalTorrents = ourEpisodes.reduce((sum, ep) => sum + (ep.torrent_count || 0), 0);
      const avgHealth = ourEpisodes.length > 0
        ? Math.round(ourEpisodes.reduce((sum, ep) => sum + (ep.torrent_health_score || 0), 0) / ourEpisodes.length)
        : 0;
      const bestQuality = ourEpisodes.reduce((best, ep) => {
        if (!ep.torrent_best_quality) return best;
        const qualities = ['2160p', '1080p', '720p', '480p'];
        const currentIdx = qualities.indexOf(best || '');
        const newIdx = qualities.indexOf(ep.torrent_best_quality);
        return newIdx < currentIdx ? ep.torrent_best_quality : best;
      }, '480p' as string | null);

      // Update modal with availability results
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'completed' as const },
          { id: 'availability', label: 'Torrent availability checked', status: 'completed' as const }
        ],
        torrentAvailability: totalTorrents > 0 ? {
          count: totalTorrents,
          healthScore: avgHealth,
          bestQuality: bestQuality,
          bestSeeders: Math.max(...ourEpisodes.map(ep => ep.torrent_best_seeders || 0))
        } : undefined,
        isComplete: true
      });

      // Stay on season details page - clear selected episodes for next request
      setSelectedEpisodes([]);
      setIsReadyToRequest(false);
      
    } catch (err) {
      console.error('Error requesting episodes:', err);
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'error', errorMessage: requestFailureMessage(err) },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    } finally {
      setIsRequestLoading(false);
    }
  };

  // Back arrow button - go back one level in browser history
  const handleGoBack = () => {
    navigate(-1);
  };

  // Update ready state when selected episodes change
  // This must be before early returns to follow Rules of Hooks
  // Button shows "Request # Episodes" if any episodes are selected, "Select All Episodes" if none
  useEffect(() => {
    setIsReadyToRequest(selectedEpisodes.length > 0);
  }, [selectedEpisodes]);

  // X button - go to origin page (where user entered the details chain) or homepage
  const handleCloseButton = () => {
    const destination = state?.origin || '/';
    navigate(destination, { state: restoreScrollState });
  };

  // When drawer is open on mobile/tablet, it handles the display
  // Return null to prevent duplicate content rendering behind the drawer
  if (isDrawerHandlingDisplay) {
    return null;
  }

  if (loading) {
    if (heroEnabled) return <DetailHeroSkeleton />;
    return (
      <div className="min-h-screen bg-plex-black text-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
          <div className="flex items-center justify-center min-h-[400px]">
            <div className="animate-spin w-8 h-8 border-2 border-plex-orange border-t-transparent rounded-full"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !season) {
    return (
      <div className="min-h-screen bg-plex-black text-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white mb-4">Season Not Found</h1>
            <p className="text-gray-400 mb-6">{error || 'This season could not be found.'}</p>
            <Button onClick={handleGoBack} variant="secondary">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Show
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const seasonDisplayName = season.season_number === 0 ? 'Specials' : season.name;
  const availableEpisodes = episodes.filter(ep => {
    const isRequested = isEpisodeRequested(parseInt(tvShowId!), season.season_number, ep.episode_number);
    return !ep.isAvailableOnPlex && !isRequested;
  });
  const requestedEpisodes = episodes.filter(ep => {
    const isRequested = isEpisodeRequested(parseInt(tvShowId!), season.season_number, ep.episode_number);
    return !ep.isAvailableOnPlex && isRequested;
  });
  
  // Check if any episodes in this season are requested
  const hasRequestedEpisodes = requestedEpisodes.length > 0;
  // Wanted episodes here with a source: the same Ready pill as the cards (PLX-356).
  const seasonReady = hasRequestedEpisodes ? getShowReadySources(parseInt(tvShowId!), season.season_number) : null;
  // Nothing to request once the whole season is on Plex: the request button is hidden.
  const seasonFullyOnPlex = isSeasonFullyOnPlex(episodes);
  const backdropUrl = tvShow?.backdrop_path ? `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}` : null;
  // Seasons have no backdrop of their own, so the hero uses the show's, at full size.
  const heroBackdropUrl = tvShow?.backdrop_path
    ? (tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/original${tvShow.backdrop_path}`)
    : null;
  const heroMetadata: React.ReactNode[] = [];
  heroMetadata.push(<span key="type">{seasonDisplayName}</span>);
  const heroEpisodeCount = season.episode_count || episodes.length;
  if (tvShow?.content_rating) {
    heroMetadata.push(
      <span key="rating" className="rounded border border-white/40 px-1.5 py-px text-[11px] font-bold leading-tight text-white/90">
        {tvShow.content_rating}
      </span>
    );
  }
  
  // Calculate season availability
  const seasonAvailabilityState = calculateSingleSeasonAvailability(season, episodes);
  const availabilityData = seasonAvailabilityState !== 'unavailable' ? {
    status: seasonAvailabilityState as 'full' | 'partial' | 'loading',
    availableCount: episodes.filter(ep => ep.isAvailableOnPlex === true).length,
    totalCount: episodes.length
  } : undefined;

  const seasonBadges = (
    <>
      <span className={`px-2 py-1 rounded text-xs font-medium ${getSeasonStatusStyles(getSeasonStatus(season))}`}>
        {getSeasonStatus(season)}
      </span>

      {availabilityData && (
        <span className="hidden lg:inline-flex">
          <PlexAvailabilityBadge
            availability={availabilityData}
            className="!py-1 !font-medium"
          />
        </span>
      )}

      {seasonReady ? (
        <ReadyBadge count={seasonReady.count} healthScore={seasonReady.healthScore} className="py-1" />
      ) : hasRequestedEpisodes && (
        <div className="flex items-center space-x-1 px-2 py-1 rounded shadow-lg bg-yellow-900/50 border border-yellow-600 text-yellow-300 text-xs font-medium">
          <Clock className="h-2.5 w-2.5" />
          <span>{REQUEST_STATUS_LABELS.wanted}</span>
        </div>
      )}
    </>
  );

  // Desktop hero: one round back button in its top left. It goes back through
  // history (so Home and Discover come back where they were scrolled), or to
  // where the details chain started when this page was opened directly.
  const handleHeroBack = () => {
    if (hasInAppHistory()) handleGoBack();
    else handleCloseButton();
  };
  const heroNavButtons = (
    <HeroButton label="Go back" onClick={handleHeroBack}>
      <ArrowLeft className="h-5 w-5" />
    </HeroButton>
  );

  // On desktop the season picker sits above the Episodes heading.
  const heroSeasonPicker = (
    <button
      ref={seasonSelectorButtonRef}
      onClick={toggleSeasonSelector}
      aria-haspopup="listbox"
      aria-expanded={isSeasonSelectorOpen}
      className="group inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] px-4 py-2 text-base font-semibold text-white transition-colors hover:border-plex-orange/60 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-plex-orange"
    >
      <span>{seasonDisplayName}</span>
      <ChevronDown className={`h-4 w-4 opacity-70 transition-transform duration-200 group-hover:opacity-100 ${isSeasonSelectorOpen ? 'rotate-180' : ''}`} />
    </button>
  );

  // The season request; in the hero it joins the action row, otherwise it sits at the bottom.
  const seasonRequestButton = seasonFullyOnPlex ? null : (
    <Button
      variant={availableEpisodes.length === 0 ? 'secondary' : 'primary'}
      onClick={handleRequestSeason}
      disabled={isRequestLoading || tvRequestsLoading || availableEpisodes.length === 0}
      className={`${heroEnabled ? 'px-5' : 'w-full'} flex items-center justify-center space-x-2`}
    >
      {isRequestLoading ? (
        <>
          <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
          <span>Requesting...</span>
        </>
      ) : availableEpisodes.length === 0 && requestedEpisodes.length > 0 ? (
        'All episodes requested'
      ) : isReadyToRequest ? (
        seasonRequestLabel(selectedEpisodes.length, availableEpisodes.length)
      ) : (
        'Select All Episodes'
      )}
    </Button>
  );

  const seasonInfo = (
    <div className={`flex-1 ${isSmallOrMedium && bgSquare ? 'space-y-2' : heroEnabled ? 'space-y-5' : 'space-y-6'}`}>
      {/* Title Group - Hidden on mobile when backgroundSquare is shown (it's in the overlay) */}
      {/* On desktop the season picker sits above the Episodes heading instead (see heroSeasonPicker) */}
      {!heroEnabled && (
      <div ref={titleRef} className={`space-y-1 text-center lg:text-left ${bgSquare ? 'hidden lg:block' : ''}`}>
        {/* TV Show Title */}
        <h1 className={`text-3xl sm:text-4xl font-bold text-white ${heroEnabled ? 'lg:hidden' : ''}`}>
          <Link
            to={`/tv/${tvShowId}`}
            className="hover:underline transition-all"
          >
            {state?.tvShowName || tvShow?.name || 'TV Show'}
          </Link>
        </h1>

        {/* Season Selector - Clickable subtitle */}
        <button
          ref={!isSmallOrMedium || !bgSquare ? seasonSelectorButtonRef : undefined}
          onClick={toggleSeasonSelector}
          className="flex items-center gap-2 text-xl sm:text-2xl font-medium text-gray-300 hover:text-white transition-colors group mx-auto lg:mx-0"
        >
          <span>{seasonDisplayName}</span>
          <ChevronDown className={`w-5 h-5 opacity-60 group-hover:opacity-100 transition-all duration-200 ${isSeasonSelectorOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
      )}

      {/* Season Metadata */}
      <div className="space-y-3 text-center lg:text-left">
        {/* Year, Episode Count, Status, and Wanted - First line */}
        <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 text-sm text-gray-300">
          <div className={`flex items-center space-x-2 ${heroEnabled ? 'lg:hidden' : ''}`}>
            {season.air_date && (
              <span className="whitespace-nowrap">{formatYear(season.air_date)}</span>
            )}
            {season.air_date && season.episode_count && (
              <span className="text-gray-500">•</span>
            )}
            {season.episode_count && (
              <span>{season.episode_count} Episodes</span>
            )}
          </div>

          {!heroEnabled && seasonBadges}
        </div>

        {/* Rating Row - Hidden on mobile when backgroundSquare is shown */}
        <div className={`flex flex-wrap items-center justify-center lg:justify-start gap-3 text-sm text-gray-300 ${bgSquare ? 'hidden lg:flex' : ''}`}>
          {/* In the hero the year and episode count lead this row (the season name takes their place up top) */}
          {heroEnabled && season.air_date && (
            <span className="hidden lg:inline">{formatYear(season.air_date)}</span>
          )}
          {heroEnabled && heroEpisodeCount > 0 && (
            <>
              {season.air_date && <span className="hidden lg:inline">•</span>}
              <span className="hidden lg:inline">{heroEpisodeCount} {heroEpisodeCount === 1 ? 'Episode' : 'Episodes'}</span>
            </>
          )}
          {heroEnabled && (season.air_date || heroEpisodeCount > 0) && isValidTmdbRating(season.vote_average) && (
            <span className="hidden lg:inline">•</span>
          )}
          {availabilityData && (
            <div className="lg:hidden">
              <PlexAvailabilityBadge
                availability={availabilityData}
                className="!py-1 !font-medium"
              />
            </div>
          )}
          {isValidTmdbRating(season.vote_average) && (
            <div className="flex items-center space-x-1">
              <TMDBIcon className="w-8 h-8" />
              <span>{formatTmdbRatingAsPercentage(season.vote_average)}</span>
            </div>
          )}
          {heroEnabled && (
            <HeroQualityBadges
              ratingKey={episodes.find((ep) => ep.isAvailableOnPlex && ep.watchStatus?.plexRatingKey)?.watchStatus?.plexRatingKey}
              className="hidden lg:inline-flex"
            />
          )}
        </div>

      </div>

      {/* Mobile: Play + Request row */}
      {(() => {
        const isSeasonLoading = seasonAvailabilityState === 'loading';
        const hasPlayableEpisodes = episodes.some(ep => ep.isAvailableOnPlex === true);
        const showPlayButton = isSeasonLoading || hasPlayableEpisodes;
        return (
          <div className="lg:hidden flex gap-2 mb-4">
            {showPlayButton && (
              <div className="flex-1 min-w-0">
                {tvShow && season && (
                  <NextEpisodeButton
                    seasons={[season]}
                    seasonNumber={season.season_number}
                    showId={tvShow.id}
                    onPlay={handlePlayNextEpisode}
                    context="season"
                    isLoading={isSeasonLoading}
                    className="w-full"
                  />
                )}
              </div>
            )}
            {!seasonFullyOnPlex && (
              <Button
                variant={availableEpisodes.length === 0 ? 'secondary' : 'primary'}
                onClick={handleRequestSeason}
                disabled={isRequestLoading || tvRequestsLoading || availableEpisodes.length === 0}
                className={`${showPlayButton ? 'flex-1' : 'w-full'} min-w-0 flex items-center justify-center space-x-2`}
              >
                {isRequestLoading ? (
                  <>
                    <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                    <span>Requesting...</span>
                  </>
                ) : availableEpisodes.length === 0 && requestedEpisodes.length > 0 ? (
                  'All episodes requested'
                ) : isReadyToRequest ? (
                  seasonRequestLabel(selectedEpisodes.length, availableEpisodes.length)
                ) : (
                  'Select All Episodes'
                )}
              </Button>
            )}
          </div>
        );
      })()}

      {/* Mobile: Trailer + taste buttons */}
      <div className="flex justify-center gap-4 lg:hidden mb-6">
        <div className="flex flex-col items-center">
          <button
            onClick={() => setShowTrailerModal(true)}
            className="flex items-center justify-center w-10 h-10 text-white bg-white/10 border border-white/20 backdrop-blur-xl rounded-full hover:bg-white/20 hover:border-white/30 transition-all duration-200 shadow-lg"
            title="Play Trailer"
          >
            <TrailerIcon className="h-5 w-5" />
          </button>
          <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">Watch Trailer</span>
        </div>
        <DetailTasteButtons
          likeMark={explicitMark.mark}
          isMarkPending={explicitMark.isPending}
          onToggleLike={user ? explicitMark.toggleLike : undefined}
          onToggleDislike={user ? explicitMark.toggleDislike : undefined}
          variant="mobile"
        />
      </div>

      {/* Desktop: Play + Trailer + taste buttons */}
      <div className={`hidden lg:flex justify-start gap-3 ${heroEnabled ? 'items-center' : 'mb-6'}`}>
        {tvShow && season && (
          <NextEpisodeButton
            seasons={[season]}
            seasonNumber={season.season_number}
            showId={tvShow.id}
            onPlay={handlePlayNextEpisode}
            context="season"
            isLoading={seasonAvailabilityState === 'loading'}
          />
        )}
        {heroEnabled && seasonRequestButton}
        <button
          onClick={() => setShowTrailerModal(true)}
          className="flex items-center justify-center p-2 rounded-md text-white hover:text-plex-orange transition-all duration-200"
          title="Play Trailer"
        >
          <TrailerIcon className="h-5 w-5" />
        </button>
        <DetailTasteButtons
          likeMark={explicitMark.mark}
          isMarkPending={explicitMark.isPending}
          onToggleLike={user ? explicitMark.toggleLike : undefined}
          onToggleDislike={user ? explicitMark.toggleDislike : undefined}
          variant="desktop"
        />
      </div>

      {/* Season Overview - Below action buttons */}
      {season.overview && (
        <p className={`text-gray-300 text-base leading-relaxed max-w-3xl text-left mb-6 ${heroEnabled ? 'lg:hidden' : ''}`}>
          {season.overview}
        </p>
      )}

      {/* External Links - M3 Split Button (in the hero layout these move to the Extras section) */}
      {tvShow && !heroEnabled && (
        <div className="mb-6">
          <ExternalLinksSplitButton
            mediaType="tv"
            tmdbId={tvShow.id}
            imdbId={tvShow.imdb_id}
            title={tvShow.name || ''}
            seasonNumber={season.season_number}
          />
        </div>
      )}

      {/* Networks - Hidden on mobile/tablet */}
      {!heroEnabled && tvShow?.networks && tvShow.networks.length > 0 && (
        <div className="hidden lg:block mb-6">
          <h3 className="text-lg font-semibold text-white mb-3 flex items-center space-x-2">
            <Building2 className="w-5 h-5" />
            <span>Networks</span>
          </h3>
          <div className="flex flex-wrap gap-3">
            {tvShow.networks.map((network: Network) => (
              <div
                key={network.id}
                className="flex items-center space-x-2 bg-white/10 rounded-lg px-3 py-2 border border-white/20"
              >
                {network.logo_path && (
                  <img
                    src={`https://image.tmdb.org/t/p/w92${network.logo_path}`}
                    alt={network.name}
                    className="h-4 w-auto object-contain"
                  />
                )}
                <span className="text-white text-sm">{network.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Desktop: Request Button - At bottom of metadata section */}
      {!heroEnabled && (
      <div className="hidden lg:block pt-4 pb-2">
        {seasonRequestButton}
      </div>
      )}

    </div>
  );

  return (
    <div className={`bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative ${
      isSmallOrMedium ? 'h-screen overflow-hidden' : 'min-h-[448px] sm:min-h-[576px] md:min-h-[640px] lg:min-h-[704px]'
    }`}>
      {/* Parallax Backdrop Background - the desktop hero replaces it */}
      {!heroEnabled && (
      <div
        className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
        style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
      >
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt={seasonDisplayName}
            className={`w-full h-full object-cover object-top ${
              state?.fromTVShow
                ? 'opacity-100' // No transition if coming from TV show page
                : `transition-opacity ease-in-out ${backdropLoaded ? 'opacity-100 duration-500' : 'opacity-0 duration-500'}`
            }`}
            style={{
              // Parallax disabled on mobile/tablet - only apply on desktop (lg+)
              transform: isSmallOrMedium
                ? `translateY(-100px) scale(${getBackdropScale()})`
                : `translateY(${-scrollY * 0.3 - 100}px) scale(${getBackdropScale()})`,
              opacity: isDragging ? getBackdropOpacity() : undefined,
              transformOrigin: 'center top',
              filter: 'blur(3px)'
            }}
            onLoad={() => setBackdropLoaded(true)}
            onError={() => setBackdropLoaded(false)}
          />
        ) : (
          <div
            className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black"
            style={{
              // Parallax disabled on mobile/tablet
              transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`
            }}
          />
        )}
        <div
          className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-plex-black via-plex-black/80 via-plex-black/50 to-plex-black/15"
          style={{
            // Parallax disabled on mobile/tablet
            transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`,
            height: '100%'
          }}
        />

        {/* Black overlay that appears when dragging */}
        {isDragging && (
          <div
            className="absolute top-0 left-0 right-0 bottom-0 bg-black transition-none"
            style={{
              opacity: 1 - getBackdropOpacity()
            }}
          />
        )}
      </div>
      )}


      {/* Sticky Banner - Hidden on mobile/tablet. The desktop hero brings its own sticky header. */}
      {season && !heroEnabled && (
        <div
          className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
            showStickyBanner ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          style={fixedWithRightStyle}
        >
          <div className="w-full px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center justify-between min-w-0">
              <div className="flex items-center space-x-4 min-w-0 flex-1">
                {/* Clear Logo from TV Show (preferred) or Mini Poster (fallback) */}
                <div className="flex-shrink-0">
                  {tvShow?.clearLogo ? (
                    <img
                      src={tvShow.clearLogo}
                      alt={tvShow.name || seasonDisplayName}
                      className="h-10 sm:h-12 max-w-[120px] sm:max-w-[160px] object-contain"
                    />
                  ) : (
                    <FadeInPoster
                      posterPath={season.poster_path || null}
                      alt={seasonDisplayName}
                      className="w-12 h-16 object-cover rounded border border-gray-600"
                    />
                  )}
                </div>

                {/* Season Info */}
                <div className="flex-1 min-w-0 overflow-hidden">
                  {!tvShow?.clearLogo && (
                    <h1 className="text-lg font-bold text-white truncate mb-1">
                      <Link
                        to={`/tv/${tvShowId}`}
                        className="hover:underline transition-all"
                      >
                        {state?.tvShowName || tvShow?.name || 'TV Show'}
                      </Link>
                    </h1>
                  )}
                  <div className="flex items-center gap-3 text-sm text-gray-400 flex-wrap">
                    <span className="whitespace-nowrap">{seasonDisplayName}</span>
                    {season.air_date && (
                      <span className="whitespace-nowrap hidden sm:inline">{formatYear(season.air_date)}</span>
                    )}
                    <span className="whitespace-nowrap">{season.episode_count} episodes</span>
                    <span className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${getSeasonStatusStyles(getSeasonStatus(season))}`}>
                      {getSeasonStatus(season)}
                    </span>
                    {availabilityData && (
                      <PlexAvailabilityBadge 
                        availability={availabilityData}
                        className="!py-1 !font-medium"
                      />
                    )}
                    {seasonReady ? (
                      <ReadyBadge count={seasonReady.count} healthScore={seasonReady.healthScore} className="py-1 whitespace-nowrap" />
                    ) : hasRequestedEpisodes && (
                      <div className="flex items-center space-x-1 px-2 py-1 rounded shadow-lg bg-yellow-900/50 border border-yellow-600 text-yellow-300 text-xs font-medium whitespace-nowrap">
                        <Clock className="h-2.5 w-2.5" />
                        <span>{REQUEST_STATUS_LABELS.wanted}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center space-x-2 flex-shrink-0 ml-4">
                {/* Request Button - Show when episodes are available */}
                {availableEpisodes.length > 0 && (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      handleRequestSeason();
                    }}
                    disabled={isRequestLoading || tvRequestsLoading}
                    className={`hidden sm:flex items-center space-x-2 px-4 py-2 rounded-lg font-medium transition-all duration-200 ${
                      isRequestLoading || tvRequestsLoading
                        ? 'bg-gray-600 text-gray-400 border border-gray-600/20 cursor-not-allowed'
                        : 'bg-gradient-to-r from-plex-orange to-orange-500 text-white hover:from-plex-orange/90 hover:to-orange-500/90 border border-orange-400/30 shadow-lg'
                    }`}
                    title={isReadyToRequest ? seasonRequestLabel(selectedEpisodes.length, availableEpisodes.length) : 'Select all episodes'}
                  >
                    {isRequestLoading ? (
                      <>
                        <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                        <span className="whitespace-nowrap">Requesting...</span>
                      </>
                    ) : isReadyToRequest ? (
                      <span className="whitespace-nowrap">{seasonRequestLabel(selectedEpisodes.length, availableEpisodes.length)}</span>
                    ) : (
                      <span className="whitespace-nowrap">Select All Episodes</span>
                    )}
                  </button>
                )}

                {/* Back Button - Only show at deeper levels */}
                {!isAtDetailsRoot && (
                  <button
                    onClick={handleGoBack}
                    className="icon-button-small"
                    title="Go back"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}

                {/* Close Button */}
                <button
                  onClick={handleCloseButton}
                  className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="relative z-10">
        {/* Header spacer - hidden on mobile/tablet */}
        {!heroEnabled && <div className="relative h-32 sm:h-40 z-20 hidden lg:block"></div>}

        {/* Desktop hero header: the show's backdrop → muted trailer, with the season over it */}
        {heroEnabled && (
          <DetailHero
            title={state?.tvShowName || tvShow?.name || 'TV Show'}
            backdropUrl={heroBackdropUrl}
            clearLogo={tvShow?.clearLogo}
            metadata={heroMetadata}
            badges={seasonBadges}
            overview={season.overview || tvShow?.overview}
            trailer={tvShowId ? { contentType: 'tv', tmdbId: tvShowId } : null}
            paused={showTrailerModal || isNextEpisodePlayerOpen}
            detailsRef={posterRef}
            topActions={heroNavButtons}
            aside={
              <HeroCredits
                leadLabel="Creator"
                leads={(tvShow?.created_by || []).map((c) => ({ id: c.id, name: c.name }))}
                cast={(season.cast || tvShow?.cast || []).slice(0, 4).map((c) => ({ id: c.id, name: c.name }))}
                onPersonClick={(id, name) => navigateToPerson({ person: { id, name, profile_path: null }, context: 'home' })}
                onPersonSearch={(name) => openSearch({ query: name })}
              />
            }
          >
            {/* The season picker, facts and actions; the poster is dropped */}
            {seasonInfo}
          </DetailHero>
        )}

        {/* Mobile Title Banner - OUTSIDE transformed container for backdrop-filter to work */}
        {isSmallOrMedium && mobileTitleBannerOpacity > 0 && (
          <div
            className="fixed top-[calc(var(--app-header-offset)+2rem)] left-0 right-0 z-[200] bg-black/40 border-b border-white/10 shadow-lg px-4 py-3 rounded-t-3xl overflow-hidden"
            style={{
              opacity: mobileTitleBannerOpacity,
              backdropFilter: 'blur(24px)',
              WebkitBackdropFilter: 'blur(24px)',
              ...getDragTransform()
            }}
          >
            <h1
              className="text-base font-semibold text-white text-center truncate transition-transform duration-150 ease-out"
              style={{ transform: `translateY(${8 * (1 - mobileTitleBannerOpacity)}px)` }}
            >
              {state?.tvShowName || tvShow?.name || 'TV Show'} - {seasonDisplayName}
            </h1>
          </div>
        )}

        {/* Mobile Navigation Buttons - OUTSIDE transformed container, above banner */}
        {isSmallOrMedium && (
          <div
            className="fixed top-[calc(var(--app-header-offset)+2.25rem)] left-4 right-4 z-[201] flex items-center justify-between pointer-events-none"
            style={getDragTransform()}
          >
            {/* Left Button: Back arrow (deeper level) or Close X (root level) */}
            {!isAtDetailsRoot ? (
              <button
                onClick={handleGoBack}
                className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
                style={{
                  backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                  backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
                }}
                title="Go back"
              >
                <ArrowLeft className="w-5 h-5 icon-shadow" />
              </button>
            ) : (
              <button
                onClick={handleCloseButton}
                className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
                style={{
                  backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                  backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
                }}
                title="Close"
              >
                <X className="w-5 h-5 icon-shadow" />
              </button>
            )}

            {/* Right Button: Close X (deeper level) or empty spacer (root level) */}
            {!isAtDetailsRoot ? (
              <button
                onClick={handleCloseButton}
                className="flex items-center justify-center w-10 h-10 rounded-full shadow-lg text-white hover:text-plex-orange transition-all duration-200 pointer-events-auto"
                style={{
                  backgroundColor: `rgba(255, 255, 255, ${0.05 * (1 - mobileTitleBannerOpacity)})`,
                  backdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`,
                  WebkitBackdropFilter: `blur(${24 * (1 - mobileTitleBannerOpacity)}px)`
                }}
                title="Close"
              >
                <X className="w-5 h-5 icon-shadow" />
              </button>
            ) : (
              <div />
            )}
          </div>
        )}

        {/* Content - Fixed container on mobile/tablet */}
        <div
          ref={containerRef}
          className={`relative z-20 ${
            isSmallOrMedium
              ? 'fixed inset-0 top-24 overflow-hidden'
              : ''
          } ${isDragging ? 'select-none' : ''}`}
          style={getDragTransform()}
        >
          {/* Scrollable wrapper - on mobile/tablet */}
          <div
            ref={backgroundSquareRef}
            className={isSmallOrMedium ? 'h-[calc(100dvh-6rem)] overflow-y-auto overscroll-y-contain rounded-t-3xl' : ''}
          >
            {/* BackgroundSquare with ClearLogo - Mobile/Tablet only */}
            {isSmallOrMedium && bgSquare && (
              <div className="relative overflow-hidden rounded-t-3xl">
                <img
                  ref={backgroundSquareImgRef}
                  src={bgSquare}
                  alt={`${tvShow?.name || 'TV Show'} - ${seasonDisplayName}`}
                  className={`w-full aspect-square object-cover object-center transition-opacity duration-300 ease-in-out ${
                    backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    transform: `translateY(${parallaxScrollY}px)`,
                    display: 'block',
                    willChange: 'transform, opacity'
                  }}
                  onLoad={() => {
                    // Use a small timeout to ensure browser has rendered opacity-0 first
                    setTimeout(() => setBackgroundSquareLoaded(true), 50);
                  }}
                  onError={() => setBackgroundSquareLoaded(false)}
                />

                {/* Gradient overlay for text readability */}
                <div
                  className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent"
                  style={{ pointerEvents: 'none' }}
                />

                {/* ClearLogo + Metadata overlay */}
                <div ref={clearLogoContainerRef} className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4 z-10">
                  {/* ClearLogo */}
                  {tvShow?.clearLogo && tvShow.clearLogo.trim() !== '' && !clearLogoLoadError && (
                    <img
                      ref={clearLogoImgRef}
                      src={tvShow.clearLogo.trim()}
                      alt={tvShow.name}
                      className={`w-[75%] h-auto object-contain transition-opacity duration-300 ease-in-out ${
                        clearLogoLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                      style={{ display: 'block', filter: 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.5))', willChange: 'opacity' }}
                      onError={() => {
                        console.warn('ClearLogo image failed to load:', tvShow.clearLogo);
                        setClearLogoLoadError(true);
                      }}
                      onLoad={() => {
                        setTimeout(() => setClearLogoLoaded(true), 50);
                      }}
                    />
                  )}

                  {/* Season selector button */}
                  <button
                    ref={seasonSelectorButtonRef}
                    onClick={toggleSeasonSelector}
                    className={`flex items-center gap-1.5 mt-3 text-white/90 hover:text-white transition-all duration-200 ${
                      backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{ textShadow: '0 2px 4px rgba(0, 0, 0, 0.8)' }}
                  >
                    <span className="font-semibold text-base">{seasonDisplayName}</span>
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isSeasonSelectorOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>
            )}

            {/* Main content section */}
            <div className={`${heroEnabled ? HERO_CONTENT_WIDTH : 'max-w-7xl mx-auto'} px-4 sm:px-6 lg:px-8 pb-8 ${
              isSmallOrMedium && bgSquare
                ? 'pt-4 bg-white/[0.02] backdrop-blur-2xl'
                : isSmallOrMedium
                  ? 'mt-32 pt-8 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl'
                  : `${heroEnabled ? '-mt-12 pt-2' : 'mt-8 pt-8'} bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl`
            }`}>
              {/* Navigation Buttons - Hidden on mobile/tablet */}
              <div className={`absolute top-4 right-4 flex items-center space-x-2 z-30 hidden lg:flex ${heroEnabled ? '!hidden' : ''}`}>
            {/* Back Button - Only show at deeper levels */}
            {!isAtDetailsRoot && (
              <button
                onClick={handleGoBack}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                title="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={handleCloseButton}
              className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!heroEnabled && (
          <div className="flex flex-col lg:flex-row gap-8">
            {/* Season Poster - Hidden on mobile when backgroundSquare is shown */}
            <div ref={posterRef} className={`flex-shrink-0 relative w-60 sm:w-72 mx-auto lg:mx-0 ${bgSquare ? 'hidden lg:block' : ''}`}>
              <div className="aspect-[2/3] relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
                <ZoomablePoster
                  posterPath={season.poster_path || null}
                  alt={seasonDisplayName}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>

            {seasonInfo}
          </div>
          )}
            </div>

            {/* Flex container for Cast and Episodes with responsive ordering */}
            <div className="flex flex-col">
              {/* Desktop: the show's extras, with the season's links and networks under the shelf */}
              {heroEnabled && tvShow && (
                <div className={`order-3 ${heroEnabled ? HERO_CONTENT_WIDTH : 'max-w-7xl mx-auto w-full'} pl-4 sm:pl-6 lg:pl-8 bg-white/[0.02] backdrop-blur-2xl pt-8 pb-8`}>
                  <ExtrasSection
                    contentId={String(tvShow.id)}
                    contentTitle={tvShow.name || ''}
                    contentType="tv"
                    clearLogo={tvShow.clearLogo}
                    footer={
                      <DetailLinks
                        mediaType="tv"
                        tmdbId={tvShow.id}
                        imdbId={tvShow.imdb_id}
                        title={tvShow.name || ''}
                        seasonNumber={season.season_number}
                        networks={tvShow.networks}
                      />
                    }
                  />
                </div>
              )}

              {/* Cast Section - always below episodes */}
              {season?.cast && season.cast.length > 0 && (
                <div className={`order-2 ${heroEnabled ? HERO_CONTENT_WIDTH : 'max-w-7xl mx-auto w-full'} px-4 sm:px-6 lg:px-8 bg-white/[0.02] backdrop-blur-2xl pt-8 pb-8 border-b border-white/5`}>
                  <CastSection
                    cast={season.cast}
                  />
                </div>
              )}

              {/* Episodes Section - always above cast */}
              <div className={`order-1 ${heroEnabled ? HERO_CONTENT_WIDTH : 'max-w-7xl mx-auto w-full'} px-4 sm:px-6 lg:px-8 bg-white/[0.05] backdrop-blur-2xl border-b border-white/10 shadow-2xl rounded-b-3xl pt-0 pb-4`}>
          <div className="space-y-6">
            {heroEnabled && <div>{heroSeasonPicker}</div>}

            {/* Episodes Header */}
            <div className="flex items-center space-x-3 mb-6">
              <div className="flex items-center space-x-2">
                <List className="h-6 w-6 text-plex-orange" />
                <h2 className="text-2xl font-bold text-white">Episodes</h2>
                <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
                  {episodes.length}
                </span>
              </div>
              <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
            </div>

            {/* Quick Selection Link */}
            {episodes.some(ep => !ep.isAvailableOnPlex) && (
              <div className="flex items-center justify-between mb-4">
                <span className="text-white text-sm font-medium">
                  There are {episodes.filter(ep => ep.isAvailableOnPlex).length} of {episodes.length} episodes available on Plex.
                </span>
                <div className="flex items-center space-x-3">
                  {selectedEpisodes.length > 0 ? (
                    <>
                      <span className="text-white text-sm font-medium">
                        {selectedEpisodes.length} of {availableEpisodes.length} episodes selected
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEpisodes([]);
                        }}
                        className="text-plex-orange hover:text-plex-orange-light transition-colors duration-200 text-sm font-medium"
                      >
                        Clear
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        // Select all available episodes (not on Plex and not already requested)
                        episodes.forEach(episode => {
                          const isRequested = isEpisodeRequested(parseInt(tvShowId!), season.season_number, episode.episode_number);
                          if (!episode.isAvailableOnPlex && !isRequested && !selectedEpisodes.includes(episode.episode_number)) {
                            handleEpisodeSelect(season.season_number, episode.episode_number, true);
                          }
                        });
                      }}
                      disabled={availableEpisodes.length === 0}
                      className={`transition-colors duration-200 text-sm font-medium ${
                        availableEpisodes.length === 0
                          ? 'text-gray-400 cursor-not-allowed'
                          : 'text-plex-orange hover:text-plex-orange-light cursor-pointer'
                      }`}
                    >
                      {availableEpisodes.length === 0
                        ? requestedEpisodes.length === 1 
                          ? `The remaining episode has already been requested.`
                          : `The remaining ${requestedEpisodes.length} episodes have already been requested.`
                        : availableEpisodes.length === 1
                          ? `Select the remaining episode`
                          : `Select the remaining ${availableEpisodes.length} episodes`
                      }
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Episodes List */}
            <EpisodeList
              episodes={episodes}
              selectedEpisodes={selectedEpisodes}
              seasonNumber={season.season_number}
              tvShowId={parseInt(tvShowId!)}
              onEpisodeSelect={user ? handleEpisodeSelect : undefined}
              loading={false}
            />
              </div>
            </div>
            </div>{/* Close flex container */}
          </div>
        </div>
      </div>

      {/* Trailer Modal */}
      <TrailerModal
        isOpen={showTrailerModal}
        onClose={() => setShowTrailerModal(false)}
        contentId={tvShowId || ''}
        contentTitle={tvShow?.name || ''}
        contentType="tv"
      />

      {/* Next Episode Player Modal */}
      {isNextEpisodePlayerOpen && nextEpisodeRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={isNextEpisodePlayerOpen}
          ratingKey={nextEpisodeRatingKey}
          title={`${tvShow?.name || ''} - ${nextEpisodeTitle}`}
          onClose={handleNextEpisodePlayerClose}
          clearLogo={tvShow?.clearLogo || undefined}
        />,
        document.body
      )}

      {/* Season Selector - Mobile/Tablet Bottom Drawer */}
      {isSeasonSelectorOpen && isSmallOrMedium && createPortal(
        <div className="fixed inset-0 z-[9999]">
          {/* Backdrop */}
          <div
            className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${
              isSeasonDrawerAnimating ? 'opacity-100' : 'opacity-0'
            }`}
            onClick={closeSeasonDrawer}
          />
          {/* Drawer */}
          <div
            ref={seasonSelectorMenuRef}
            className={`absolute bottom-0 left-0 right-0 bg-gray-900 rounded-t-2xl shadow-2xl transform transition-transform duration-300 ease-out max-h-[85vh] flex flex-col ${
              isSeasonDrawerAnimating ? 'translate-y-0' : 'translate-y-full'
            }`}
          >
            {/* Handle bar */}
            <div className="flex justify-center pt-3 pb-2 flex-shrink-0">
              <div className="w-10 h-1 bg-gray-600 rounded-full" />
            </div>

            {/* Show name header */}
            <div className="px-4 pb-3 border-b border-gray-700/50 flex-shrink-0">
              <h3 className="text-lg font-semibold text-white text-center">
                {tvShow?.name || 'TV Show'}
              </h3>
            </div>

            {/* Seasons list */}
            <div className="px-4 py-3 overflow-y-auto flex-1">
              {tvShow?.seasons
                ?.filter(s => s.season_number !== undefined)
                .sort((a, b) => a.season_number - b.season_number)
                .map((s) => {
                  const isCurrentSeason = s.season_number === season?.season_number;
                  const seasonName = s.season_number === 0 ? 'Specials' : s.name || `Season ${s.season_number}`;
                  return (
                    <button
                      key={s.id}
                      onClick={() => handleSeasonSelect(s.season_number)}
                      disabled={isCurrentSeason}
                      className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl mb-2 transition-colors ${
                        isCurrentSeason
                          ? 'bg-plex-orange/20 cursor-default'
                          : 'bg-white/5 hover:bg-white/10 active:bg-white/15'
                      }`}
                    >
                      {/* Season poster thumbnail */}
                      <div className="w-10 h-14 flex-shrink-0 rounded overflow-hidden bg-gray-800">
                        {s.poster_path ? (
                          <img
                            src={`https://image.tmdb.org/t/p/w92${s.poster_path}`}
                            alt={seasonName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-600">
                            <List className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      {/* Season info */}
                      <div className="flex-1 text-left">
                        <div className={`font-medium ${isCurrentSeason ? 'text-plex-orange' : 'text-white'}`}>
                          {seasonName}
                        </div>
                        <div className="text-sm text-gray-400">
                          {s.episode_count} Episodes
                        </div>
                      </div>
                      {isCurrentSeason && (
                        <div className="text-xs text-plex-orange font-medium px-2 py-1 bg-plex-orange/10 rounded">
                          Current
                        </div>
                      )}
                    </button>
                  );
                })}
            </div>

            {/* Go to Show button */}
            <div className="px-4 py-4 border-t border-gray-700/50 flex-shrink-0">
              <button
                onClick={handleGoToShow}
                className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Home className="w-4 h-4" />
                Go to Show
              </button>
            </div>

            {/* Safe area padding */}
            <div className="h-safe-area-inset-bottom" />
          </div>
        </div>,
        document.body
      )}

      {/* Season Selector - Desktop Dropdown */}
      {isSeasonSelectorOpen && !isSmallOrMedium && createPortal(
        <div
          ref={seasonSelectorMenuRef}
          className="fixed w-70 bg-gray-800 border border-gray-600 rounded-lg shadow-xl z-[9999] max-h-[70vh] flex flex-col"
          style={{
            top: seasonDropdownPosition.top,
            left: seasonDropdownPosition.left,
            width: '280px'
          }}
        >
          {/* Show name header */}
          <div className="px-4 py-3 border-b border-gray-700/50 flex-shrink-0">
            <h3 className="text-sm font-semibold text-white text-center">
              {tvShow?.name || 'TV Show'}
            </h3>
          </div>

          {/* Seasons list */}
          <div className="py-2 overflow-y-auto flex-1">
            {tvShow?.seasons
              ?.filter(s => s.season_number !== undefined)
              .sort((a, b) => a.season_number - b.season_number)
              .map((s) => {
                const isCurrentSeason = s.season_number === season?.season_number;
                const seasonName = s.season_number === 0 ? 'Specials' : s.name || `Season ${s.season_number}`;
                return (
                  <button
                    key={s.id}
                    onClick={() => handleSeasonSelect(s.season_number)}
                    disabled={isCurrentSeason}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      isCurrentSeason
                        ? 'bg-plex-orange/20 cursor-default'
                        : 'hover:bg-gray-700'
                    }`}
                  >
                    {/* Season poster thumbnail */}
                    <div className="w-8 h-11 flex-shrink-0 rounded overflow-hidden bg-gray-700">
                      {s.poster_path ? (
                        <img
                          src={`https://image.tmdb.org/t/p/w92${s.poster_path}`}
                          alt={seasonName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-500">
                          <List className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                    {/* Season info */}
                    <div className="flex-1 text-left">
                      <div className={`text-sm font-medium ${isCurrentSeason ? 'text-plex-orange' : 'text-gray-200'}`}>
                        {seasonName}
                      </div>
                      <div className="text-xs text-gray-400">
                        {s.episode_count} Episodes
                      </div>
                    </div>
                    {isCurrentSeason && (
                      <div className="text-[10px] text-plex-orange font-medium px-1.5 py-0.5 bg-plex-orange/10 rounded">
                        Current
                      </div>
                    )}
                  </button>
                );
              })}
          </div>

          {/* Go to Show button */}
          <div className="px-3 py-2 border-t border-gray-700/50 flex-shrink-0">
            <button
              onClick={handleGoToShow}
              className="w-full py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <Home className="w-3.5 h-3.5" />
              Go to Show
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};