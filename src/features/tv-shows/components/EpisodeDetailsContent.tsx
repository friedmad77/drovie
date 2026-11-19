import React, { useState, useEffect, useCallback, useRef } from 'react';
import { restoreScrollState } from '../../../shared/utils/navigationHistory';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, TMDBIcon, Clock, X, Drama, Play, ChevronDown, Home, CheckCircleWatched, CheckCircleUnwatched, CalendarClock } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { useAuth } from '../../authentication/AuthContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { tvShowCache } from '../../../shared/services/hierarchicalCache';
import { CastMember, Episode, TVShow, Movie } from '../../../shared/types';
import { useEpisodeWatchStatus } from '../hooks/useEpisodeWatchStatus';
import { WatchedIndicator } from '../../../shared/components/ui/WatchedIndicator';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { PlexPlayerModal, useStreamingEnabled } from '../../streaming';
import { invalidateWatchStatus } from '../../movies/hooks/useBatchedMovieWatchStatus';
import { NextEpisodeModal } from './NextEpisodeModal';
import { calculateNextUnwatchedEpisode, NextEpisodeResult } from '../../../shared/utils/seasonUtils';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { formatAirDate, getEpisodeCountdownText } from '../../../shared/utils/dateUtils';
import { Bookmark, BookmarkFilled } from '../../../shared/components/ui/icons';
import { useWatchlist } from '../../../shared/contexts/WatchlistContext';
import { formatEpisodeLabel } from '../../../shared/utils/tvShowTransformers';
import { requestFailureMessage } from '../../../shared/utils/requestFailureMessage';

export interface EpisodeDetailsContentProps {
  /** TV Show ID (for API calls and navigation) */
  tvShowId: number;
  /** Season number containing this episode */
  seasonNumber: number;
  /** Episode number to display */
  episodeNumber: number;
  /** TV Show name (for display) */
  tvShowName?: string;
  /** Initial TV Show data (to avoid refetch if available) */
  initialTVShow?: TVShow;
  /** Initial episode data (to avoid refetch if available) */
  initialEpisode?: Episode;
  /** Whether this content is rendered inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode (uses window scroll otherwise) */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback when back navigation is requested */
  onBack?: () => void;
  /** Callback for navigation within drawer */
  onNavigate?: (
    type: 'movie' | 'tvshow' | 'season' | 'episode',
    id: number,
    data?: Movie | TVShow,
    seasonNumber?: number,
    episodeNumber?: number
  ) => void;
}

/**
 * EpisodeDetailsContent - Reusable episode details component
 *
 * This component contains all the rendering logic for episode details
 * and can be used both in the EpisodeDetailsPage and in the drawer.
 *
 * When `isInDrawer` is true:
 * - Uses scrollContainerRef for scroll tracking (instead of window)
 * - Skips breadcrumb updates
 * - Uses onNavigate callback for internal navigation
 * - Disables drag-to-dismiss (drawer has its own gestures)
 */
export const EpisodeDetailsContent: React.FC<EpisodeDetailsContentProps> = ({
  tvShowId,
  seasonNumber,
  episodeNumber,
  tvShowName: initialTvShowName,
  initialTVShow,
  initialEpisode,
  isInDrawer = false,
  scrollContainerRef: externalScrollRef,
  onBack,
  onNavigate,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Origin-based navigation for full-page mode
  const originFromState = (location.state as { origin?: string } | null)?.origin;
  const isAtDetailsRoot = !originFromState;

  const { user } = useAuth();
  const { addTVShowRequestWithAvailability, isEpisodeRequested, loading: tvRequestsLoading } = useTVShowRequests();
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();
  const { isOnWatchlist, addToWatchlist, removeFromWatchlist, getRatingKey } = useWatchlist();
  const [isTogglingWatchlist, setIsTogglingWatchlist] = useState(false);

  // Core state
  const [episode, setEpisode] = useState<Episode | null>(initialEpisode || null);
  const [tvShow, setTVShow] = useState<TVShow | null>(initialTVShow || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Visual state
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const stillRef = useRef<HTMLDivElement>(null);

  // Viewport detection
  const { isMobile, isTablet } = useViewportDetection();
  const isSmallOrMedium = isMobile || isTablet;
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();

  // Layout detection: use two-column layout only on desktop page mode
  const useDesktopLayout = !isInDrawer && !isMobile && !isTablet;

  // Backdrop state
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [scrollY, setScrollY] = useState(0);

  // Mobile title banner opacity
  const [mobileTitleBannerOpacity, setMobileTitleBannerOpacity] = useState(0);

  // BackgroundSquare/ClearLogo state for mobile parallax hero
  const [backgroundSquareLoaded, setBackgroundSquareLoaded] = useState(false);
  const [clearLogoLoaded, setClearLogoLoaded] = useState(false);
  const [clearLogoLoadError, setClearLogoLoadError] = useState(false);
  const [parallaxScrollY, setParallaxScrollY] = useState(0);
  const backgroundSquareRef = useRef<HTMLDivElement>(null);
  const backgroundSquareImgRef = useRef<HTMLImageElement>(null);
  const clearLogoContainerRef = useRef<HTMLDivElement>(null);
  const clearLogoImgRef = useRef<HTMLImageElement>(null);

  // Computed backgroundSquare value from TV show with backdrop_path fallback
  const bgSquare = React.useMemo(() => {
    if (tvShow?.backgroundSquare?.trim()) return tvShow.backgroundSquare.trim();
    if (tvShow?.backdrop_path) {
      return tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}`;
    }
    return null;
  }, [tvShow?.backgroundSquare, tvShow?.backdrop_path]);

  // Watch status
  const watchStatus = useEpisodeWatchStatus(episode);

  // Playback state
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const { isEnabled: isStreamingEnabled } = useStreamingEnabled();

  // Next episode modal state
  const [showNextEpisodeModal, setShowNextEpisodeModal] = useState(false);
  const [nextEpisode, setNextEpisode] = useState<NextEpisodeResult | null>(null);

  // Watch status toggle state
  const [isTogglingWatched, setIsTogglingWatched] = useState(false);

  // Play button hover state for image overlay
  const [isPlayButtonHovered, setIsPlayButtonHovered] = useState(false);

  // Request state
  const [isRequestLoading, setIsRequestLoading] = useState(false);

  // Episode selector state
  const [seasonEpisodes, setSeasonEpisodes] = useState<Episode[]>([]);
  const [isEpisodeSelectorOpen, setIsEpisodeSelectorOpen] = useState(false);
  const [seasonCast, setSeasonCast] = useState<CastMember[]>([]);
  const [isEpisodeDrawerAnimating, setIsEpisodeDrawerAnimating] = useState(false);
  const [episodeDropdownPosition, setEpisodeDropdownPosition] = useState({ top: 0, left: 0 });
  const episodeSelectorButtonRef = useRef<HTMLButtonElement>(null);
  const episodeSelectorMenuRef = useRef<HTMLDivElement>(null);

  // Compute watch progress for Resume vs Play button
  const hasWatchProgress = Boolean(
    watchStatus.plexRatingKey &&
    watchStatus.viewOffset &&
    watchStatus.duration &&
    watchStatus.viewOffset > 0 &&
    (watchStatus.viewOffset / watchStatus.duration) < 0.95
  );

  // Progress percentage and remaining time for resume button
  const circleProgressPercent = hasWatchProgress && watchStatus.duration
    ? (watchStatus.viewOffset! / watchStatus.duration) * 100
    : 0;
  const remainingMs = hasWatchProgress && watchStatus.duration && watchStatus.viewOffset
    ? watchStatus.duration - watchStatus.viewOffset
    : 0;

  const formatRemainingTime = (ms: number): string => {
    const totalMinutes = Math.round(ms / 60000);
    if (totalMinutes < 1) return '<1m left';
    if (totalMinutes < 60) return `${totalMinutes}m left`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`;
  };

  // Reusable play button matching NextEpisodeButton / movie page style
  const renderPlayButton = (className?: string) => {
    if (!isStreamingEnabled || !watchStatus.plexRatingKey) return null;

    const circleSize = 20;
    const strokeWidth = 2.5;
    const radius = (circleSize - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference - (circleProgressPercent / 100) * circumference;

    return (
      <Button
        variant="primary"
        size="md"
        onClick={handlePlay}
        className={className}
      >
        {hasWatchProgress ? (
          <svg width={circleSize} height={circleSize} className="mr-2 -ml-0.5" viewBox={`0 0 ${circleSize} ${circleSize}`}>
            <circle cx={circleSize / 2} cy={circleSize / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={strokeWidth} opacity={0.3} />
            <circle cx={circleSize / 2} cy={circleSize / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeDasharray={circumference} strokeDashoffset={dashOffset} strokeLinecap="round" transform={`rotate(-90 ${circleSize / 2} ${circleSize / 2})`} />
          </svg>
        ) : (
          <Play className="h-4 w-4 mr-2 fill-current" />
        )}
        {hasWatchProgress ? (
          <>
            Resume
            <span className="opacity-60 mx-1">&middot;</span>
            <span className="opacity-80">{formatRemainingTime(remainingMs)}</span>
          </>
        ) : watchStatus.isWatched ? 'Watch Again' : 'Play'}
      </Button>
    );
  };

  // For watched toggle, treat in-progress as "unwatched"
  const effectiveIsWatched = watchStatus.isWatched && !hasWatchProgress;

  // Format episode string (S01E05)
  const formatEpisodeString = (season: number, ep: number): string => {
    return `S${season.toString().padStart(2, '0')} E${ep.toString().padStart(2, '0')}`;
  };

  // Format air date with countdown for future episodes
  const displayAirDate = (dateString?: string): string => {
    if (!dateString) return 'TBA';
    const countdown = getEpisodeCountdownText(dateString);
    if (countdown) return countdown;
    return formatAirDate(dateString);
  };

  // Format runtime
  const formatRuntime = (runtime: number | null): string => {
    if (!runtime) return '';
    const hours = Math.floor(runtime / 60);
    const minutes = runtime % 60;
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  // Load episode data
  useEffect(() => {
    const loadEpisodeData = async () => {
      if (!tvShowId || seasonNumber === undefined || episodeNumber === undefined) return;

      try {
        setLoading(true);
        setError(null);

        // Load TV show and season data
        const [tvShowData, seasonData] = await Promise.all([
          apiClient.enrichTVShow(tvShowId),
          apiClient.getTVShowSeason(tvShowId, seasonNumber)
        ]);

        setTVShow(tvShowData);
        setSeasonCast(seasonData.cast || []);
        setSeasonEpisodes(seasonData.episodes || []);

        // Extract episode from season data
        const episodeData = seasonData.episodes?.find(
          (ep: Episode) => ep.episode_number === episodeNumber
        );

        if (!episodeData) {
          setError('Episode not found');
        } else {
          setEpisode(episodeData);
        }

        // Breadcrumb updates skipped in drawer mode

      } catch (err) {
        console.error('Error loading episode data:', err);
        setError('Failed to load episode details');
      } finally {
        setLoading(false);
      }
    };

    loadEpisodeData();
  }, [tvShowId, seasonNumber, episodeNumber]);

  // Reset image loaded states when TV show changes; detect already-cached images
  useEffect(() => {
    setClearLogoLoadError(false);
    setBackgroundSquareLoaded(false);
    setClearLogoLoaded(false);

    requestAnimationFrame(() => {
      if (backgroundSquareImgRef.current?.complete && backgroundSquareImgRef.current?.naturalHeight > 0) {
        setBackgroundSquareLoaded(true);
      }
      if (clearLogoImgRef.current?.complete && clearLogoImgRef.current?.naturalHeight > 0) {
        setClearLogoLoaded(true);
      }
    });
  }, [bgSquare, tvShow?.clearLogo, tvShow?.id]);

  // Mobile/tablet scroll handler for parallax + title banner
  useEffect(() => {
    if (!isSmallOrMedium) return;

    const scrollContainer = isInDrawer ? externalScrollRef?.current : backgroundSquareRef.current;
    if (!scrollContainer) return;

    const handleContainerScroll = () => {
      const currentScrollY = scrollContainer.scrollTop;

      // Parallax effect
      if (bgSquare) {
        setParallaxScrollY(currentScrollY * 0.5);
      }

      // Calculate title banner opacity
      if (bgSquare && clearLogoContainerRef.current) {
        const containerTop = scrollContainer.getBoundingClientRect().top;
        const logoRect = clearLogoContainerRef.current.getBoundingClientRect();
        const logoTopRelativeToContainer = logoRect.top - containerTop;

        const fadeStartPoint = 50;
        const fadeEndPoint = -30;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (logoTopRelativeToContainer <= fadeStartPoint) {
          const progress = (fadeStartPoint - logoTopRelativeToContainer) / fadeRange;
          setMobileTitleBannerOpacity(Math.min(1, Math.max(0, progress)));
        } else {
          setMobileTitleBannerOpacity(0);
        }
      } else if (stillRef.current) {
        const stillRect = stillRef.current.getBoundingClientRect();
        const fadeStartPoint = 100;
        const fadeEndPoint = 0;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (stillRect.top <= fadeStartPoint) {
          const progress = (fadeStartPoint - stillRect.top) / fadeRange;
          setMobileTitleBannerOpacity(Math.min(1, Math.max(0, progress)));
        } else {
          setMobileTitleBannerOpacity(0);
        }
      }
    };

    scrollContainer.addEventListener('scroll', handleContainerScroll, { passive: true });
    handleContainerScroll();
    return () => scrollContainer.removeEventListener('scroll', handleContainerScroll);
  }, [isSmallOrMedium, bgSquare, isInDrawer, externalScrollRef]);

  // Desktop scroll handler for parallax backdrop and sticky header
  useEffect(() => {
    if (isInDrawer || isSmallOrMedium) return;

    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          setScrollY(window.scrollY);

          // Desktop sticky header
          if (stillRef.current) {
            const stillRect = stillRef.current.getBoundingClientRect();
            const stillHeight = stillRect.height;
            const stillMidpoint = stillRect.top + (stillHeight / 2);
            const headerHeight = 64;
            setShowStickyBanner(stillMidpoint < headerHeight);
          }

          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isSmallOrMedium, isInDrawer]);

  const handleGoBack = useCallback(() => {
    if (onBack) {
      onBack();
    } else {
      navigate(-1);
    }
  }, [navigate, onBack]);

  // Handle Escape key (skip in drawer mode)
  useEffect(() => {
    if (isInDrawer) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.fullscreenElement) {
        handleGoBack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isInDrawer, handleGoBack]);

  const handleCloseButton = useCallback(() => {
    if (isInDrawer && onBack) {
      onBack();
    } else {
      navigate(originFromState || '/', { state: restoreScrollState });
    }
  }, [navigate, isInDrawer, onBack, originFromState]);

  const handleGoToSeason = useCallback(() => {
    if (isInDrawer && onNavigate) {
      onNavigate('season', tvShowId, tvShow || undefined, seasonNumber);
    } else {
      navigate(`/tv/${tvShowId}/season/${seasonNumber}`, {
        state: { tvShowName: tvShow?.name, fromTVShow: true, origin: originFromState }
      });
    }
  }, [isInDrawer, onNavigate, tvShowId, tvShow, seasonNumber, navigate, originFromState]);

  const handleGoToShow = useCallback(() => {
    if (isInDrawer && onNavigate) {
      onNavigate('tvshow', tvShowId, tvShow || undefined);
    } else {
      navigate(`/tv/${tvShowId}`, {
        state: { tvShowName: tvShow?.name, origin: originFromState }
      });
    }
  }, [isInDrawer, onNavigate, tvShowId, tvShow, navigate, originFromState]);

  // Episode selector drawer/dropdown handlers
  const openEpisodeDrawer = () => {
    setIsEpisodeSelectorOpen(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsEpisodeDrawerAnimating(true);
      });
    });
  };

  const closeEpisodeDrawer = () => {
    setIsEpisodeDrawerAnimating(false);
    setTimeout(() => {
      setIsEpisodeSelectorOpen(false);
    }, 300);
  };

  const calculateEpisodeDropdownPosition = () => {
    if (episodeSelectorButtonRef.current) {
      const rect = episodeSelectorButtonRef.current.getBoundingClientRect();
      const dropdownWidth = 320;
      setEpisodeDropdownPosition({
        top: rect.bottom + 8,
        left: rect.left + (rect.width / 2) - (dropdownWidth / 2)
      });
    }
  };

  const toggleEpisodeSelector = () => {
    if (isSmallOrMedium) {
      if (isEpisodeSelectorOpen) {
        closeEpisodeDrawer();
      } else {
        openEpisodeDrawer();
      }
    } else {
      if (!isEpisodeSelectorOpen) {
        calculateEpisodeDropdownPosition();
      }
      setIsEpisodeSelectorOpen(!isEpisodeSelectorOpen);
    }
  };

  const handleEpisodeNavigation = (targetEpisodeNumber: number) => {
    if (isSmallOrMedium) {
      closeEpisodeDrawer();
    } else {
      setIsEpisodeSelectorOpen(false);
    }

    if (isInDrawer && onNavigate) {
      onNavigate('episode', tvShowId, tvShow || undefined, seasonNumber, targetEpisodeNumber);
    } else {
      navigate(`/tv/${tvShowId}/season/${seasonNumber}/episode/${targetEpisodeNumber}`, {
        state: { tvShowName: tvShow?.name, fromTVShow: true, origin: originFromState }
      });
    }
  };

  const handleGoToSeasonFromSelector = () => {
    if (isSmallOrMedium) {
      closeEpisodeDrawer();
    } else {
      setIsEpisodeSelectorOpen(false);
    }
    handleGoToSeason();
  };

  const handleGoToShowFromSelector = () => {
    if (isSmallOrMedium) {
      closeEpisodeDrawer();
    } else {
      setIsEpisodeSelectorOpen(false);
    }
    handleGoToShow();
  };

  // Close episode selector when clicking outside, scrolling, or resizing
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        episodeSelectorMenuRef.current &&
        !episodeSelectorMenuRef.current.contains(event.target as Node) &&
        episodeSelectorButtonRef.current &&
        !episodeSelectorButtonRef.current.contains(event.target as Node)
      ) {
        if (isSmallOrMedium) {
          closeEpisodeDrawer();
        } else {
          setIsEpisodeSelectorOpen(false);
        }
      }
    };

    const handleScroll = () => {
      if (!isSmallOrMedium && isEpisodeSelectorOpen) {
        setIsEpisodeSelectorOpen(false);
      }
    };

    if (isEpisodeSelectorOpen) {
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
  }, [isEpisodeSelectorOpen, isSmallOrMedium]);

  // Handle play button click
  const handlePlay = useCallback(() => {
    if (!watchStatus.plexRatingKey) return;
    setIsPlayerOpen(true);
  }, [watchStatus.plexRatingKey]);

  // Handle player close - invalidate cache to refresh UI
  const handlePlayerClose = useCallback(() => {
    setIsPlayerOpen(false);
    // Invalidate watch status cache to refresh progress bars
    invalidateWatchStatus();
  }, []);

  // Handle playback completion - show next episode modal
  const handlePlaybackComplete = useCallback(async () => {
    // Wait for cache invalidation to complete
    await new Promise(resolve => setTimeout(resolve, 300));

    // Calculate next episode (search all seasons for show-level next)
    if (tvShow?.seasons) {
      const next = calculateNextUnwatchedEpisode(tvShow.seasons, {
        seasonNumber: undefined  // Search all seasons for show-level next
      });

      if (next) {
        setNextEpisode(next);
        setShowNextEpisodeModal(true);
      }
    }
  }, [tvShow?.seasons]);

  // Handle play next episode from modal
  const handlePlayNext = useCallback(() => {
    if (!nextEpisode) return;

    setShowNextEpisodeModal(false);

    // Navigate to next episode and auto-play
    if (isInDrawer && onNavigate) {
      onNavigate('episode', tvShowId, tvShow || undefined, nextEpisode.seasonNumber, nextEpisode.episodeNumber);
    } else {
      navigate(`/tv/${tvShowId}/season/${nextEpisode.seasonNumber}/episode/${nextEpisode.episodeNumber}`, {
        state: { autoPlay: true, origin: originFromState }
      });
    }
  }, [nextEpisode, isInDrawer, onNavigate, tvShowId, tvShow, navigate, originFromState]);

  // Handle watch status toggle
  const handleToggleWatched = useCallback(async () => {
    if (!watchStatus.plexRatingKey || isTogglingWatched) return;

    setIsTogglingWatched(true);
    try {
      const newWatchedState = !effectiveIsWatched;
      await apiClient.setEpisodeWatchStatus(watchStatus.plexRatingKey, newWatchedState);
      // Invalidate movie batch watch status cache
      invalidateWatchStatus();
      // Invalidate client-side season cache so re-fetch gets fresh data from Plex
      await tvShowCache.invalidate(`tv-season:${tvShowId}:${seasonNumber}`);
      await tvShowCache.invalidate(`tv-episode:${tvShowId}:${seasonNumber}:${episodeNumber}`);
      // Re-fetch season data to get updated episode watch status
      const seasonData = await apiClient.getTVShowSeason(tvShowId, seasonNumber);
      setSeasonEpisodes(seasonData.episodes || []);
      const updatedEpisode = seasonData.episodes?.find(
        (ep: Episode) => ep.episode_number === episodeNumber
      );
      if (updatedEpisode) {
        setEpisode(updatedEpisode);
      }
    } catch (error) {
      console.error('Error toggling episode watched status:', error);
    } finally {
      setIsTogglingWatched(false);
    }
  }, [watchStatus.plexRatingKey, effectiveIsWatched, isTogglingWatched, tvShowId, seasonNumber, episodeNumber]);

  // Handle episode request
  const handleRequestEpisode = useCallback(async () => {
    if (!episode || !tvShow || isRequestLoading) return;

    const title = `${tvShow.name} - ${formatEpisodeLabel(seasonNumber, episodeNumber)}`;

    openProcessingModal(title, tvShow.poster_path || undefined, 'tv');
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating episode request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });

    setIsRequestLoading(true);
    try {
      const requestedEpisodes = { [seasonNumber]: [episodeNumber] };
      const episodeMetadata: { [seasonNumber: string]: { [episodeNumber: number]: { title?: string; airDate?: string } } } = {
        [seasonNumber.toString()]: {
          [episodeNumber]: {
            title: episode.name || undefined,
            airDate: episode.air_date || undefined
          }
        }
      };

      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode request...', status: 'processing' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ]
      });

      await addTVShowRequestWithAvailability({
        tvShowId,
        tvshow: tvShow,
        requestedEpisodes,
        episodeMetadata,
        notes: undefined
      });

      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode request...', status: 'completed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
        ]
      });

      await new Promise(resolve => setTimeout(resolve, 3000));

      const episodeRequestsResponse = await apiClient.getTVEpisodeRequests();
      const ourEpisode = episodeRequestsResponse.find(req =>
        req.tvshow.id === tvShowId && req.episodeNumber === episodeNumber
      );

      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode request...', status: 'completed' as const },
          { id: 'availability', label: 'Torrent availability checked', status: 'completed' as const }
        ],
        torrentAvailability: ourEpisode && (ourEpisode.torrent_count || 0) > 0 ? {
          count: ourEpisode.torrent_count || 0,
          healthScore: ourEpisode.torrent_health_score || 0,
          bestQuality: ourEpisode.torrent_best_quality || null,
          bestSeeders: ourEpisode.torrent_best_seeders || 0
        } : undefined,
        isComplete: true
      });

    } catch (err) {
      console.error('Error requesting episode:', err);
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode request...', status: 'error', errorMessage: requestFailureMessage(err) },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    } finally {
      setIsRequestLoading(false);
    }
  }, [episode, tvShow, isRequestLoading, tvShowId, seasonNumber, episodeNumber, openProcessingModal, updateProcessingModal, addTVShowRequestWithAvailability]);

  // Handle watchlist toggle (adds parent TV show)
  const handleToggleWatchlist = useCallback(async () => {
    if (!tvShowId || isTogglingWatchlist) return;
    const showName = tvShow?.name;
    if (!showName) return;
    setIsTogglingWatchlist(true);
    try {
      if (isOnWatchlist(tvShowId)) {
        const ratingKey = getRatingKey(tvShowId);
        if (ratingKey) await removeFromWatchlist(tvShowId);
      } else {
        await addToWatchlist(tvShowId, showName, 'show');
      }
    } finally {
      setIsTogglingWatchlist(false);
    }
  }, [tvShowId, isTogglingWatchlist, tvShow?.name, isOnWatchlist, getRatingKey, removeFromWatchlist, addToWatchlist]);

  if (loading) {
    return (
      <div className={`${isInDrawer ? 'min-h-[50vh]' : 'min-h-screen'} bg-plex-black text-white`}>
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
          <div className="flex items-center justify-center min-h-[400px]">
            <div className="animate-spin w-8 h-8 border-2 border-plex-orange border-t-transparent rounded-full"></div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !episode) {
    return (
      <div className={`${isInDrawer ? 'min-h-[50vh]' : 'min-h-screen'} bg-plex-black text-white`}>
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white mb-4">Episode Not Found</h1>
            <p className="text-gray-400 mb-6">{error || 'This episode could not be found.'}</p>
            <button
              onClick={handleGoBack}
              className="flex items-center space-x-2 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-md transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Go Back</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayTvShowName = initialTvShowName || tvShow?.name || 'TV Show';
  const episodeString = formatEpisodeString(seasonNumber, episodeNumber);

  // Merge season cast + episode guest stars, deduplicated by id
  const mergedCast = (() => {
    const seen = new Set<number>();
    const result: CastMember[] = [];
    for (const member of seasonCast) {
      if (!seen.has(member.id)) {
        seen.add(member.id);
        result.push(member);
      }
    }
    for (const member of (episode.guest_stars || [])) {
      if (!seen.has(member.id)) {
        seen.add(member.id);
        result.push(member);
      }
    }
    return result;
  })();

  const stillUrl = episode.still_path
    ? `https://image.tmdb.org/t/p/w780${episode.still_path}`
    : null;

  // Compute progress percentage for yellow progress bar
  const progressPercent = hasWatchProgress
    ? Math.min(100, Math.max(0, ((watchStatus.viewOffset || 0) / (watchStatus.duration || 1)) * 100))
    : 0;

  // Compute time remaining for display
  const timeRemaining = hasWatchProgress
    ? (() => {
        const remaining = Math.max(0, (watchStatus.duration || 0) - (watchStatus.viewOffset || 0));
        const remainingMinutes = Math.ceil(remaining / 60000);
        return `${remainingMinutes} min left`;
      })()
    : '';

  // Get backdrop URL from TV show - prefer bgSquare for consistency
  const backdropUrl = bgSquare || (tvShow?.backdrop_path
    ? (tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}`)
    : null);

  return (
    <div className={`bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative ${
      isInDrawer ? '' : isSmallOrMedium && bgSquare ? 'h-screen overflow-hidden' : 'min-h-screen'
    }`}>
      {/* Parallax Backdrop Background - Desktop only (mobile uses inline bgSquare hero) */}
      {!isInDrawer && !isSmallOrMedium && (
        <div
          className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
          style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
        >
          {backdropUrl ? (
            <img
              src={backdropUrl}
              alt={displayTvShowName}
              className={`w-full h-full object-cover object-top transition-opacity ease-in-out ${
                backdropLoaded ? 'opacity-100 duration-500' : 'opacity-0 duration-500'
              }`}
              style={{
                transform: `translateY(${-scrollY * 0.3 - 100}px) scale(1)`,
                transformOrigin: 'center top',
                filter: 'blur(3px)'
              }}
              onLoad={() => setBackdropLoaded(true)}
              onError={() => setBackdropLoaded(false)}
            />
          ) : (
            <div
              className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black"
              style={{ transform: `translateY(${-scrollY * 0.3}px)` }}
            />
          )}
          <div
            className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-plex-black via-plex-black/80 via-plex-black/50 to-plex-black/15"
            style={{
              transform: `translateY(${-scrollY * 0.3}px)`,
              height: '100%'
            }}
          />
        </div>
      )}

      {/* Sticky Banner - Hidden on mobile/tablet and in drawer mode */}
      {!isInDrawer && episode && (
        <div
          className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
            showStickyBanner ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          style={fixedWithRightStyle}
        >
          <div className="w-full px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center justify-between min-w-0">
              <div className="flex items-center space-x-4 min-w-0 flex-1">
                <div className="flex-shrink-0">
                  {stillUrl ? (
                    <img
                      src={stillUrl}
                      alt={episode.name}
                      className="w-20 h-12 object-cover rounded border border-gray-600"
                    />
                  ) : (
                    <div className="w-20 h-12 bg-plex-gray rounded border border-gray-600 flex items-center justify-center">
                      <Drama className="w-6 h-6 text-gray-500" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 overflow-hidden">
                  <h1 className="text-lg font-bold text-white truncate mb-1">
                    {displayTvShowName} - {episodeString}
                  </h1>
                  <div className="flex items-center gap-3 text-sm text-gray-400 flex-wrap">
                    <span className="whitespace-nowrap truncate">{episode.name}</span>
                    {episode.runtime && (
                      <span className="whitespace-nowrap">{formatRuntime(episode.runtime)}</span>
                    )}
                    {watchStatus.isWatched && (
                      <span className="px-2 py-1 rounded text-xs font-medium bg-green-900/50 border border-green-600 text-green-300 whitespace-nowrap">
                        Watched
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-2 flex-shrink-0 ml-4">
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

      {/* Mobile Title Banner - Only when not in drawer */}
      {!isInDrawer && isSmallOrMedium && mobileTitleBannerOpacity > 0 && (
        <div
          className="fixed top-[calc(var(--app-header-offset)+2rem)] left-0 right-0 z-[200] bg-black/40 border-b border-white/10 shadow-lg px-4 py-3 rounded-t-3xl overflow-hidden"
          style={{
            opacity: mobileTitleBannerOpacity,
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)'
          }}
        >
          <h1
            className="text-base font-semibold text-white text-center truncate transition-transform duration-150 ease-out"
            style={{ transform: `translateY(${8 * (1 - mobileTitleBannerOpacity)}px)` }}
          >
            {displayTvShowName} - {episodeString}
          </h1>
        </div>
      )}

      {/* Mobile Navigation Buttons - Only when not in drawer */}
      {!isInDrawer && isSmallOrMedium && (
        <div className="fixed top-[calc(var(--app-header-offset)+2.25rem)] left-4 right-4 z-[201] flex items-center justify-between pointer-events-none">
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

      {/* Content */}
      <div className={`relative z-10 ${isInDrawer ? '' : ''}`}>
        {/* Header spacer - hidden on mobile/tablet when bgSquare, and in drawer */}
        {!isInDrawer && <div className={`relative h-32 sm:h-40 z-20 ${isSmallOrMedium && bgSquare ? 'hidden' : ''} hidden lg:block`}></div>}

        <div
          className={`relative z-20 ${
            isInDrawer
              ? 'h-full overflow-y-auto'
              : isSmallOrMedium && bgSquare
                ? 'fixed inset-0 top-24 overflow-hidden'
                : ''
          }`}
        >
          <div
            ref={backgroundSquareRef}
            className={isSmallOrMedium && bgSquare && !isInDrawer ? 'h-[calc(100dvh-6rem)] overflow-y-auto overscroll-y-contain rounded-t-3xl' : ''}
          >
            {/* BackgroundSquare with ClearLogo - Mobile/Tablet parallax hero */}
            {isSmallOrMedium && bgSquare && (
              <div className={`relative overflow-hidden ${isInDrawer ? '' : 'rounded-t-3xl'}`}>
                <img
                  ref={backgroundSquareImgRef}
                  src={bgSquare}
                  alt={`${tvShow?.name || 'TV Show'} - ${episodeString}`}
                  className={`w-full aspect-square object-cover object-center transition-opacity duration-300 ease-in-out ${
                    backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    transform: `translateY(${parallaxScrollY}px)`,
                    display: 'block',
                    willChange: 'transform, opacity'
                  }}
                  onLoad={() => {
                    setTimeout(() => setBackgroundSquareLoaded(true), 50);
                  }}
                  onError={() => setBackgroundSquareLoaded(false)}
                />

                <div
                  className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent"
                  style={{ pointerEvents: 'none' }}
                />

                <div ref={clearLogoContainerRef} className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4 z-10">
                  {tvShow?.clearLogo && tvShow.clearLogo.trim() !== '' && !clearLogoLoadError ? (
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
                  ) : (
                    <h1
                      className={`text-2xl sm:text-3xl font-bold text-white text-center leading-tight transition-opacity duration-300 ease-in-out ${
                        backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                      style={{ textShadow: '0 2px 8px rgba(0, 0, 0, 0.8), 0 4px 16px rgba(0, 0, 0, 0.6)' }}
                    >
                      {tvShow?.name || 'TV Show'}
                    </h1>
                  )}

                  <button
                    ref={episodeSelectorButtonRef}
                    onClick={toggleEpisodeSelector}
                    className={`flex items-center gap-1.5 mt-3 text-white/90 hover:text-white transition-all duration-200 ${
                      backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{ textShadow: '0 2px 4px rgba(0, 0, 0, 0.8)' }}
                  >
                    <span className="font-semibold text-base">{episode.name}</span>
                    <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isEpisodeSelectorOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>
            )}

            {/* Main content section with glass panel */}
            <div className={`relative ${isInDrawer ? '' : 'max-w-7xl mx-auto'} px-4 sm:px-6 lg:px-8 pb-8 ${
              isSmallOrMedium && bgSquare
                ? 'pt-2 bg-white/[0.02] backdrop-blur-2xl'
                : !isInDrawer
                  ? 'mt-8 pt-8 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl'
                  : ''
            }`}>
              {/* Navigation Buttons - Upper right of glass panel, hidden on mobile/tablet and in drawer */}
              {!isInDrawer && (
                <div className="absolute top-4 right-4 flex items-center space-x-2 z-30 hidden lg:flex">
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
              )}

              {/* Desktop Two-Column Layout */}
              {useDesktopLayout ? (
            <>
            <div className="grid grid-cols-[2fr_3fr] gap-8">
              {/* Left Column - Thumbnail */}
              <div ref={stillRef} className="relative group">
                <div className="aspect-video relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
                  {stillUrl ? (
                    <img
                      src={stillUrl}
                      alt={episode.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-plex-gray to-plex-black">
                      <Drama className="w-16 h-16 text-gray-600" />
                    </div>
                  )}

                  {/* Watch Progress Indicator */}
                  {watchStatus.isWatched && (
                    <WatchedIndicator
                      isEpisodeWatched={watchStatus.isWatched}
                      className="absolute top-1.5 left-1.5 z-[5]"
                      size="small"
                    />
                  )}

                  {/* Gradient overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />

                  {/* Play button overlay */}
                  {isStreamingEnabled && watchStatus.plexRatingKey && (
                    <div className="absolute inset-0 flex items-center justify-center z-[6] opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/40">
                      <button
                        onClick={handlePlay}
                        onMouseEnter={() => setIsPlayButtonHovered(true)}
                        onMouseLeave={() => setIsPlayButtonHovered(false)}
                        className={`rounded-full p-4 transition-all duration-200 ${
                          isPlayButtonHovered
                            ? 'bg-plex-orange scale-110'
                            : 'bg-transparent ring-2 ring-inset ring-white'
                        }`}
                        aria-label={`Play ${episode.name}`}
                      >
                        <Play
                          className={`h-8 w-8 ml-0.5 transition-colors duration-200 ${
                            isPlayButtonHovered ? 'text-black' : 'text-white'
                          }`}
                          fill="currentColor"
                        />
                      </button>
                    </div>
                  )}

                  {/* Yellow progress bar for partially watched */}
                  {hasWatchProgress && (
                    <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gray-800/80 rounded-b-lg overflow-hidden z-[10]">
                      <div
                        className="h-full bg-yellow-500"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Time remaining label under image */}
                {hasWatchProgress && (
                  <div className="mt-2 text-sm text-gray-400 text-center">
                    {timeRemaining}
                  </div>
                )}
              </div>

              {/* Right Column - Metadata */}
              <div className="space-y-4 min-w-0">
                {/* Show title (large, bold) */}
                <h1 className="text-2xl lg:text-3xl font-bold text-white">
                  <button
                    onClick={handleGoToShow}
                    className="hover:text-plex-orange transition-colors"
                  >
                    {displayTvShowName}
                  </button>
                </h1>

                {/* Episode title (clickable selector) */}
                <button
                  ref={episodeSelectorButtonRef}
                  onClick={toggleEpisodeSelector}
                  className="flex items-center gap-2 text-lg lg:text-xl text-gray-300 hover:text-white transition-colors group"
                >
                  <span>{episode.name}</span>
                  <ChevronDown className={`w-5 h-5 opacity-60 group-hover:opacity-100 transition-all duration-200 ${isEpisodeSelectorOpen ? 'rotate-180' : ''}`} />
                </button>

                {/* Season/Episode info + time remaining */}
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-300">
                  <span className="text-gray-400">Season {seasonNumber} Episode {episodeNumber}</span>
                  {hasWatchProgress && (
                    <>
                      <span className="text-gray-500">-</span>
                      <span className="text-gray-400">{timeRemaining}</span>
                    </>
                  )}
                </div>

                {/* Air date + runtime + content rating */}
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
                  {episode.air_date && (
                    <span>{displayAirDate(episode.air_date)}</span>
                  )}
                  {episode.runtime && (
                    <>
                      {episode.air_date && <span className="text-gray-500">-</span>}
                      <span>{formatRuntime(episode.runtime)}</span>
                    </>
                  )}
                  {tvShow?.content_rating && (
                    <>
                      <span className="text-gray-500">-</span>
                      <span>{tvShow.content_rating}</span>
                    </>
                  )}
                </div>

                {/* Action Buttons - Play, Watch Toggle, and Watchlist */}
                {watchStatus.isAvailableOnPlex && (
                  <div className="flex items-center gap-4 pt-2">
                    {/* Play Button */}
                    {renderPlayButton()}

                    {/* Mark as Watched Toggle */}
                    {watchStatus.plexRatingKey && (
                      <button
                        onClick={handleToggleWatched}
                        disabled={isTogglingWatched}
                        className="p-2 rounded-md text-white hover:text-gray-300 hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title={effectiveIsWatched ? 'Mark as Unwatched' : 'Mark as Watched'}
                      >
                        {isTogglingWatched ? (
                          <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                        ) : effectiveIsWatched ? (
                          <CheckCircleWatched className="h-5 w-5" />
                        ) : (
                          <CheckCircleUnwatched className="h-5 w-5" />
                        )}
                      </button>
                    )}

                    {/* Watchlist Toggle (adds parent TV show) */}
                    {user?.hasPlexToken && (
                      <button
                        onClick={handleToggleWatchlist}
                        disabled={isTogglingWatchlist}
                        className={`p-2 rounded-md transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${
                          isOnWatchlist(tvShowId)
                            ? 'text-plex-orange hover:text-orange-300'
                            : 'text-white hover:text-plex-orange hover:bg-white/10'
                        }`}
                        title={isOnWatchlist(tvShowId) ? 'Remove from Watchlist' : 'Add to Watchlist'}
                      >
                        {isTogglingWatchlist ? (
                          <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                        ) : isOnWatchlist(tvShowId) ? (
                          <BookmarkFilled className="h-5 w-5" />
                        ) : (
                          <Bookmark className="h-5 w-5" />
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Episode Overview */}
                {episode.overview && (
                  <div className="pt-2">
                    <p className="text-gray-300 text-base leading-relaxed">
                      {episode.overview}
                    </p>
                  </div>
                )}

              </div>
            </div>

            {/* Cast - Full width below the two-column layout */}
            {mergedCast.length > 0 && (
              <div className="pt-4">
                <CastSection cast={mergedCast} title="Cast" />
              </div>
            )}
            </>
          ) : (
            /* Mobile/Drawer Vertical Stack Layout */
            <>
              {/* Episode Still / Thumbnail - hidden on mobile when bgSquare hero is shown */}
              {!(isSmallOrMedium && bgSquare) && (
                <div ref={stillRef} className="relative w-full mb-6">
                  <div className="aspect-video relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
                    {stillUrl ? (
                      <img
                        src={stillUrl}
                        alt={episode.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-plex-gray to-plex-black">
                        <Drama className="w-16 h-16 text-gray-600" />
                      </div>
                    )}

                    {/* Watch Progress Indicator */}
                    {watchStatus.isWatched && (
                      <WatchedIndicator
                        isEpisodeWatched={watchStatus.isWatched}
                        className="absolute top-1.5 left-1.5 z-[5]"
                        size="small"
                      />
                    )}

                    {/* Gradient overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />

                    {/* Play button overlay - always visible on mobile/tablet */}
                    {isStreamingEnabled && watchStatus.plexRatingKey && (
                      <div className="absolute inset-0 flex items-center justify-center z-[6]">
                        <button
                          onClick={handlePlay}
                          className="rounded-full p-4 bg-plex-orange/90 active:bg-plex-orange active:scale-95 transition-all duration-200 shadow-lg"
                          aria-label={`Play ${episode.name}`}
                        >
                          <Play
                            className="h-8 w-8 ml-0.5 text-black"
                            fill="currentColor"
                          />
                        </button>
                      </div>
                    )}

                    {/* Yellow progress bar for partially watched */}
                    {hasWatchProgress && (
                      <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gray-800/80 rounded-b-lg overflow-hidden z-[10]">
                        <div
                          className="h-full bg-yellow-500"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Time remaining label under image */}
                  {hasWatchProgress && (
                    <div className="mt-2 text-sm text-gray-400 text-center">
                      {timeRemaining}
                    </div>
                  )}
                </div>
              )}

              {/* Episode Info */}
              <div className={`${isSmallOrMedium && bgSquare ? 'space-y-2' : 'space-y-6'} min-w-0`}>
                {/* Title and Episode Number - hidden when bgSquare hero shows it */}
                <div className={`space-y-2 ${isSmallOrMedium && bgSquare ? 'hidden' : ''}`}>
                  <button
                    ref={!episodeSelectorButtonRef.current ? episodeSelectorButtonRef : undefined}
                    onClick={toggleEpisodeSelector}
                    className="flex items-center gap-2 text-3xl sm:text-4xl font-bold text-white hover:text-gray-200 transition-colors group"
                  >
                    <span>{episode.name}</span>
                    <ChevronDown className={`w-6 h-6 opacity-60 group-hover:opacity-100 transition-all duration-200 flex-shrink-0 ${isEpisodeSelectorOpen ? 'rotate-180' : ''}`} />
                  </button>

                  <div className="flex flex-wrap items-center gap-2 text-sm text-gray-300">
                    <button
                      onClick={handleGoToShow}
                      className="hover:text-plex-orange transition-colors"
                    >
                      {displayTvShowName}
                    </button>
                    <span className="text-gray-500">-</span>
                    <span className="font-semibold text-plex-orange">{episodeString}</span>
                  </div>
                </div>

                {/* Episode Metadata */}
                <div className={`flex flex-wrap items-center gap-3 text-sm text-gray-300 ${isSmallOrMedium && bgSquare ? 'justify-center' : ''}`}>
                  <span>S{seasonNumber} &middot; E{episodeNumber}</span>
                  {episode.air_date && (
                    <>
                      <span className="text-gray-500">-</span>
                      <div className="flex items-center space-x-1.5">
                        {getEpisodeCountdownText(episode.air_date) && (
                          <CalendarClock className="w-4 h-4 text-gray-400" />
                        )}
                        <span>{displayAirDate(episode.air_date)}</span>
                      </div>
                    </>
                  )}

                  {episode.runtime && (
                    <>
                      <span className="text-gray-500">-</span>
                      <div className="flex items-center space-x-2">
                        <Clock className="w-4 h-4" />
                        <span>{formatRuntime(episode.runtime)}</span>
                      </div>
                    </>
                  )}

                  {isValidTmdbRating(episode.vote_average) && (
                    <>
                      <span className="text-gray-500">-</span>
                      <div className="flex items-center space-x-2">
                        <TMDBIcon className="w-8 h-8" />
                        <span>{formatTmdbRatingAsPercentage(episode.vote_average)}</span>
                      </div>
                    </>
                  )}

                  {watchStatus.isWatched && (
                    <>
                      <span className="text-gray-500">-</span>
                      <span className="px-2 py-1 rounded text-xs font-medium bg-green-900/50 border border-green-600 text-green-300">
                        Watched
                      </span>
                    </>
                  )}
                </div>

                {/* Action Buttons - Play/Request, Watch Toggle, and Watchlist */}
                {watchStatus.isAvailableOnPlex ? (
                  <div className={`flex flex-col gap-3 pt-2 ${isSmallOrMedium && bgSquare ? 'items-center' : ''}`}>
                    {/* Play Button - full width on mobile bgSquare layout */}
                    {renderPlayButton(isSmallOrMedium && bgSquare ? 'w-full' : undefined)}

                    {/* Circle action buttons row */}
                    <div className="flex gap-6 justify-center">
                      {/* Mark as Watched Toggle */}
                      {watchStatus.plexRatingKey && (
                        <div className="flex flex-col items-center">
                          <button
                            onClick={handleToggleWatched}
                            disabled={isTogglingWatched}
                            className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border disabled:opacity-50 disabled:cursor-not-allowed ${
                              effectiveIsWatched
                                ? 'bg-white/20 border-white/30 text-white hover:bg-white/30'
                                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                            }`}
                            title={effectiveIsWatched ? 'Mark as Unwatched' : 'Mark as Watched'}
                          >
                            {isTogglingWatched ? (
                              <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full" />
                            ) : effectiveIsWatched ? (
                              <CheckCircleWatched className="h-5 w-5" />
                            ) : (
                              <CheckCircleUnwatched className="h-5 w-5" />
                            )}
                          </button>
                          <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
                            {isTogglingWatched ? 'Updating...' : effectiveIsWatched ? 'Mark Unwatched' : 'Mark Watched'}
                          </span>
                        </div>
                      )}

                      {/* Watchlist Toggle (adds parent TV show) */}
                      {user?.hasPlexToken && (
                        <div className="flex flex-col items-center">
                          <button
                            onClick={handleToggleWatchlist}
                            disabled={isTogglingWatchlist}
                            className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border disabled:opacity-50 ${
                              isOnWatchlist(tvShowId)
                                ? 'bg-orange-500/20 border-orange-400/40 text-plex-orange hover:bg-orange-500/30'
                                : 'bg-white/10 border-white/20 text-white hover:bg-white/20 hover:border-white/30'
                            }`}
                            title={isOnWatchlist(tvShowId) ? 'Remove from Watchlist' : 'Add to Watchlist'}
                          >
                            {isTogglingWatchlist ? (
                              <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full" />
                            ) : isOnWatchlist(tvShowId) ? (
                              <BookmarkFilled className="h-5 w-5" />
                            ) : (
                              <Bookmark className="h-5 w-5" />
                            )}
                          </button>
                          <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
                            {isOnWatchlist(tvShowId) ? 'Watchlisted' : 'Watchlist'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : user && (
                  <div className="pt-2">
                    <Button
                      variant="primary"
                      onClick={handleRequestEpisode}
                      disabled={isRequestLoading || tvRequestsLoading || isEpisodeRequested(tvShowId, seasonNumber, episodeNumber)}
                      className={isSmallOrMedium && bgSquare ? 'w-full' : ''}
                    >
                      {isRequestLoading ? (
                        <>
                          <div className="animate-spin w-4 h-4 border-2 border-white border-t-transparent rounded-full mr-2" />
                          Requesting...
                        </>
                      ) : isEpisodeRequested(tvShowId, seasonNumber, episodeNumber) ? (
                        'Episode Requested'
                      ) : (
                        'Request Episode'
                      )}
                    </Button>
                  </div>
                )}

                {/* Episode Overview */}
                {episode.overview && (
                  <div>
                    <h2 className="text-xl font-semibold text-white mb-3">Overview</h2>
                    <p className="text-gray-300 text-base leading-relaxed">
                      {episode.overview}
                    </p>
                  </div>
                )}

                {/* Cast */}
                {mergedCast.length > 0 && (
                  <div className="pt-4">
                    <CastSection cast={mergedCast} title="Cast" />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      </div>
      </div>

      {/* Plex Player Modal - rendered via portal to escape drawer stacking context */}
      {watchStatus.plexRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={isPlayerOpen}
          onClose={handlePlayerClose}
          ratingKey={watchStatus.plexRatingKey}
          title={`${displayTvShowName} - ${episodeString}`}
          subtitle={episode.name}
          clearLogo={tvShow?.clearLogo || undefined}
          onPlaybackComplete={handlePlaybackComplete}
        />,
        document.body
      )}

      {/* Next Episode Modal */}
      <NextEpisodeModal
        isOpen={showNextEpisodeModal}
        onClose={() => setShowNextEpisodeModal(false)}
        onPlayNext={handlePlayNext}
        nextEpisode={nextEpisode}
        showTitle={displayTvShowName}
      />

      {/* Episode Selector - Mobile/Tablet Bottom Drawer */}
      {isEpisodeSelectorOpen && isSmallOrMedium && createPortal(
        <div className="fixed inset-0 z-[9999]">
          <div
            className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${
              isEpisodeDrawerAnimating ? 'opacity-100' : 'opacity-0'
            }`}
            onClick={closeEpisodeDrawer}
          />
          <div
            ref={episodeSelectorMenuRef}
            className={`absolute bottom-0 left-0 right-0 bg-gray-900/80 backdrop-blur-xl border-t border-white/10 rounded-t-2xl shadow-2xl transform transition-transform duration-300 ease-out max-h-[85vh] flex flex-col ${
              isEpisodeDrawerAnimating ? 'translate-y-0' : 'translate-y-full'
            }`}
          >
            <div className="flex justify-center pt-3 pb-2 flex-shrink-0">
              <div className="w-10 h-1 bg-gray-600 rounded-full" />
            </div>

            <div className="px-4 pb-3 border-b border-gray-700/50 flex-shrink-0">
              <h3 className="text-lg font-semibold text-white text-center">
                Season {seasonNumber}
              </h3>
            </div>

            <div className="px-4 py-3 overflow-y-auto flex-1">
              {seasonEpisodes
                .sort((a, b) => a.episode_number - b.episode_number)
                .map((ep) => {
                  const isCurrentEpisode = ep.episode_number === episodeNumber;
                  const epWatched = ep.watchStatus?.isWatched;
                  return (
                    <button
                      key={ep.id}
                      onClick={() => handleEpisodeNavigation(ep.episode_number)}
                      disabled={isCurrentEpisode}
                      className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl mb-2 transition-colors ${
                        isCurrentEpisode
                          ? 'bg-plex-orange/20 cursor-default'
                          : 'bg-white/5 hover:bg-white/10 active:bg-white/15'
                      }`}
                    >
                      <div className="w-[5.25rem] h-12 flex-shrink-0 rounded overflow-hidden bg-gray-800 relative">
                        {ep.still_path ? (
                          <img
                            src={`https://image.tmdb.org/t/p/w185${ep.still_path}`}
                            alt={ep.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-600">
                            <Drama className="w-4 h-4" />
                          </div>
                        )}
                        <div className={`absolute top-0 right-0 px-1.5 py-0.5 text-[10px] font-bold rounded-bl ${isCurrentEpisode ? 'bg-plex-orange text-black' : 'bg-black/80 text-white'}`}>
                          E{ep.episode_number}
                        </div>
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <div className={`font-medium truncate ${isCurrentEpisode ? 'text-plex-orange' : 'text-white'}`}>
                          {ep.name}
                        </div>
                        <div className="flex items-center gap-2 text-sm text-gray-400">
                          {ep.runtime && <span>{ep.runtime}m</span>}
                          {epWatched && (
                            <span className="text-green-400 text-xs">Watched</span>
                          )}
                        </div>
                      </div>
                      {isCurrentEpisode && (
                        <div className="text-xs text-plex-orange font-medium px-2 py-1 bg-plex-orange/10 rounded flex-shrink-0">
                          Current
                        </div>
                      )}
                    </button>
                  );
                })}
            </div>

            <div className="px-4 py-4 border-t border-gray-700/50 flex-shrink-0 flex gap-2">
              <button
                onClick={handleGoToSeasonFromSelector}
                className="flex-1 py-3 bg-white/10 hover:bg-white/15 text-white font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                Go to Season {seasonNumber}
              </button>
              <button
                onClick={handleGoToShowFromSelector}
                className="flex-1 py-3 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Home className="w-4 h-4" />
                Go to Show
              </button>
            </div>

            <div className="h-safe-area-inset-bottom" />
          </div>
        </div>,
        document.body
      )}

      {/* Episode Selector - Desktop Dropdown */}
      {isEpisodeSelectorOpen && !isSmallOrMedium && createPortal(
        <div
          ref={episodeSelectorMenuRef}
          className="fixed bg-gray-800/80 backdrop-blur-xl border border-white/10 rounded-lg shadow-xl z-[9999] max-h-[70vh] flex flex-col"
          style={{
            top: episodeDropdownPosition.top,
            left: episodeDropdownPosition.left,
            width: '320px'
          }}
        >
          <div className="px-4 py-3 border-b border-gray-700/50 flex-shrink-0">
            <h3 className="text-sm font-semibold text-white text-center">
              Season {seasonNumber}
            </h3>
          </div>

          <div className="py-2 overflow-y-auto flex-1">
            {seasonEpisodes
              .sort((a, b) => a.episode_number - b.episode_number)
              .map((ep) => {
                const isCurrentEpisode = ep.episode_number === episodeNumber;
                const epWatched = ep.watchStatus?.isWatched;
                return (
                  <button
                    key={ep.id}
                    onClick={() => handleEpisodeNavigation(ep.episode_number)}
                    disabled={isCurrentEpisode}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      isCurrentEpisode
                        ? 'bg-plex-orange/20 cursor-default'
                        : 'hover:bg-gray-700'
                    }`}
                  >
                    <div className="w-[4.125rem] h-[2.625rem] flex-shrink-0 rounded overflow-hidden bg-gray-700 relative">
                      {ep.still_path ? (
                        <img
                          src={`https://image.tmdb.org/t/p/w185${ep.still_path}`}
                          alt={ep.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-500">
                          <Drama className="w-3.5 h-3.5" />
                        </div>
                      )}
                      <div className={`absolute top-0 right-0 px-1 py-px text-[9px] font-bold rounded-bl ${isCurrentEpisode ? 'bg-plex-orange text-black' : 'bg-black/80 text-white'}`}>
                        E{ep.episode_number}
                      </div>
                    </div>
                    <div className="flex-1 text-left min-w-0">
                      <div className={`text-sm font-medium truncate ${isCurrentEpisode ? 'text-plex-orange' : 'text-gray-200'}`}>
                        {ep.name}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-400">
                        {ep.runtime && <span>{ep.runtime}m</span>}
                        {epWatched && (
                          <span className="text-green-400">Watched</span>
                        )}
                      </div>
                    </div>
                    {isCurrentEpisode && (
                      <div className="text-[10px] text-plex-orange font-medium px-1.5 py-0.5 bg-plex-orange/10 rounded flex-shrink-0">
                        Current
                      </div>
                    )}
                  </button>
                );
              })}
          </div>

          <div className="px-3 py-2 border-t border-gray-700/50 flex-shrink-0 flex gap-1.5">
            <button
              onClick={handleGoToSeasonFromSelector}
              className="flex-1 py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              Go to Season {seasonNumber}
            </button>
            <button
              onClick={handleGoToShowFromSelector}
              className="flex-1 py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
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

EpisodeDetailsContent.displayName = 'EpisodeDetailsContent';
