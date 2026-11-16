import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { HeroQualityBadges } from '../../../shared/components/detail-hero/HeroQualityBadges';
import { Calendar, Play, Drama, TMDBIcon, Building2, Flag, FlagFilled, Bookmark, BookmarkFilled } from '../../../shared/components/ui/icons';
import { TrailerIcon } from '../../../shared/components/ui/TrailerIcon';
import { MoreActionsMenu } from '../../../shared/components/ui/MoreActionsMenu';
import { Tooltip } from '../../../shared/components/ui/Tooltip';
import { TVShow, Network, Season } from '../../../shared/types';
import { ExternalLinksSplitButton } from '../../../shared/components/ui/ExternalLinksSplitButton';
import { isShowCurrentlyAiring, getAiringStatusStyles, getShowAvailabilityStatus } from '../../../shared/utils/seasonUtils';
import { PlexAvailabilityBadge } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { User } from '../../authentication/AuthContext';
import { NextEpisodeButton } from './NextEpisodeButton';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { useExplicitMark } from '../../personalization/hooks/useExplicitMark';
import { DetailTasteButtons } from '../../personalization/components/DetailTasteButtons';
import { createPortal } from 'react-dom';

interface TVShowDetailProps {
  tvShow: TVShow;
  titleRef?: React.RefObject<HTMLHeadingElement>;
  onPlayTrailer?: () => void;
  // Props for backgroundSquare/clearLogo mobile UX
  backgroundSquareRef?: React.RefObject<HTMLDivElement>;
  onGoBack?: () => void;
  onClose?: () => void;
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  isFadingOut?: boolean;
  // Effective backgroundSquare after deduplication check (null if same as backdrop)
  effectiveBackgroundSquare?: string | null;
  // Title banner opacity callback for parent
  onTitleBannerOpacityChange?: (opacity: number) => void;
  // When true, adjusts styling for drawer context (no rounded corners, full width)
  isInDrawer?: boolean;
  // Admin deletion actions
  user?: User | null;
  plexRatingKey?: string;
  onFlagForDeletion?: () => void;
  onDeleteFromPlex?: () => void;
  isFlaggedForDeletion?: boolean;
  // Person navigation callbacks
  /** Callback when a person (creator) is clicked - navigates to person details */
  onPersonClick?: (personId: number, personName: string) => void;
  /** Callback to search for a person by name (fallback when no ID available) */
  onPersonSearch?: (personName: string) => void;
  // NextEpisodeButton integration
  seasons?: Season[];  // For NextEpisodeButton calculation
  onPlaybackComplete?: () => void;  // Callback to refresh data after playback
  // Watchlist toggle
  isOnWatchlist?: boolean;
  isTogglingWatchlist?: boolean;
  onToggleWatchlist?: () => void;
  /** True when the page's desktop hero already shows the title, rating, genres and overview. */
  heroActive?: boolean;
  /** Rendered right after the primary play action in hero mode (e.g. Follow). */
  heroLeadAction?: React.ReactNode;
  /** Reports when the episode player opens or closes, so the page can hold its hero trailer. */
  onPlayerOpenChange?: (open: boolean) => void;
}

export const TVShowDetail: React.FC<TVShowDetailProps> = ({
  tvShow,
  titleRef,
  onPlayTrailer,
  backgroundSquareRef: externalBackgroundSquareRef,
  onGoBack: _onGoBack,
  onClose: _onClose,
  scrollContainerRef,
  isFadingOut = false,
  effectiveBackgroundSquare,
  onTitleBannerOpacityChange,
  isInDrawer = false,
  user,
  plexRatingKey,
  onFlagForDeletion,
  onDeleteFromPlex,
  isFlaggedForDeletion = false,
  onPersonClick,
  onPersonSearch,
  seasons,
  onPlaybackComplete,
  isOnWatchlist = false,
  isTogglingWatchlist = false,
  onToggleWatchlist,
  heroActive = false,
  heroLeadAction,
  onPlayerOpenChange
}) => {
  // Note: onGoBack and onClose are kept in interface for compatibility but buttons are now rendered
  // outside the transformed container in TVShowDetailsContainer for proper backdrop-filter
  void _onGoBack;
  void _onClose;
  // Viewport detection for mobile/tablet UX
  const { isMobile, isTablet } = useViewportDetection();
  const isSmallOrMedium = isMobile || isTablet;

  const explicitMark = useExplicitMark(tvShow?.id, 'tv');

  // State for image loading and parallax
  const [backgroundSquareLoaded, setBackgroundSquareLoaded] = useState(false);
  const [clearLogoLoaded, setClearLogoLoaded] = useState(false);
  const [clearLogoLoadError, setClearLogoLoadError] = useState(false);
  const [scrollY, setScrollY] = useState(0);

  // State for player modal
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  useEffect(() => {
    onPlayerOpenChange?.(isPlayerOpen);
  }, [isPlayerOpen, onPlayerOpenChange]);
  const [playerRatingKey, setPlayerRatingKey] = useState<string | null>(null);
  const [playerEpisodeTitle, setPlayerEpisodeTitle] = useState<string>('');

  // Ref for backgroundSquare element
  const localBackgroundSquareRef = useRef<HTMLDivElement>(null);
  const backgroundSquareRef = externalBackgroundSquareRef || localBackgroundSquareRef;
  const clearLogoContainerRef = useRef<HTMLDivElement>(null);
  const backgroundSquareImgRef = useRef<HTMLImageElement>(null);
  const clearLogoImgRef = useRef<HTMLImageElement>(null);

  // Use effectiveBackgroundSquare prop if provided (deduplication handled by parent),
  // otherwise fall back to tvShow.backgroundSquare, then backdrop_path
  const bgSquare = useMemo(() => {
    // If parent explicitly passed null, don't show any background image (e.g., duplicate detected)
    if (effectiveBackgroundSquare === null) {
      return null;
    }
    // If parent passed a URL, use it
    if (effectiveBackgroundSquare !== undefined) {
      return effectiveBackgroundSquare;
    }
    // Fallback for standalone usage (no parent prop passed)
    if (tvShow?.backgroundSquare?.trim()) {
      return tvShow.backgroundSquare.trim();
    }
    // Last resort: Use backdrop_path formatted as TMDB URL
    if (tvShow?.backdrop_path) {
      return tvShow.backdrop_path.startsWith('http')
        ? tvShow.backdrop_path
        : `https://image.tmdb.org/t/p/w1280${tvShow.backdrop_path}`;
    }
    return null;
  }, [effectiveBackgroundSquare, tvShow?.backgroundSquare, tvShow?.backdrop_path]);

  // Facts the desktop hero already shows are hidden from the card at lg+. With a
  // backgroundSquare they are phone-hidden too, so they disappear entirely.
  // (Literal class strings so Tailwind's scanner sees them.)
  const desktopFact = (display: 'block' | 'inline') => {
    if (bgSquare) {
      if (heroActive) return 'hidden';
      return display === 'block' ? 'hidden lg:block' : 'hidden lg:inline';
    }
    return heroActive ? 'lg:hidden' : '';
  };

  // Reset image loaded states when TV show changes (for fade-in transitions)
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

  // Parallax scroll effect for backgroundSquare image
  // Also tracks title banner opacity based on clearLogo position
  useEffect(() => {
    if (!isSmallOrMedium || !bgSquare || !backgroundSquareRef.current) {
      return;
    }

    const scrollContainer = scrollContainerRef?.current as HTMLElement | null;

    const handleScroll = () => {
      const currentScrollY = scrollContainer
        ? scrollContainer.scrollTop
        : window.scrollY;
      // Parallax speed: 0.5x (image moves at half the scroll speed)
      const parallaxOffset = currentScrollY * 0.5;
      setScrollY(parallaxOffset);

      // Calculate title banner opacity based on clearLogo position
      if (clearLogoContainerRef.current && scrollContainer) {
        const logoContainer = clearLogoContainerRef.current;
        const containerTop = scrollContainer.getBoundingClientRect().top;
        const logoRect = logoContainer.getBoundingClientRect();
        const logoTopRelativeToContainer = logoRect.top - containerTop;

        // Start fading in when logo is 50px from top, fully visible when logo is at -30px (above top)
        const fadeStartPoint = 50;
        const fadeEndPoint = -30;
        const fadeRange = fadeStartPoint - fadeEndPoint;

        if (logoTopRelativeToContainer <= fadeStartPoint) {
          const progress = (fadeStartPoint - logoTopRelativeToContainer) / fadeRange;
          const newOpacity = Math.min(1, Math.max(0, progress));
          onTitleBannerOpacityChange?.(newOpacity);
        } else {
          onTitleBannerOpacityChange?.(0);
        }
      }
    };

    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    } else {
      window.addEventListener('scroll', handleScroll, { passive: true });
    }
    handleScroll(); // Initial calculation

    return () => {
      if (scrollContainer) {
        scrollContainer.removeEventListener('scroll', handleScroll);
      } else {
        window.removeEventListener('scroll', handleScroll);
      }
    };
  }, [isSmallOrMedium, bgSquare, backgroundSquareRef, scrollContainerRef, onTitleBannerOpacityChange]);

  // Play handler for NextEpisodeButton
  const handlePlayNextEpisode = useCallback((ratingKey: string, _resumeOffset?: number, episodeTitle?: string) => {
    setPlayerRatingKey(ratingKey);
    setPlayerEpisodeTitle(episodeTitle || '');
    setIsPlayerOpen(true);
  }, []);

  const handlePlayerClose = useCallback(() => {
    setIsPlayerOpen(false);
    setPlayerRatingKey(null);
    setPlayerEpisodeTitle('');
    // Trigger refresh to update next episode
    onPlaybackComplete?.();
  }, [onPlaybackComplete]);

  const formatDate = (dateString?: string): string => {
    if (!dateString) return 'TBA';
    try {
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return 'TBA';
      return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    } catch {
      return 'TBA';
    }
  };

  // Extract just the year from a date string
  const extractYear = (dateString?: string): string => {
    if (!dateString) return '';
    try {
      const yearMatch = dateString.match(/^(\d{4})/);
      if (yearMatch) return yearMatch[1];
      const date = new Date(dateString);
      if (isNaN(date.getTime())) return '';
      return date.getFullYear().toString();
    } catch {
      return '';
    }
  };

  // Calculate total episodes (excluding specials - season 0)
  const totalEpisodes = useMemo(() => {
    if (tvShow.number_of_episodes) {
      return tvShow.number_of_episodes;
    }
    
    if (tvShow.seasons) {
      return tvShow.seasons
        .filter(season => season.season_number !== 0) // Exclude specials
        .reduce((total, season) => total + season.episode_count, 0);
    }
    
    return 0;
  }, [tvShow]);

  // Calculate show availability status
  const showAvailability = getShowAvailabilityStatus(tvShow);
  // Quality badges come from a file, and a show has none of its own: use the first episode on Plex.
  const heroQualityKey =
    plexRatingKey ??
    tvShow.plexRatingKey ??
    (seasons || [])
      .flatMap((s) => s.episodes || [])
      .find((ep) => ep.watchStatus?.plexRatingKey)?.watchStatus?.plexRatingKey;

  // In the hero the facts row shows just the years; a running show stays open-ended.
  const heroYearSpan = (() => {
    const start = tvShow.first_air_date?.slice(0, 4);
    const end = tvShow.last_air_date?.slice(0, 4);
    if (!start) return '';
    const ended = tvShow.status === 'Ended' || tvShow.status === 'Canceled';
    if (ended) return end && end !== start ? `${start}–${end}` : start;
    return `${start}–`;
  })();

  return (
    <div className="space-y-8 relative">
      {/* TV Show Header Info */}
      <div className="relative z-10">
        {/* Show backgroundSquare image full width with clearLogo overlaid at bottom on mobile/tablet */}
        {bgSquare ? (
          <div
            ref={backgroundSquareRef}
            className={`relative lg:hidden overflow-hidden ${isInDrawer ? '-mx-4 sm:-mx-6 mb-4' : 'rounded-t-3xl'}`}
            style={isInDrawer ? undefined : {
              // In page mode: break out of container to full viewport width
              width: '100vw',
              marginLeft: 'calc(-50vw + 50%)',
              marginRight: 'calc(-50vw + 50%)',
              marginTop: 0,
              marginBottom: '1rem'
            }}
          >
            {/* BackgroundSquare image - cropped to square with center focus, with fade transitions */}
            <img
              ref={backgroundSquareImgRef}
              src={bgSquare}
              alt={tvShow.name}
              className={`w-full aspect-square object-cover object-center transition-opacity duration-300 ease-in-out ${
                backgroundSquareLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                transform: `translateY(${scrollY}px)`,
                display: 'block',
                willChange: 'transform, opacity'
              }}
              onError={() => {
                // Image failed to load - still set loaded to true so we don't stay in loading state
                // The image will be invisible (opacity-0) but the page will continue to function
                console.warn('BackgroundSquare image failed to load:', bgSquare);
                setBackgroundSquareLoaded(true);
              }}
              onLoad={() => {
                // Use a small timeout to ensure browser has rendered opacity-0 first
                setTimeout(() => setBackgroundSquareLoaded(true), 50);
              }}
            />

            {/* Gradient overlay on image for smooth transition */}
            <div
              className="absolute inset-0 pointer-events-none z-5"
              style={{
                background: 'linear-gradient(to bottom, transparent 0%, transparent 40%, rgba(17, 24, 39, 0.5) 60%, rgba(17, 24, 39, 0.8) 80%, rgb(17, 24, 39) 95%)',
              }}
            />

            {/* ClearLogo + Metadata overlay - positioned at bottom, with fade transitions */}
            <div ref={clearLogoContainerRef} className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4 z-10">
              {/* ClearLogo - with fade transitions */}
              {tvShow.clearLogo && tvShow.clearLogo.trim() !== '' && !clearLogoLoadError ? (
                <img
                  ref={clearLogoImgRef}
                  src={tvShow.clearLogo.trim()}
                  alt={tvShow.name}
                  className={`w-[75%] h-auto object-contain transition-opacity duration-300 ease-in-out ${
                    clearLogoLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    display: 'block',
                    filter: 'drop-shadow(0 4px 6px rgba(0, 0, 0, 0.5))',
                  }}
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
                    backgroundSquareLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    textShadow: '0 2px 8px rgba(0, 0, 0, 0.8), 0 4px 16px rgba(0, 0, 0, 0.6)',
                  }}
                >
                  {tvShow.name}
                </h1>
              )}

              {/* Metadata line overlay - Year • Genres • Content Rating */}
              <div className={`flex flex-wrap items-center justify-center gap-2 mt-3 text-sm text-white/90 transition-opacity duration-300 ease-in-out ${
                backgroundSquareLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                textShadow: '0 2px 4px rgba(0, 0, 0, 0.8)',
              }}
              >
                {/* Year */}
                {extractYear(tvShow.first_air_date) && (
                  <span>{extractYear(tvShow.first_air_date)}</span>
                )}

                {/* Separator */}
                {extractYear(tvShow.first_air_date) && tvShow.genres && tvShow.genres.length > 0 && (
                  <span className="text-white/50">•</span>
                )}

                {/* Genres */}
                {tvShow.genres && tvShow.genres.length > 0 && (
                  <span>{tvShow.genres.map(genre => genre.name).join(', ')}</span>
                )}

                {/* Separator */}
                {(extractYear(tvShow.first_air_date) || (tvShow.genres && tvShow.genres.length > 0)) && tvShow.content_rating && (
                  <span className="text-white/50">•</span>
                )}

                {/* Content Rating - Styled to match movie details */}
                {tvShow.content_rating && (
                  <span className="bg-plex-black text-white px-2 py-0.5 rounded text-xs font-bold border border-plex-gray-light">
                    {tvShow.content_rating}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* Title - hidden on mobile/tablet when backgroundSquare is shown, always visible on lg+ */}
        <h1
          ref={titleRef}
          className={`text-3xl sm:text-4xl font-bold text-white mb-4 text-center lg:text-left ${desktopFact('block')}`}
        >
          {tvShow.name}
        </h1>

        {/* Created by line - Desktop only, like movie's "Directed by" */}
        {!heroActive && tvShow.created_by && tvShow.created_by.length > 0 && (onPersonClick || onPersonSearch) && (
          <p className="hidden lg:block text-gray-400 text-sm mb-2 text-center lg:text-left">
            Created by{' '}
            {tvShow.created_by.map((creator, index) => (
              <span key={creator.id}>
                {index > 0 && ', '}
                <button
                  onClick={() => {
                    // Navigate to person details if we have creator ID, otherwise fall back to search
                    if (creator.id && onPersonClick) {
                      onPersonClick(creator.id, creator.name);
                    } else if (onPersonSearch) {
                      onPersonSearch(creator.name);
                    }
                  }}
                  className="text-plex-orange hover:text-plex-yellow transition-colors duration-200 underline cursor-pointer"
                >
                  {creator.name}
                </button>
              </span>
            ))}
            {tvShow.networks && tvShow.networks.length > 0 && (
              <span className="text-gray-400">
                {' '}({tvShow.networks[0].name})
              </span>
            )}
          </p>
        )}

        {/* TV Show Meta Information */}
        <div className={`space-y-3 ${heroActive ? 'mb-5' : 'mb-6'}`}>
          {/* Basic metadata row - Hidden on mobile when backgroundSquare shown, visible on desktop */}
          <div className={`flex flex-wrap items-center justify-center lg:justify-start gap-4 text-sm text-gray-300 ${
            bgSquare ? 'hidden lg:flex' : ''
          }`}>
            <div className="flex items-center space-x-1">
              <Calendar className="w-4 h-4" />
              {heroActive ? (
                <span>{heroYearSpan}</span>
              ) : (
                <>
                  <span>{formatDate(tvShow.first_air_date)}</span>
                  {tvShow.last_air_date && tvShow.last_air_date !== tvShow.first_air_date && (
                    <span> - {formatDate(tvShow.last_air_date)}</span>
                  )}
                </>
              )}
            </div>

            {/* Seasons count */}
            {tvShow.number_of_seasons && (
              <div className="flex items-center space-x-1">
                <Drama className="w-4 h-4" />
                <span>{tvShow.number_of_seasons} season{tvShow.number_of_seasons !== 1 ? 's' : ''}</span>
              </div>
            )}

            {/* Episodes count */}
            {totalEpisodes > 0 && (
              <div className="flex items-center space-x-1">
                <Play className="w-4 h-4" />
                <span>{totalEpisodes} episode{totalEpisodes !== 1 ? 's' : ''}</span>
              </div>
            )}

            {/* TMDB Rating - Desktop only (shown with status badges on mobile) */}
            {isValidTmdbRating(tvShow.vote_average) && (
              <div className="flex items-center space-x-1">
                <TMDBIcon className="w-8 h-8" />
                <span>{formatTmdbRatingAsPercentage(tvShow.vote_average)}</span>
              </div>
            )}

            {heroActive && tvShow.isAvailableOnPlex && (
              <HeroQualityBadges ratingKey={heroQualityKey} className="hidden lg:inline-flex" />
            )}
          </div>

          {/* Status labels + TMDB rating on mobile - Centered on mobile, left-aligned on desktop */}
          {!heroActive && (tvShow.content_rating || tvShow.status || isShowCurrentlyAiring(tvShow) || showAvailability.status !== 'unavailable' || isValidTmdbRating(tvShow.vote_average)) && (
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
              {/* Content rating - Hidden on mobile/tablet when backgroundSquare shown (it's in the overlay) */}
              {tvShow.content_rating && (
                <span className={`bg-gray-700 text-white px-2 py-1 rounded text-xs font-bold border border-gray-600 ${desktopFact('inline')}`}>
                  {tvShow.content_rating}
                </span>
              )}

              {/* Plex availability badge - Hidden on mobile when backgroundSquare shown (it's on season cards) */}
              <div className={bgSquare ? 'hidden lg:block' : ''}>
                <PlexAvailabilityBadge
                  availability={showAvailability}
                  isAvailableOnPlex={!!tvShow.isAvailableOnPlex}
                  isManualOverride={!!tvShow.isManualOverride}
                  className="!py-1 !font-medium"
                />
              </div>

              {/* Airing status based on season data */}
              {isShowCurrentlyAiring(tvShow) && (
                <span className={`px-2 py-1 rounded text-xs font-medium ${getAiringStatusStyles()}`}>
                  Airing
                </span>
              )}

              {tvShow.status && (
                <span className={`px-2 py-1 rounded text-xs font-medium ${
                  tvShow.status === 'Ended'
                    ? 'bg-red-900 text-red-200'
                    : tvShow.status === 'Returning Series'
                    ? 'bg-cyan-900 text-cyan-200'
                    : 'bg-gray-700 text-gray-200'
                }`}>
                  {tvShow.status === 'Returning Series' ? 'Returning' : tvShow.status}
                </span>
              )}

              {/* TMDB Rating - Mobile only, shown after status badges */}
              {isValidTmdbRating(tvShow.vote_average) && (
                <div className={`flex items-center space-x-1 text-sm text-gray-300 ${
                  bgSquare ? 'lg:hidden' : 'hidden'
                }`}>
                  <TMDBIcon className="w-8 h-8" />
                  <span>{formatTmdbRatingAsPercentage(tvShow.vote_average)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Genres - Hidden on mobile/tablet when backgroundSquare shown (it's in the overlay), visible on desktop */}
        {tvShow.genres && tvShow.genres.length > 0 && (
          <div className={`mb-4 text-center lg:text-left ${desktopFact('block')}`}>
            <span className="text-gray-300 text-sm">
              {tvShow.genres.map(genre => genre.name).join(', ')}
            </span>
          </div>
        )}

        {/* Action Buttons - circular icons on mobile/tablet, regular buttons on desktop */}
        {(onPlayTrailer || tvShow?.isAvailableOnPlex || user?.isAdmin || (seasons && seasons.length > 0) || (heroActive && heroLeadAction)) && (
          <div className="flex justify-center lg:justify-start lg:items-center gap-4 lg:gap-3 mb-6">
            {/* Next Episode Button - Primary action, show-level */}
            {seasons && seasons.length > 0 && (
              <NextEpisodeButton
                seasons={seasons}
                showId={tvShow.id}
                onPlay={handlePlayNextEpisode}
                isLoading={!seasons.some(s => s.episodes && s.episodes.length > 0)}
              />
            )}

            {heroActive && heroLeadAction && (
              <div className="hidden lg:flex items-center">{heroLeadAction}</div>
            )}

            {/* Trailer Button */}
            {onPlayTrailer && (
              <>
                {/* Mobile/Tablet: Circle icon with label below */}
                <div className="flex flex-col items-center lg:hidden">
                  <button
                    onClick={onPlayTrailer}
                    className="flex items-center justify-center w-10 h-10 bg-white/10 backdrop-blur-xl rounded-full hover:bg-white/20 shadow-lg text-white transition-all duration-200 border border-white/20"
                  >
                    <TrailerIcon className="h-5 w-5" />
                  </button>
                  <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">Trailer</span>
                </div>
                {/* Desktop: Icon button with tooltip */}
                <Tooltip content="Watch Trailer" position="top">
                  <button
                    onClick={onPlayTrailer}
                    className="hidden lg:block p-2 rounded-md text-white hover:text-gray-300 hover:bg-white/10 transition-colors"
                  >
                    <TrailerIcon className="h-5 w-5" />
                  </button>
                </Tooltip>
              </>
            )}

            {/* Watchlist Toggle Button */}
            {onToggleWatchlist && (
              <>
                {/* Mobile/Tablet: Circle icon with label below */}
                <div className="flex flex-col items-center lg:hidden">
                  <Tooltip content={isOnWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'} position="top">
                    <button
                      onClick={onToggleWatchlist}
                      disabled={isTogglingWatchlist}
                      className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${
                        isOnWatchlist
                          ? 'bg-plex-orange/30 border-plex-orange/50 text-plex-orange hover:bg-plex-orange/40'
                          : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                      } ${isTogglingWatchlist ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      {isTogglingWatchlist ? (
                        <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                      ) : isOnWatchlist ? (
                        <BookmarkFilled className="h-5 w-5" />
                      ) : (
                        <Bookmark className="h-5 w-5" />
                      )}
                    </button>
                  </Tooltip>
                  <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
                    {isOnWatchlist ? 'Watchlisted' : 'Watchlist'}
                  </span>
                </div>
                {/* Desktop: Icon-only button */}
                <Tooltip content={isOnWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'} position="top">
                  <button
                    onClick={onToggleWatchlist}
                    disabled={isTogglingWatchlist}
                    className={`hidden lg:block p-2 rounded-md transition-colors ${
                      isOnWatchlist
                        ? 'text-plex-orange hover:text-orange-300 hover:bg-plex-orange/10'
                        : 'text-white hover:text-gray-300 hover:bg-white/10'
                    } ${isTogglingWatchlist ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    {isTogglingWatchlist ? (
                      <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                    ) : isOnWatchlist ? (
                      <BookmarkFilled className="h-5 w-5" />
                    ) : (
                      <Bookmark className="h-5 w-5" />
                    )}
                  </button>
                </Tooltip>
              </>
            )}

            {/* Like / Dislike — explicit taste signals */}
            <DetailTasteButtons
              likeMark={explicitMark.mark}
              isMarkPending={explicitMark.isPending}
              onToggleLike={user ? explicitMark.toggleLike : undefined}
              onToggleDislike={user ? explicitMark.toggleDislike : undefined}
            />

            {/* Flag for Deletion Button for Admin Users when TV show is available on Plex */}
            {user?.isAdmin && tvShow?.isAvailableOnPlex && onFlagForDeletion && (
              <>
                {/* Mobile/Tablet: Circle icon with label below */}
                <div className="flex flex-col items-center lg:hidden">
                  <Tooltip content={isFlaggedForDeletion ? 'Unflag for Deletion' : 'Flag for Deletion'} position="top">
                    <button
                      onClick={onFlagForDeletion}
                      className={`flex items-center justify-center w-10 h-10 backdrop-blur-xl rounded-full shadow-lg transition-all duration-200 border ${
                        isFlaggedForDeletion
                          ? 'bg-red-600/30 border-red-500/50 text-red-400 hover:bg-red-600/40'
                          : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                      }`}
                    >
                      {isFlaggedForDeletion ? (
                        <FlagFilled className="h-5 w-5" />
                      ) : (
                        <Flag className="h-5 w-5" />
                      )}
                    </button>
                  </Tooltip>
                  <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">
                    {isFlaggedForDeletion ? 'Flagged' : 'Flag'}
                  </span>
                </div>
                {/* Desktop: Regular icon button */}
                <Tooltip content={isFlaggedForDeletion ? 'Unflag for Deletion' : 'Flag for Deletion'} position="top">
                  <button
                    onClick={onFlagForDeletion}
                    className={`hidden lg:block p-2 rounded-md transition-colors ${
                      isFlaggedForDeletion
                        ? 'text-red-400 hover:text-red-300 hover:bg-red-900/30'
                        : 'text-white hover:text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    {isFlaggedForDeletion ? (
                      <FlagFilled className="h-5 w-5" />
                    ) : (
                      <Flag className="h-5 w-5" />
                    )}
                  </button>
                </Tooltip>
              </>
            )}

            {/* Admin More Actions Menu */}
            {user?.isAdmin && (
              <MoreActionsMenu
                isAdmin={user?.isAdmin}
                movieId={String(tvShow.id)}
                movieTitle={tvShow.name || ''}
                isAvailable={tvShow?.isAvailableOnPlex || false}
                mediaType="tv"
                plexRatingKey={plexRatingKey}
                onDeleteFromPlex={onDeleteFromPlex}
              />
            )}
          </div>
        )}

        {/* Overview */}
        {tvShow.overview && (
          <p className={`text-gray-300 text-base leading-relaxed mb-2 lg:mb-6 ${heroActive ? 'lg:hidden' : ''}`}>
            {tvShow.overview}
          </p>
        )}

        {/* External Links - M3 Split Button (in the hero layout these move under the Extras shelf) */}
        {!heroActive && (
        <div className="mb-2 lg:mb-6">
          <ExternalLinksSplitButton
            mediaType="tv"
            tmdbId={tvShow.id}
            imdbId={tvShow.imdb_id}
            title={tvShow.name}
          />
        </div>
        )}

        {/* Networks - Hidden on mobile/tablet */}
        {!heroActive && tvShow.networks && tvShow.networks.length > 0 && (
          <div className={`hidden lg:block ${heroActive ? 'mb-0' : 'mb-6'}`}>
            {/* In the hero the chips speak for themselves; the heading would only add height. */}
            <h3 className={`text-lg font-semibold text-white mb-3 flex items-center space-x-2 ${heroActive ? 'sr-only' : ''}`}>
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

      </div>

      {/* Episode Player Modal - rendered via portal */}
      {isPlayerOpen && playerRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={isPlayerOpen}
          ratingKey={playerRatingKey}
          title={`${tvShow.name} - ${playerEpisodeTitle}`}
          onClose={handlePlayerClose}
          clearLogo={tvShow.clearLogo || undefined}
        />,
        document.body
      )}

    </div>
  );
};

// Add displayName for production builds (minification strips function names)
TVShowDetail.displayName = 'TVShowDetail';

