import React, { useState, useEffect, useCallback, useRef } from 'react';
import { restoreScrollState } from '../../../shared/utils/navigationHistory';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { ArrowLeft, TMDBIcon, Home, Clock, X, Building2, ChevronDown } from '../../../shared/components/ui/icons';
import { createPortal } from 'react-dom';
import { TrailerIcon } from '../../../shared/components/ui/TrailerIcon';
import { TrailerModal } from '../../../shared/components/modals/TrailerModal';
import { useAuth } from '../../authentication/AuthContext';
import { useTVShowRequests } from '../../../shared/contexts/TVShowRequestContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { EpisodeList } from '../components/EpisodeList';
import { ZoomablePoster } from '../../../shared/components/ui/ZoomablePoster';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { Season, Episode, TVShow, Network, Movie } from '../../../shared/types';
import { ExternalLinksSplitButton } from '../../../shared/components/ui/ExternalLinksSplitButton';
import { getSeasonStatus, getSeasonStatusStyles, calculateSingleSeasonAvailability } from '../../../shared/utils/seasonUtils';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { PlexAvailabilityBadge } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { CastSection } from '../../../shared/components/layout/CastSection';
import { List } from '../../../shared/components/ui/icons';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { useHeaderHeight } from '../../../shared/hooks/useHeaderHeight';
import { NextEpisodeButton } from '../components/NextEpisodeButton';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Bookmark, BookmarkFilled } from '../../../shared/components/ui/icons';
import { useWatchlist } from '../../../shared/contexts/WatchlistContext';
import { REQUEST_STATUS_LABELS } from '../../../shared/utils/requestStatusLabels';
import { ReadyBadge } from '../../../shared/components/ui/ReadyBadge';
import { useShowReadySources } from '../contexts/DownloadingEpisodesContext';
import { requestFailureMessage } from '../../../shared/utils/requestFailureMessage';
import { seasonRequestLabel, isSeasonFullyOnPlex } from '../utils/seasonRequestLabel';

export interface SeasonDetailsContentProps {
  /** TV Show ID */
  tvShowId: number;
  /** Season number to display */
  seasonNumber: number;
  /** TV Show name (for display) */
  tvShowName?: string;
  /** Initial TV Show data */
  initialTVShow?: TVShow;
  /** Whether this content is rendered inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode (uses window scroll otherwise) */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback when back navigation is requested */
  onBack?: () => void;
  /** Callback for navigation within drawer */
  onNavigate?: (type: 'movie' | 'tvshow' | 'season', id: number, data?: Movie | TVShow, seasonNumber?: number) => void;
}

/**
 * SeasonDetailsContent - Reusable season details component
 *
 * This component contains all the rendering logic for season details
 * and can be used both in the SeasonDetailsPage and in the drawer.
 *
 * When `isInDrawer` is true:
 * - Uses scrollContainerRef for scroll tracking (instead of window)
 * - Skips breadcrumb updates
 * - Uses onNavigate callback for internal navigation
 * - Disables drag-to-dismiss (drawer has its own gestures)
 */
export const SeasonDetailsContent: React.FC<SeasonDetailsContentProps> = ({
  tvShowId,
  seasonNumber,
  tvShowName: initialTvShowName,
  initialTVShow,
  isInDrawer = false,
  scrollContainerRef: externalScrollRef,
  onBack,
  onNavigate,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Origin forwarding for full-page navigation
  const originFromState = (location.state as { origin?: string } | null)?.origin;
  const isAtDetailsRoot = !originFromState;

  const { user } = useAuth();
  const { addTVShowRequestWithAvailability, isEpisodeRequested, loading: tvRequestsLoading } = useTVShowRequests();
  const getShowReadySources = useShowReadySources();
  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();
  const { isOnWatchlist, addToWatchlist, removeFromWatchlist, getRatingKey } = useWatchlist();
  const [isTogglingWatchlist, setIsTogglingWatchlist] = useState(false);

  // Core state
  const [season, setSeason] = useState<Season | null>(null);
  const [tvShow, setTVShow] = useState<TVShow | null>(initialTVShow || null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selection state
  const [selectedEpisodes, setSelectedEpisodes] = useState<number[]>([]);
  const [isRequestLoading, setIsRequestLoading] = useState(false);
  const [isReadyToRequest, setIsReadyToRequest] = useState(false);

  // Visual state
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const internalScrollRef = useRef<HTMLDivElement>(null);

  // Next Episode player modal state
  const [isNextEpisodePlayerOpen, setIsNextEpisodePlayerOpen] = useState(false);
  const [nextEpisodeRatingKey, setNextEpisodeRatingKey] = useState<string | null>(null);
  const [nextEpisodeTitle, setNextEpisodeTitle] = useState<string>('');

  // Trailer modal state
  const [showTrailerModal, setShowTrailerModal] = useState(false);

  // Season selector drawer/dropdown state
  const [isSeasonSelectorOpen, setIsSeasonSelectorOpen] = useState(false);
  const [isSeasonDrawerAnimating, setIsSeasonDrawerAnimating] = useState(false);
  const [seasonDropdownPosition, setSeasonDropdownPosition] = useState({ top: 0, left: 0 });
  const seasonSelectorButtonRef = useRef<HTMLButtonElement>(null);
  const seasonSelectorMenuRef = useRef<HTMLDivElement>(null);

  // Viewport detection
  const { isMobile, isTablet } = useViewportDetection();
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();
  const isSmallOrMedium = isMobile || isTablet;
  const headerHeight = useHeaderHeight();

  // Mobile title banner opacity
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

  // Computed backgroundSquare value from TV show with backdrop_path fallback
  const bgSquare = React.useMemo(() => {
    // Primary: Use backgroundSquare if available
    if (tvShow?.backgroundSquare?.trim()) {
      return tvShow.backgroundSquare.trim();
    }
    // Fallback: Use backdrop_path formatted as TMDB URL
    if (tvShow?.backdrop_path) {
      return tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}`;
    }
    return null;
  }, [tvShow?.backgroundSquare, tvShow?.backdrop_path]);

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
      const dropdownWidth = 280;
      setSeasonDropdownPosition({
        top: rect.bottom + 8,
        left: rect.left + (rect.width / 2) - (dropdownWidth / 2)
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

    if (isInDrawer && onNavigate) {
      onNavigate('season', tvShowId, tvShow || undefined, selectedSeasonNumber);
    } else {
      navigate(`/tv/${tvShowId}/season/${selectedSeasonNumber}`, {
        state: { tvShowName: tvShow?.name, fromTVShow: true, origin: originFromState }
      });
    }
  };

  const handleGoToShow = () => {
    if (isSmallOrMedium) {
      closeSeasonDrawer();
    } else {
      setIsSeasonSelectorOpen(false);
    }

    if (isInDrawer && onNavigate) {
      onNavigate('tvshow', tvShowId, tvShow || undefined);
    } else {
      navigate(`/tv/${tvShowId}`, {
        state: { tvShowName: tvShow?.name, origin: originFromState }
      });
    }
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

  // Scroll listener for parallax effect and title banner opacity
  useEffect(() => {
    if (!isSmallOrMedium) return;

    const scrollContainer = isInDrawer ? externalScrollRef?.current : backgroundSquareRef.current;
    if (!scrollContainer) return;

    const handleContainerScroll = () => {
      const currentScrollY = scrollContainer.scrollTop;

      // Parallax effect
      if (bgSquare) {
        const parallaxOffset = currentScrollY * 0.5;
        setParallaxScrollY(parallaxOffset);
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
          const newOpacity = Math.min(1, Math.max(0, progress));
          setMobileTitleBannerOpacity(newOpacity);
        } else {
          setMobileTitleBannerOpacity(0);
        }
      } else if (posterRef.current) {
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
    };

    scrollContainer.addEventListener('scroll', handleContainerScroll, { passive: true });
    handleContainerScroll();

    return () => {
      scrollContainer.removeEventListener('scroll', handleContainerScroll);
    };
  }, [isSmallOrMedium, bgSquare, isInDrawer, externalScrollRef]);

  // Load season data
  useEffect(() => {
    const loadSeasonData = async () => {
      if (!tvShowId || seasonNumber === undefined) return;

      try {
        setLoading(true);
        setError(null);

        const [seasonData, tvShowData] = await Promise.all([
          apiClient.getTVShowSeason(tvShowId, seasonNumber),
          apiClient.enrichTVShow(tvShowId)
        ]);
        setSeason(seasonData);
        setTVShow(tvShowData);
        setEpisodes(seasonData.episodes || []);

        // Breadcrumb updates skipped in drawer mode

      } catch (err) {
        console.error('Error loading season data:', err);
        setError('Failed to load season details');
      } finally {
        setLoading(false);
      }
    };

    loadSeasonData();
  }, [tvShowId, seasonNumber]);

  // Handle scroll for parallax effects (desktop only when not in drawer)
  useEffect(() => {
    if (isInDrawer || isSmallOrMedium) return;

    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;
          setScrollY(currentScrollY);

          if (posterRef.current) {
            const posterRect = posterRef.current.getBoundingClientRect();
            const posterHeight = posterRect.height;
            const posterMidpoint = posterRect.top + (posterHeight / 2);
            const scrolledPastHalfPoster = posterMidpoint < headerHeight;
            setShowStickyBanner(scrolledPastHalfPoster);
          }

          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [isSmallOrMedium, headerHeight, isInDrawer]);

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
  }, [isInDrawer]);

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
      const isRequested = isEpisodeRequested(tvShowId, season.season_number, ep.episode_number);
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
      const requestedEpisodes = {
        [season.season_number]: selectedEpisodes
      };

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

      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'processing' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ]
      });

      await addTVShowRequestWithAvailability({
        tvShowId: tvShowId,
        tvshow: tvShow,
        requestedEpisodes,
        episodeMetadata,
        notes: undefined
      });

      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating episode requests...', status: 'completed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
        ]
      });

      await new Promise(resolve => setTimeout(resolve, 3000));

      const episodeRequestsResponse = await apiClient.getTVEpisodeRequests();
      const ourEpisodes = episodeRequestsResponse.filter(req =>
        req.tvshow.id === tvShowId &&
        selectedEpisodes.includes(req.episodeNumber)
      );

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

  const handleGoBack = useCallback(() => {
    if (onBack) {
      onBack();
    } else {
      navigate(-1);
    }
  }, [navigate, onBack]);

  const handleCloseButton = useCallback(() => {
    if (isInDrawer && onBack) {
      onBack();
    } else {
      navigate(originFromState || '/', { state: restoreScrollState });
    }
  }, [navigate, isInDrawer, onBack, originFromState]);

  // Update ready state when selected episodes change
  // This must be before early returns to follow Rules of Hooks
  // Button shows "Request # Episodes" if any episodes are selected, "Select All Episodes" if none
  useEffect(() => {
    setIsReadyToRequest(selectedEpisodes.length > 0);
  }, [selectedEpisodes]);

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
  }, []);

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

  if (error || !season) {
    return (
      <div className={`${isInDrawer ? 'min-h-[50vh]' : 'min-h-screen'} bg-plex-black text-white`}>
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white mb-4">Season Not Found</h1>
            <p className="text-gray-400 mb-6">{error || 'This season could not be found.'}</p>
            <Button onClick={handleGoBack} variant="secondary">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Go Back
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const seasonDisplayName = season.season_number === 0 ? 'Specials' : season.name;
  const displayTvShowName = initialTvShowName || tvShow?.name || 'TV Show';
  const availableEpisodes = episodes.filter(ep => {
    const isRequested = isEpisodeRequested(tvShowId, season.season_number, ep.episode_number);
    return !ep.isAvailableOnPlex && !isRequested;
  });
  const requestedEpisodes = episodes.filter(ep => {
    const isRequested = isEpisodeRequested(tvShowId, season.season_number, ep.episode_number);
    return !ep.isAvailableOnPlex && isRequested;
  });

  const hasRequestedEpisodes = requestedEpisodes.length > 0;
  // Wanted episodes here with a source: the same Ready pill as the cards (PLX-356).
  const seasonReady = hasRequestedEpisodes ? getShowReadySources(tvShowId, season.season_number) : null;
  // Nothing to request once the whole season is on Plex: the request button is hidden.
  const seasonFullyOnPlex = isSeasonFullyOnPlex(episodes);
  const backdropUrl = tvShow?.backdrop_path ? `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}` : null;

  const seasonAvailabilityState = calculateSingleSeasonAvailability(season, episodes);
  const availabilityData = seasonAvailabilityState !== 'unavailable' ? {
    status: seasonAvailabilityState as 'full' | 'partial' | 'loading',
    availableCount: episodes.filter(ep => ep.isAvailableOnPlex === true).length,
    totalCount: episodes.length
  } : undefined;

  return (
    <div className={`bg-gradient-to-b from-black/20 via-black/30 to-black/40 relative ${
      isInDrawer ? '' : isSmallOrMedium ? 'h-screen overflow-hidden' : 'min-h-[448px] sm:min-h-[576px] md:min-h-[640px] lg:min-h-[704px]'
    }`}>
      {/* Parallax Backdrop Background - Skip in drawer mode */}
      {!isInDrawer && (
        <div
          className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
          style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
        >
          {backdropUrl ? (
            <img
              src={backdropUrl}
              alt={seasonDisplayName}
              className={`w-full h-full object-cover object-top transition-opacity ease-in-out ${
                backdropLoaded ? 'opacity-100 duration-500' : 'opacity-0 duration-500'
              }`}
              style={{
                transform: isSmallOrMedium
                  ? 'translateY(-100px)'
                  : `translateY(${-scrollY * 0.3 - 100}px)`,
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
                transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`
              }}
            />
          )}
          <div
            className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-plex-black via-plex-black/80 via-plex-black/50 to-plex-black/15"
            style={{
              transform: isSmallOrMedium ? undefined : `translateY(${-scrollY * 0.3}px)`,
              height: '100%'
            }}
          />
        </div>
      )}

      {/* Sticky Banner - Hidden on mobile/tablet and in drawer mode */}
      {!isInDrawer && season && (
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
                  <FadeInPoster
                    posterPath={season.poster_path || null}
                    alt={seasonDisplayName}
                    className="w-12 h-16 object-cover rounded border border-gray-600"
                  />
                </div>

                <div className="flex-1 min-w-0 overflow-hidden">
                  <h1 className="text-lg font-bold text-white truncate mb-1">
                    {isInDrawer ? (
                      <span>{displayTvShowName}</span>
                    ) : (
                      <Link
                        to={`/tv/${tvShowId}`}
                        className="hover:underline transition-all"
                      >
                        {displayTvShowName}
                      </Link>
                    )}
                  </h1>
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

              <div className="flex items-center space-x-2 flex-shrink-0 ml-4">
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
            </div>
          </div>
        </div>
      )}

      <div className={`relative z-10 ${isInDrawer ? '' : ''}`}>
        {/* Header spacer - hidden on mobile/tablet and in drawer */}
        {!isInDrawer && <div className="relative h-32 sm:h-40 z-20 hidden lg:block"></div>}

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
              {displayTvShowName} - {seasonDisplayName}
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
        <div
          ref={internalScrollRef}
          className={`relative z-20 ${
            isInDrawer
              ? 'h-full overflow-y-auto'
              : isSmallOrMedium
                ? 'fixed inset-0 top-24 overflow-hidden'
                : ''
          }`}
        >
          <div
            ref={backgroundSquareRef}
            className={isSmallOrMedium && !isInDrawer ? 'h-[calc(100dvh-6rem)] overflow-y-auto overscroll-y-contain rounded-t-3xl' : ''}
          >
            {/* BackgroundSquare with ClearLogo - Mobile/Tablet only */}
            {isSmallOrMedium && bgSquare && (
              <div className={`relative overflow-hidden ${isInDrawer ? '' : 'rounded-t-3xl'}`}>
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

                <div
                  className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent"
                  style={{ pointerEvents: 'none' }}
                />

                <div ref={clearLogoContainerRef} className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4 z-10">
                  {/* ClearLogo - with fade transitions */}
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
                    /* Fallback: TV show title as text when no clearLogo available */
                    <h1
                      className={`text-2xl sm:text-3xl font-bold text-white text-center leading-tight transition-opacity duration-300 ease-in-out ${
                        backgroundSquareLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                      style={{
                        textShadow: '0 2px 8px rgba(0, 0, 0, 0.8), 0 4px 16px rgba(0, 0, 0, 0.6)',
                      }}
                    >
                      {tvShow?.name || 'TV Show'}
                    </h1>
                  )}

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
            <div className={`${isInDrawer ? '' : 'max-w-7xl mx-auto'} px-4 sm:px-6 lg:px-8 pb-8 ${
              isSmallOrMedium && bgSquare
                ? 'pt-4 bg-white/[0.02] backdrop-blur-2xl'
                : isSmallOrMedium
                  ? 'mt-32 pt-8 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl'
                  : 'mt-8 pt-8 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl'
            }`}>
              {/* Navigation Buttons - Hidden on mobile/tablet and in drawer */}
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

                {/* Season Info */}
                <div className={`flex-1 ${isSmallOrMedium && bgSquare ? 'space-y-2' : 'space-y-6'}`}>
                  {/* Title Group */}
                  <div ref={titleRef} className={`space-y-1 text-center lg:text-left ${bgSquare ? 'hidden lg:block' : ''}`}>
                    <h1 className="text-3xl sm:text-4xl font-bold text-white">
                      {isInDrawer ? (
                        <button onClick={handleGoToShow} className="hover:underline transition-all">
                          {displayTvShowName}
                        </button>
                      ) : (
                        <Link to={`/tv/${tvShowId}`} className="hover:underline transition-all">
                          {displayTvShowName}
                        </Link>
                      )}
                    </h1>

                    <button
                      ref={!isSmallOrMedium || !bgSquare ? seasonSelectorButtonRef : undefined}
                      onClick={toggleSeasonSelector}
                      className="flex items-center gap-2 text-xl sm:text-2xl font-medium text-gray-300 hover:text-white transition-colors group mx-auto lg:mx-0"
                    >
                      <span>{seasonDisplayName}</span>
                      <ChevronDown className={`w-5 h-5 opacity-60 group-hover:opacity-100 transition-all duration-200 ${isSeasonSelectorOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {/* Season Metadata */}
                  <div className="space-y-3 text-center lg:text-left">
                    <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 text-sm text-gray-300">
                      <div className="flex items-center space-x-2">
                        {season.air_date && <span className="whitespace-nowrap">{formatYear(season.air_date)}</span>}
                        {season.air_date && season.episode_count && <span className="text-gray-500">•</span>}
                        {season.episode_count && <span>{season.episode_count} Episodes</span>}
                      </div>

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
                    </div>

                    <div className={`flex flex-wrap items-center justify-center lg:justify-start gap-3 text-sm text-gray-300 ${bgSquare ? 'hidden lg:flex' : ''}`}>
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
                                showId={tvShowId}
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

                  {/* Mobile: Trailer + Watchlist circles */}
                  <div className="flex justify-center lg:hidden mb-6 gap-6">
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

                  {/* Desktop: Play + Trailer row */}
                  <div className="hidden lg:flex justify-start gap-3 mb-6">
                    {tvShow && season && (
                      <NextEpisodeButton
                        seasons={[season]}
                        seasonNumber={season.season_number}
                        showId={tvShowId}
                        onPlay={handlePlayNextEpisode}
                        context="season"
                        isLoading={seasonAvailabilityState === 'loading'}
                      />
                    )}
                    <button
                      onClick={() => setShowTrailerModal(true)}
                      className="flex items-center justify-center p-2 rounded-md text-white hover:text-plex-orange transition-all duration-200"
                      title="Play Trailer"
                    >
                      <TrailerIcon className="h-5 w-5" />
                    </button>
                    {user?.hasPlexToken && (
                      <button
                        onClick={handleToggleWatchlist}
                        disabled={isTogglingWatchlist}
                        className={`flex items-center justify-center p-2 rounded-md transition-all duration-200 disabled:opacity-50 ${
                          isOnWatchlist(tvShowId)
                            ? 'text-plex-orange hover:text-orange-300'
                            : 'text-white hover:text-plex-orange'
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

                  {season.overview && (
                    <p className="text-gray-300 text-base leading-relaxed max-w-3xl text-left mb-6">
                      {season.overview}
                    </p>
                  )}

                  {/* External Links - M3 Split Button */}
                  {tvShow && (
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

                  {tvShow?.networks && tvShow.networks.length > 0 && (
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
                  <div className="hidden lg:block pt-4 pb-2">
                    {!seasonFullyOnPlex && (
                      <Button
                        variant={availableEpisodes.length === 0 ? 'secondary' : 'primary'}
                        onClick={handleRequestSeason}
                        disabled={isRequestLoading || tvRequestsLoading || availableEpisodes.length === 0}
                        className="w-full flex items-center justify-center space-x-2"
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
                </div>
              </div>
            </div>

            {/* Flex container for Cast and Episodes */}
            <div className="flex flex-col">
              {season?.cast && season.cast.length > 0 && (
                <div className={`order-2 ${isInDrawer ? '' : 'max-w-7xl mx-auto'} w-full px-4 sm:px-6 lg:px-8 bg-white/[0.02] backdrop-blur-2xl pt-8 pb-8 border-b border-white/5`}>
                  <CastSection cast={season.cast} />
                </div>
              )}

              <div className={`order-1 ${isInDrawer ? '' : 'max-w-7xl mx-auto'} w-full px-4 sm:px-6 lg:px-8 bg-white/[0.05] backdrop-blur-2xl border-b border-white/10 shadow-2xl ${isInDrawer ? '' : 'rounded-b-3xl'} pt-0 pb-4`}>
                <div className="space-y-6">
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
                              episodes.forEach(episode => {
                                const isRequested = isEpisodeRequested(tvShowId, season.season_number, episode.episode_number);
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

                  <EpisodeList
                    episodes={episodes}
                    selectedEpisodes={selectedEpisodes}
                    seasonNumber={season.season_number}
                    tvShowId={tvShowId}
                    onEpisodeSelect={user ? handleEpisodeSelect : undefined}
                    loading={false}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Trailer Modal - rendered via portal to escape drawer stacking context */}
      {createPortal(
        <TrailerModal
          isOpen={showTrailerModal}
          onClose={() => setShowTrailerModal(false)}
          contentId={String(tvShowId)}
          contentTitle={tvShow?.name || ''}
          contentType="tv"
        />,
        document.body
      )}

      {/* Next Episode Player Modal - rendered via portal */}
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
          <div
            className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${
              isSeasonDrawerAnimating ? 'opacity-100' : 'opacity-0'
            }`}
            onClick={closeSeasonDrawer}
          />
          <div
            ref={seasonSelectorMenuRef}
            className={`absolute bottom-0 left-0 right-0 bg-gray-900 rounded-t-2xl shadow-2xl transform transition-transform duration-300 ease-out max-h-[85vh] flex flex-col ${
              isSeasonDrawerAnimating ? 'translate-y-0' : 'translate-y-full'
            }`}
          >
            <div className="flex justify-center pt-3 pb-2 flex-shrink-0">
              <div className="w-10 h-1 bg-gray-600 rounded-full" />
            </div>

            <div className="px-4 pb-3 border-b border-gray-700/50 flex-shrink-0">
              <h3 className="text-lg font-semibold text-white text-center">
                {tvShow?.name || 'TV Show'}
              </h3>
            </div>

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

            <div className="px-4 py-4 border-t border-gray-700/50 flex-shrink-0">
              <button
                onClick={handleGoToShow}
                className="w-full py-3 bg-white/10 hover:bg-white/15 text-white font-medium rounded-xl transition-colors flex items-center justify-center gap-2"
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
          <div className="px-4 py-3 border-b border-gray-700/50 flex-shrink-0">
            <h3 className="text-sm font-semibold text-white text-center">
              {tvShow?.name || 'TV Show'}
            </h3>
          </div>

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

SeasonDetailsContent.displayName = 'SeasonDetailsContent';
