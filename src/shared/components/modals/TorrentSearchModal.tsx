import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FindReplace, X, Loader, ChevronUp, ChevronDown, ExternalLink, SlidersHorizontal as Filter, RefreshCw as RotateCcw, Trash2 } from '../ui/icons';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Tooltip } from '../ui/Tooltip';
import { useAuth } from '../../../features/authentication/AuthContext';
import { FilteringFunnel } from '../../../features/admin/components/FilteringFunnel';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useCapabilities } from '../../hooks/useCapabilities';
import { SetupPrompt } from '../ui/SetupPrompt';
import { SETUP_PATHS } from '../../utils/setupPaths';
import type { FilteringStats, TorrentFilterDecision } from '../../utils/apiTypes';

interface TorrentResult {
  title: string;
  downloadUrl: string;
  detailsUrl?: string;
  seeders: number;
  leechers: number;
  size: string;
  sizeBytes?: number;
  tracker: string;
  quality?: string;
  resolution?: string;
  score?: number;
  scoreConfidence?: 'high' | 'medium' | 'low';
}

interface TorrentSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  requestId: string;
  movieTitle: string;
  movieYear?: string;
  imdbId?: string;
  onDownloadStart: (transferData: { id: number; status: string; progress: number }) => void;
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number;
    lastChecked: Date;
  };
  // Episode-specific props for TV show torrent search
  episodeData?: {
    showName: string;
    season: number;
    episode: number;
  };
}

export const TorrentSearchModal: React.FC<TorrentSearchModalProps> = ({
  isOpen,
  onClose,
  requestId,
  movieTitle,
  movieYear,
  imdbId,
  onDownloadStart,
  torrentAvailability,
  episodeData
}) => {
  const { token } = useAuth();
  const capabilities = useCapabilities();
  // Explicit false only: while unknown, search and download behave as before.
  const torrentSearchOff = capabilities?.torrentSearch === false;
  const downloadsOff = capabilities?.downloads === false;
  const { isDesktop } = useViewportDetection();
  const { bottom: bottomInset } = useSafeAreaInsets();
  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);

  // Drag-to-close state
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  
  // Function to sanitize movie title for better torrent search results
  const sanitizeMovieTitle = (title: string): string => {
    return title
      // Remove common subtitle indicators that might confuse torrent searches
      .replace(/:\s*[^:]*$/, '') // Remove everything after the last colon (subtitle)
      .replace(/\s*-\s*[^-]*$/, '') // Remove everything after the last dash (subtitle)
      // Remove special characters that might interfere with search
      .replace(/[^\w\s]/g, ' ')
      // Clean up multiple spaces
      .replace(/\s+/g, ' ')
      .trim();
  };

  // Create optimized search query
  const createSearchQuery = useCallback((title: string): string => {
    const sanitizedTitle = sanitizeMovieTitle(title);
    // Don't include year in the query string - we'll pass it as a separate parameter
    // This allows the backend to use the correct year even if the cached title has an old year
    return sanitizedTitle;
  }, []);

  const [searchQuery, setSearchQuery] = useState(createSearchQuery(movieTitle));
  const [torrents, setTorrents] = useState<TorrentResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [downloadingUrl, setDownloadingUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sortField, setSortField] = useState<'title' | 'tracker' | 'size' | 'seeders' | 'score'>('score');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [qualityFilter, setQualityFilter] = useState<string>('all');
  const [excludeTerms, setExcludeTerms] = useState<string[]>([]);
  const [defaultExcludeTerms, setDefaultExcludeTerms] = useState<string[]>([]);
  const excludeTermsRef = useRef<string[]>([]); // Track latest value for search
  const [showFilters, setShowFilters] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [showDetailsPanel, setShowDetailsPanel] = useState(false);
  const [filteringStats, setFilteringStats] = useState<FilteringStats | null>(null);
  const [filteringDecisions, setFilteringDecisions] = useState<TorrentFilterDecision[]>([]);

  // Update search query when movie data changes (e.g., after cache refresh)
  useEffect(() => {
    const newQuery = createSearchQuery(movieTitle);
    setSearchQuery(newQuery);
  }, [movieTitle, createSearchQuery]);

  // Fetch default exclusion terms when modal opens
  useEffect(() => {
    if (isOpen && defaultExcludeTerms.length === 0) {
      fetchDefaultSettings();
    }
  }, [isOpen, defaultExcludeTerms.length]);

  // Keep ref in sync with state for use in search function
  useEffect(() => {
    excludeTermsRef.current = excludeTerms;
  }, [excludeTerms]);

  // Auto-search when modal opens
  useEffect(() => {
    if (isOpen && searchQuery.trim()) {
      handleSearch();
    } else if (!isOpen) {
      // Reset search state when modal closes
      setHasSearched(false);
      setTorrents([]);
      setError(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Mobile/tablet: open drawer animation
  useEffect(() => {
    if (!isOpen || isDesktop) {
      setIsDrawerAnimating(false);
      return;
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsDrawerAnimating(true);
      });
    });
  }, [isOpen, isDesktop]);

  const requestClose = useCallback(() => {
    if (isDesktop) {
      onClose();
      return;
    }

    setIsDrawerAnimating(false);
    setTimeout(() => {
      onClose();
    }, 300);
  }, [isDesktop, onClose]);

  // Drag-to-close gesture handlers
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (isDesktop || !isDrawerAnimating) return;
    if (e.pointerType !== 'touch') return;

    // Only start drag from the handle area
    const target = e.target as HTMLElement;
    if (!target.closest?.('[data-drawer-handle="true"]')) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDesktop, isDrawerAnimating]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = window.innerHeight;
    const totalDelta = Math.max(0, dragOffsetY);

    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged 20% of screen height or flicked down fast
    const shouldClose = totalDelta > h * 0.2 || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      requestClose();
    }
  }, [dragOffsetY, isDragging, requestClose]);

  const getDrawerTransform = () => {
    if (!isDrawerAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${dragOffsetY}px)`;
    return 'translateY(0)';
  };

  const fetchDefaultSettings = async () => {
    try {
      // Fetch the configured exclude terms from backend settings
      const response = await fetch('/api/settings', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        const excludeTermsSetting = data.settings?.find((s: { key: string }) => s.key === 'torrent_exclude_terms');
        if (excludeTermsSetting?.value) {
          const terms = excludeTermsSetting.value.split(',').map((t: string) => t.trim()).filter(Boolean);
          setDefaultExcludeTerms(terms);
          setExcludeTerms([...terms]); // Start with all defaults enabled
          excludeTermsRef.current = [...terms]; // Sync ref immediately
          return;
        }
      }

      // Fallback if fetch fails or no setting found
      const defaults = ['cam', 'ts', 'tc', 'hdts', 'telesync', 'hc', 'hdcam'];
      setDefaultExcludeTerms(defaults);
      setExcludeTerms([...defaults]);
      excludeTermsRef.current = [...defaults]; // Sync ref immediately
    } catch (error) {
      console.error('Failed to fetch torrent settings:', error);
      // Use fallback defaults
      const defaults = ['cam', 'ts', 'tc', 'hdts', 'telesync', 'hc', 'hdcam'];
      setDefaultExcludeTerms(defaults);
      setExcludeTerms([...defaults]);
      excludeTermsRef.current = [...defaults]; // Sync ref immediately
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim() || torrentSearchOff) return;

    setSearching(true);
    setError(null);
    
    try {
      // Build search URL with parameters
      const searchParams = new URLSearchParams({
        query: searchQuery.trim()
      });

      // Always add year parameter if available (skip for episodes as show year != episode year)
      // This ensures Jackett uses the correct year even if the search query has a different year
      if (movieYear && !episodeData) {
        searchParams.append('year', movieYear);
      }
      
      // Add IMDB ID if available for more accurate search
      if (imdbId) {
        searchParams.append('imdbId', imdbId);
      }

      // Add episode-specific parameters for TV show search
      if (episodeData) {
        searchParams.append('contentType', 'episode');
        searchParams.append('showName', episodeData.showName);
        searchParams.append('season', episodeData.season.toString());
        searchParams.append('episode', episodeData.episode.toString());
      }

      // Add custom exclusion terms (use ref to get latest value)
      const currentExcludeTerms = excludeTermsRef.current;
      if (currentExcludeTerms.length > 0) {
        searchParams.append('excludeTerms', currentExcludeTerms.join(','));
      }

      const response = await fetch(`/api/torrents/search?${searchParams}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to search torrents');
      }

      const data = await response.json();
      setTorrents(data.results || []);
      setHasSearched(true);

      // Store detailed filtering logs if available
      if (data.detailedLogs?.filtering) {
        setFilteringStats(data.detailedLogs.filtering.filteringStats);
        setFilteringDecisions(data.detailedLogs.filtering.filteringDecisions || []);
      }

      // Update default exclude terms from response if available
      if (data.filters?.defaultExcludeTerms && defaultExcludeTerms.length === 0) {
        setDefaultExcludeTerms(data.filters.defaultExcludeTerms);
        // Only update current exclude terms if this is the first search
        if (excludeTerms.length === 0) {
          setExcludeTerms([...data.filters.defaultExcludeTerms]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
      setTorrents([]);
    } finally {
      setSearching(false);
    }
  };

  const toggleExcludeTerm = (term: string) => {
    setExcludeTerms(prev => {
      const updated = prev.includes(term)
        ? prev.filter(t => t !== term)
        : [...prev, term];

      // Update ref immediately so handleSearch gets the new value
      excludeTermsRef.current = updated;

      // Trigger new search with updated exclude terms
      setTimeout(() => {
        if (searchQuery.trim()) {
          handleSearch();
        }
      }, 100);

      return updated;
    });
  };

  const resetExcludeTerms = () => {
    const newTerms = [...defaultExcludeTerms];
    excludeTermsRef.current = newTerms; // Update ref immediately
    setExcludeTerms(newTerms);
    // Trigger new search
    setTimeout(() => {
      if (searchQuery.trim()) {
        handleSearch();
      }
    }, 100);
  };

  const clearAllExcludeTerms = () => {
    excludeTermsRef.current = []; // Update ref immediately
    setExcludeTerms([]);
    // Trigger new search
    setTimeout(() => {
      if (searchQuery.trim()) {
        handleSearch();
      }
    }, 100);
  };

  const handleDownload = async (downloadUrl: string, torrentTitle?: string) => {
    setDownloadingUrl(downloadUrl);
    setError(null);

    try {
      console.log('[TorrentSearchModal] Starting download:', {
        downloadUrl,
        requestId,
        episodeData,
        hasToken: !!token
      });

      // Use different endpoint for episodes vs movies
      const endpoint = episodeData
        ? `/api/tv-requests/episodes/${requestId}/download`
        : `/api/movie-requests/${requestId}/download`;

      console.log('[TorrentSearchModal] Using endpoint:', endpoint);

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ magnetUri: downloadUrl, torrentTitle })
      });

      console.log('[TorrentSearchModal] Response status:', response.status);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
        console.error('[TorrentSearchModal] Download failed:', errorData);
        throw new Error(errorData.error || 'Failed to start download');
      }

      const data = await response.json();
      console.log('[TorrentSearchModal] Download started:', data);
      onDownloadStart(data.transfer);
      requestClose();
    } catch (err) {
      console.error('[TorrentSearchModal] Error in handleDownload:', err);
      setError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloadingUrl(null);
    }
  };



  const getQualityFromTitle = (title: string) => {
    const titleLower = title.toLowerCase();
    if (titleLower.includes('4k') || titleLower.includes('2160p')) return '4K';
    if (titleLower.includes('1080p')) return '1080p';
    if (titleLower.includes('720p')) return '720p';
    if (titleLower.includes('480p')) return '480p';
    return null;
  };

  const getResolutionFromTitle = (title: string) => {
    const titleLower = title.toLowerCase();
    const resolutions = ['bluray', 'web-dl', 'webrip', 'dvdrip', 'hdtv', 'cam', 'ts', 'uhd', 'hdr10', 'dts', 'remux', 'remastered'];
    for (const res of resolutions) {
      if (titleLower.includes(res)) {
        // Return the properly formatted version
        if (res === 'bluray') return 'BluRay';
        if (res === 'web-dl') return 'WEB-DL';
        if (res === 'webrip') return 'WEBRip';
        if (res === 'dvdrip') return 'DVDRip';
        if (res === 'hdtv') return 'HDTV';
        if (res === 'uhd') return 'UHD';
        if (res === 'hdr10') return 'HDR10';
        if (res === 'dts') return 'DTS';
        if (res === 'remux') return 'REMUX';
        if (res === 'remastered') return 'REMASTERED';
        return res.toUpperCase();
      }
    }
    return null;
  };

  const parseSizeToBytes = (sizeStr: string): number => {
    const units: { [key: string]: number } = {
      'Bytes': 1,
      'KB': 1024,
      'MB': 1024 * 1024,
      'GB': 1024 * 1024 * 1024,
      'TB': 1024 * 1024 * 1024 * 1024
    };

    const match = sizeStr.match(/^([\d.]+)\s*(\w+)$/);
    if (!match) return 0;

    const [, size, unit] = match;
    return parseFloat(size) * (units[unit] || 1);
  };

  const getScoreBgColor = (score: number | undefined): string => {
    if (score === undefined) return 'bg-gray-600';
    if (score >= 80) return 'bg-green-600';
    if (score >= 60) return 'bg-yellow-600';
    if (score >= 40) return 'bg-orange-600';
    return 'bg-red-600';
  };

  const handleSort = (field: 'title' | 'tracker' | 'size' | 'seeders' | 'score') => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // Default to descending for numeric fields (score, seeders, size)
      setSortDirection(['score', 'seeders', 'size'].includes(field) ? 'desc' : 'asc');
    }
  };

  const getFilteredTorrents = () => {
    if (qualityFilter === 'all') {
      return torrents;
    }

    return torrents.filter(torrent => {
      const quality = getQualityFromTitle(torrent.title);
      return quality === qualityFilter;
    });
  };

  const getSortedTorrents = () => {
    const filtered = getFilteredTorrents();
    const sorted = [...filtered].sort((a, b) => {
      let valueA: string | number;
      let valueB: string | number;

      switch (sortField) {
        case 'title':
          valueA = a.title.toLowerCase();
          valueB = b.title.toLowerCase();
          break;
        case 'tracker':
          valueA = a.tracker.toLowerCase();
          valueB = b.tracker.toLowerCase();
          break;
        case 'size':
          valueA = parseSizeToBytes(a.size);
          valueB = parseSizeToBytes(b.size);
          break;
        case 'seeders':
          valueA = a.seeders;
          valueB = b.seeders;
          break;
        case 'score':
          valueA = a.score ?? 0;
          valueB = b.score ?? 0;
          break;
        default:
          return 0;
      }

      if (valueA < valueB) {
        return sortDirection === 'asc' ? -1 : 1;
      }
      if (valueA > valueB) {
        return sortDirection === 'asc' ? 1 : -1;
      }
      return 0;
    });

    return sorted;
  };

  if (!isOpen) return null;

  const overlayClassName = `fixed inset-0 bg-black/70 ${
    isDesktop ? 'backdrop-blur-sm' : ''
  } flex ${isDesktop ? 'items-start justify-center pt-16 pb-16 px-4' : 'items-end justify-center'}`;

  const panelClassName = isDesktop
    ? 'w-full bg-plex-dark border border-white/15 shadow-xl overflow-hidden flex flex-col max-w-6xl max-h-[70vh] rounded-lg'
    : 'w-full bg-plex-dark border-t border-white/20 shadow-2xl overflow-hidden flex flex-col fixed inset-x-0 bottom-0 top-0 rounded-t-none';

  const modalOrDrawerContent = (
    <div
      className={overlayClassName}
      onClick={requestClose}
      style={{ zIndex: 9999 }}
    >
      <div
        className={panelClassName}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={!isDesktop ? {
          transform: getDrawerTransform(),
          transition: isDragging ? 'none' : 'transform 300ms ease-out',
          touchAction: isDragging ? 'none' : 'pan-y'
        } : undefined}
      >
        {/* Mobile/Tablet: Safe area top spacer + Drawer handle */}
        {!isDesktop && (
          <div
            className="flex-shrink-0 bg-plex-dark cursor-grab active:cursor-grabbing"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
            data-drawer-handle="true"
          >
            <div className="flex justify-center pt-3 pb-2">
              <div className="w-12 h-1.5 bg-white/40 rounded-full" />
            </div>
          </div>
        )}

        <div
          className={`${isDesktop ? 'p-6' : 'px-4'} overflow-y-auto flex-1`}
          style={!isDesktop ? { paddingBottom: `max(16px, ${bottomInset}px)` } : undefined}
        >
          {/* Header */}
          <div className={`flex items-center justify-between ${isDesktop ? 'mb-4' : 'mb-3'}`}>
            <div className="flex items-center space-x-2">
              <FindReplace className="h-5 w-5 text-plex-orange" />
              <span className="text-white font-medium">Torrent Search</span>
              {torrents.length > 0 && (
                <span className="text-gray-400 text-sm">
                  ({getSortedTorrents().length}{getSortedTorrents().length !== torrents.length ? ` of ${torrents.length}` : ''} results)
                </span>
              )}
            </div>
            <div className="flex items-center space-x-2">
              {filteringStats && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowDetailsPanel(!showDetailsPanel)}
                  className="text-xs"
                >
                  {showDetailsPanel ? 'Hide' : 'View'} Details
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={requestClose}
                className="text-gray-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

            {torrentSearchOff && (
              <SetupPrompt
                className="mb-4"
                title="Torrent search isn't set up"
                message="Searching needs a Jackett server with your indexers. Add its address and API key in Settings."
                settingsPath={SETUP_PATHS.torrentSearch}
                actionLabel="Set up Jackett"
                onNavigate={onClose}
              />
            )}

            {!torrentSearchOff && downloadsOff && (
              <SetupPrompt
                className="mb-4"
                title="Downloads aren't set up"
                message="You can search, but sending a result to download needs put.io. Add your put.io token in Settings."
                settingsPath={SETUP_PATHS.downloads}
                actionLabel="Set up put.io"
                onNavigate={onClose}
              />
            )}

            {/* Search Input */}
            {!torrentSearchOff && (
            <div className="flex flex-col sm:flex-row gap-2 mb-4">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search torrents..."
                onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                className="flex-1 bg-black/30 border-white/15 text-white placeholder-gray-400"
              />
              <Button
                onClick={handleSearch}
                disabled={searching || !searchQuery.trim()}
                className="bg-plex-orange hover:bg-plex-orange/90 text-black"
              >
                {searching ? (
                  <Loader className="w-4 h-4 animate-spin" />
                ) : (
                  <FindReplace className="w-4 h-4" />
                )}
                Search
              </Button>
            </div>
            )}

            {/* Filters */}
            {hasSearched && (
              <div className="space-y-3 mb-4">
                {/* Quality Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="text-gray-300 text-sm font-medium">Filter by Quality:</span>
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={qualityFilter}
                      onChange={(e) => setQualityFilter(e.target.value)}
                      className="bg-black/30 border border-white/15 text-white text-sm rounded px-3 py-2 focus:outline-none focus:border-plex-orange/60 hover:border-white/25 flex-1 sm:flex-none"
                    >
                      <option value="all">All Qualities</option>
                      <option value="4K">4K</option>
                      <option value="1080p">1080p</option>
                      <option value="720p">720p</option>
                      <option value="480p">480p</option>
                    </select>
                    <span className="text-gray-400 text-xs sm:text-sm whitespace-nowrap">
                      ({getSortedTorrents().length}/{torrents.length})
                    </span>
                  </div>
                </div>

                {/* Exclusion Types Filter */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => setShowFilters(!showFilters)}
                        className="text-gray-300 hover:text-white text-sm h-6 px-2"
                      >
                        <Filter className="h-3 w-3 mr-1" />
                        Exclude Terms ({excludeTerms.length} active)
                        <ChevronDown className={`h-3 w-3 ml-1 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
                      </Button>
                    </div>
                    {showFilters && (
                      <div className="flex items-center gap-1">
                        <Tooltip content="Reset to defaults">
                          <Button
                            variant="ghost"
                            onClick={resetExcludeTerms}
                            className="text-gray-400 hover:text-white text-xs h-6 px-2"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </Button>
                        </Tooltip>
                        <Tooltip content="Clear all exclusions">
                          <Button
                            variant="ghost"
                            onClick={clearAllExcludeTerms}
                            className="text-gray-400 hover:text-white text-xs h-6 px-2"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </Tooltip>
                      </div>
                    )}
                  </div>
                  
                  {showFilters && defaultExcludeTerms.length > 0 && (
                    <div className="bg-black/20 border border-white/10 rounded-lg p-3">
                      <div className="text-gray-400 text-xs mb-2">
                        Click to toggle exclusion terms. Excluded terms will be filtered out from results.
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {defaultExcludeTerms.map((term) => (
                          <Button
                            key={term}
                            variant="ghost"
                            onClick={() => toggleExcludeTerm(term)}
                            className={`text-xs h-7 px-3 border transition-colors ${
                              excludeTerms.includes(term)
                                ? 'bg-red-900/50 border-red-600 text-red-300 hover:bg-red-900/70'
                                : 'bg-green-900/50 border-green-600 text-green-300 hover:bg-green-900/70'
                            }`}
                          >
                            {term}
                          </Button>
                        ))}
                      </div>
                      <div className="text-gray-500 text-xs mt-2">
                        Red = Excluded • Green = Allowed
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Availability Notice */}
            {torrentAvailability && torrentAvailability.count > 0 && !hasSearched && (
              <div className="mb-4 p-3 bg-blue-900/30 border border-blue-600/30 rounded-lg">
                <div className="flex items-center space-x-2 mb-2">
                  <FindReplace className="h-4 w-4 text-blue-400" />
                  <p className="text-blue-400 text-sm font-medium">Available Torrents Found</p>
                </div>
                <p className="text-blue-300 text-sm">
                  Our system found <strong>{torrentAvailability.count} torrent sources</strong> for this {episodeData ? 'episode' : 'movie'}
                  {torrentAvailability.bestQuality && ` (best: ${torrentAvailability.bestQuality})`}.
                  Search below to view and download specific torrents.
                </p>
                <p className="text-blue-300/70 text-xs mt-1">
                  Last checked: {new Date(torrentAvailability.lastChecked).toLocaleString()}
                </p>
              </div>
            )}

            {/* Error Message */}
            {error && !torrentSearchOff && (
              <div className="mb-4 p-3 bg-red-900/30 border border-red-600/30 rounded-lg">
                <p className="text-red-400 text-sm">{error}</p>
              </div>
            )}

            {/* Results */}
            <div className="overflow-hidden border border-white/10 rounded-lg bg-black/20">
              {searching ? (
                <div className="p-8 text-center">
                  <Loader className="w-8 h-8 mx-auto mb-4 animate-spin text-plex-orange" />
                  <p className="text-gray-400">Searching for torrents...</p>
                </div>
              ) : torrents.length > 0 ? (
                <div className={`overflow-y-auto ${isDesktop ? 'overflow-x-auto max-h-[35vh]' : 'max-h-[55vh]'}`}>
                  {(() => {
                    console.log('[TorrentSearchModal] Rendering torrents with', torrents.length, 'results');
                    return null;
                  })()}

                  {/* Mobile Card Layout */}
                  {!isDesktop && (
                    <div className="divide-y divide-gray-700/50">
                      {/* Mobile Sort Header */}
                      <div className="flex items-center justify-between px-3 py-2 bg-black/30">
                        <span className="text-gray-400 text-xs">Sort by:</span>
                        <div className="flex items-center gap-1.5">
                          {(['score', 'seeders', 'size', 'title'] as const).map((field) => (
                            <button
                              key={field}
                              onClick={() => handleSort(field)}
                              className={`flex items-center gap-0.5 px-2 py-1 rounded text-xs transition-colors ${
                                sortField === field
                                  ? 'bg-plex-orange/20 text-plex-orange'
                                  : 'text-gray-400 hover:text-white'
                              }`}
                            >
                              <span className="capitalize">{field}</span>
                              {sortField === field && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Mobile Torrent Cards */}
                      {getSortedTorrents().map((torrent, index) => (
                        <div key={index} className="p-3 bg-black/10 hover:bg-white/5 transition-colors">
                          {/* Title Row with Score */}
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex-1 min-w-0">
                              {torrent.detailsUrl ? (
                                <a
                                  href={torrent.detailsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-plex-orange hover:text-plex-orange/90 text-sm font-medium line-clamp-2 hover:underline"
                                  title={torrent.title}
                                >
                                  {torrent.title}
                                </a>
                              ) : (
                                <span className="text-white text-sm font-medium line-clamp-2" title={torrent.title}>
                                  {torrent.title}
                                </span>
                              )}
                            </div>
                            {/* Score Badge */}
                            {torrent.score !== undefined && (
                              <div className={`flex-shrink-0 ${getScoreBgColor(torrent.score)} px-2 py-1 rounded-md`}>
                                <span className="text-white text-sm font-bold">{torrent.score}</span>
                              </div>
                            )}
                          </div>

                          {/* Badges & Info Row */}
                          <div className="flex items-center flex-wrap gap-1.5 mb-3">
                            {getQualityFromTitle(torrent.title) && (
                              <span className="bg-blue-600 px-1.5 py-0.5 rounded text-xs text-white font-medium">
                                {getQualityFromTitle(torrent.title)}
                              </span>
                            )}
                            {getResolutionFromTitle(torrent.title) && (
                              <span className="bg-green-600 px-1.5 py-0.5 rounded text-xs text-white">
                                {getResolutionFromTitle(torrent.title)}
                              </span>
                            )}
                            <span className="bg-gray-700 px-1.5 py-0.5 rounded text-xs text-gray-300">
                              {torrent.tracker}
                            </span>
                            <span className="text-gray-400 text-xs">
                              {torrent.size}
                            </span>
                            <span className="text-green-400 text-xs font-medium">
                              ↑{torrent.seeders}
                            </span>
                            <span className="text-red-400/70 text-xs">
                              ↓{torrent.leechers}
                            </span>
                          </div>

                          {/* Action Button - Full Width for Easy Tapping */}
                          <Button
                            onClick={() => {
                              console.log('[TorrentSearchModal] Send to Put.io button clicked!', {
                                torrentTitle: torrent.title,
                                downloadUrl: torrent.downloadUrl,
                                isDisabled: downloadingUrl === torrent.downloadUrl
                              });
                              handleDownload(torrent.downloadUrl, torrent.title);
                            }}
                            disabled={downloadsOff || downloadingUrl === torrent.downloadUrl}
                            className="w-full flex items-center justify-center gap-2 bg-plex-orange/10 hover:bg-plex-orange/20 text-plex-orange border border-plex-orange/30 py-2"
                          >
                            {downloadingUrl === torrent.downloadUrl ? (
                              <Loader className="h-4 w-4 animate-spin" />
                            ) : (
                              <ExternalLink className="h-4 w-4" />
                            )}
                            <span className="text-sm font-medium">Send to Put.io</span>
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Desktop Table Layout */}
                  {isDesktop && (
                    <table className="w-full">
                      <thead className="bg-black/30">
                        <tr>
                          <th className="px-4 py-3 text-left">
                            <button
                              onClick={() => handleSort('title')}
                              className="flex items-center space-x-1 text-gray-300 hover:text-white font-medium text-sm"
                            >
                              <span>Name</span>
                              {sortField === 'title' && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-left">
                            <button
                              onClick={() => handleSort('tracker')}
                              className="flex items-center space-x-1 text-gray-300 hover:text-white font-medium text-sm"
                            >
                              <span>Tracker</span>
                              {sortField === 'tracker' && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-left">
                            <button
                              onClick={() => handleSort('size')}
                              className="flex items-center space-x-1 text-gray-300 hover:text-white font-medium text-sm"
                            >
                              <span>Size</span>
                              {sortField === 'size' && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-left">
                            <button
                              onClick={() => handleSort('seeders')}
                              className="flex items-center space-x-1 text-gray-300 hover:text-white font-medium text-sm"
                            >
                              <span>Seeders</span>
                              {sortField === 'seeders' && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-center">
                            <button
                              onClick={() => handleSort('score')}
                              className="flex items-center justify-center space-x-1 text-gray-300 hover:text-white font-medium text-sm w-full"
                            >
                              <span>Score</span>
                              {sortField === 'score' && (
                                sortDirection === 'asc' ?
                                  <ChevronUp className="h-3 w-3" /> :
                                  <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-center">
                            <span className="text-gray-300 font-medium text-sm">Action</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-700">
                        {getSortedTorrents().map((torrent, index) => (
                          <tr key={index} className="bg-black/10 hover:bg-white/5 transition-colors">
                            <td className="px-4 py-3">
                              <div className="flex flex-col">
                                {torrent.detailsUrl ? (
                                  <a
                                    href={torrent.detailsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-plex-orange hover:text-plex-orange/90 text-sm font-medium truncate max-w-xs hover:underline cursor-pointer"
                                    title={`Open ${torrent.title} details on ${torrent.tracker}`}
                                  >
                                    {torrent.title}
                                  </a>
                                ) : (
                                  <span className="text-white text-sm font-medium truncate max-w-xs" title={torrent.title}>
                                    {torrent.title}
                                  </span>
                                )}
                                <div className="flex items-center space-x-2 mt-1">
                                  {getQualityFromTitle(torrent.title) && (
                                    <span className="bg-blue-600 px-2 py-0.5 rounded text-xs text-white">
                                      {getQualityFromTitle(torrent.title)}
                                    </span>
                                  )}
                                  {getResolutionFromTitle(torrent.title) && (
                                    <span className="bg-green-600 px-2 py-0.5 rounded text-xs text-white">
                                      {getResolutionFromTitle(torrent.title)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="bg-gray-700 px-2 py-1 rounded text-xs text-gray-300">
                                {torrent.tracker}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span className="text-gray-300 text-sm">
                                {torrent.size}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center space-x-2">
                                <span className="text-green-400 text-sm font-medium">
                                  ↑{torrent.seeders}
                                </span>
                                <span className="text-red-400 text-sm">
                                  ↓{torrent.leechers}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center">
                              {torrent.score !== undefined ? (
                                <span className={`inline-flex items-center justify-center min-w-[2.5rem] px-2 py-1 rounded font-bold text-sm text-white ${getScoreBgColor(torrent.score)}`}>
                                  {torrent.score}
                                </span>
                              ) : (
                                <span className="text-gray-500 text-sm">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <div className="flex items-center justify-center space-x-1">
                                <Tooltip content="Send torrent to Put.io" position="top">
                                  <Button
                                    onClick={() => {
                                      console.log('[TorrentSearchModal] Send to Put.io button clicked!', {
                                        torrentTitle: torrent.title,
                                        downloadUrl: torrent.downloadUrl,
                                        isDisabled: downloadingUrl === torrent.downloadUrl
                                      });
                                      handleDownload(torrent.downloadUrl, torrent.title);
                                    }}
                                    disabled={downloadsOff || downloadingUrl === torrent.downloadUrl}
                                    variant="ghost"
                                    className="flex items-center space-x-1 text-plex-orange border border-white/15 hover:bg-white/10 px-2 py-1"
                                  >
                                    {downloadingUrl === torrent.downloadUrl ? (
                                      <Loader className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <ExternalLink className="h-3 w-3" />
                                    )}
                                    <span className="text-xs">Send to Put.io</span>
                                  </Button>
                                </Tooltip>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : searchQuery && !searching ? (
                <div className="p-8 text-center">
                  <FindReplace className="w-12 h-12 mx-auto mb-4 text-gray-500" />
                  <p className="text-gray-400">
                    No torrents found with current search criteria.
                  </p>
                  {torrentAvailability && torrentAvailability.count > 0 && (
                    <div className="mt-4 p-3 bg-yellow-900/30 border border-yellow-600/30 rounded-lg">
                      <p className="text-yellow-400 text-sm">
                        However, our system previously found <strong>{torrentAvailability.count} sources</strong> for this {episodeData ? 'episode' : 'movie'}.
                        Try adjusting your search terms or filters.
                      </p>
                    </div>
                  )}
                </div>
              ) : null}

            {/* Detailed Filtering Information Panel */}
            {showDetailsPanel && filteringStats && (
              <div className="mt-6 space-y-6">
                <div className="border-t border-gray-700 pt-6">
                  <h3 className="text-lg font-semibold text-white mb-4">Filtering Details</h3>

                  {/* Summary Statistics */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
                    <div className="bg-blue-900/20 border border-blue-600/30 rounded-lg p-4">
                      <div className="text-sm text-blue-300 mb-1">Initial Results</div>
                      <div className="text-2xl font-bold text-white">
                        {filteringStats.totalResults}
                      </div>
                      <div className="text-xs text-gray-400 mt-1">From Jackett</div>
                    </div>

                    <div className="bg-red-900/20 border border-red-600/30 rounded-lg p-4">
                      <div className="text-sm text-red-300 mb-1">Filtered Out</div>
                      <div className="text-2xl font-bold text-white">
                        {filteringStats.totalResults - filteringStats.finalResults}
                      </div>
                      <div className="text-xs text-gray-400 mt-1">Didn't pass filters</div>
                    </div>

                    <div className="bg-green-900/20 border border-green-600/30 rounded-lg p-4">
                      <div className="text-sm text-green-300 mb-1">Final Results</div>
                      <div className="text-2xl font-bold text-white">
                        {filteringStats.finalResults}
                      </div>
                      <div className="text-xs text-gray-400 mt-1">Passed all filters</div>
                    </div>

                    <div className="bg-purple-900/20 border border-purple-600/30 rounded-lg p-4">
                      <div className="text-sm text-purple-300 mb-1">Pass Rate</div>
                      <div className="text-2xl font-bold text-white">
                        {filteringStats.totalResults > 0
                          ? ((filteringStats.finalResults / filteringStats.totalResults) * 100).toFixed(1)
                          : 0}%
                      </div>
                      <div className="text-xs text-gray-400 mt-1">Success ratio</div>
                    </div>
                  </div>

                  {/* Filtering Funnel */}
                  <FilteringFunnel stats={filteringStats} />

                  {/* Per-Torrent Filter Decisions */}
                  {filteringDecisions.length > 0 && (
                    <div className="mt-6">
                      <h4 className="text-sm font-medium text-white mb-3">
                        Per-Torrent Filter Decisions ({filteringDecisions.length} total)
                      </h4>
                      <div className="max-h-96 overflow-y-auto space-y-2">
                        {filteringDecisions.slice(0, 50).map((decision, idx) => (
                          <div
                            key={idx}
                            className={`rounded-lg border p-3 ${
                              decision.passed
                                ? 'bg-green-900/10 border-green-600/30'
                                : 'bg-red-900/10 border-red-600/30'
                            }`}
                          >
                            <div className="flex items-start justify-between mb-2">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center space-x-2 mb-1">
                                  <span className={`text-xs font-medium ${decision.passed ? 'text-green-300' : 'text-red-300'}`}>
                                    {decision.passed ? '✓ PASSED' : '✗ FILTERED'}
                                  </span>
                                  <span className="text-xs text-gray-400">•</span>
                                  <span className="text-xs text-gray-400">{decision.tracker}</span>
                                </div>
                                <h5 className="text-xs text-white font-medium truncate" title={decision.torrentTitle}>
                                  {decision.torrentTitle}
                                </h5>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
                              <div className={decision.filters?.seeders?.passed ? 'text-green-400' : 'text-red-400'}>
                                {decision.filters?.seeders?.passed ? '✓' : '✗'} Seeders: {decision.filters?.seeders?.actual ?? '?'}/{decision.filters?.seeders?.minimum ?? '?'}
                              </div>
                              <div className={decision.filters?.contentMatch?.passed ? 'text-green-400' : 'text-red-400'}>
                                {decision.filters?.contentMatch?.passed ? '✓' : '✗'} Content
                                {!decision.filters?.contentMatch?.passed && (
                                  <span className="ml-1 text-red-300">
                                    ({decision.filters?.contentMatch?.matchResult?.rejectionReason || decision.filters?.contentMatch?.reason || 'No match'})
                                  </span>
                                )}
                              </div>
                              <div className={decision.filters?.excludedTerms?.passed ? 'text-green-400' : 'text-red-400'}>
                                {decision.filters?.excludedTerms?.passed ? '✓' : '✗'} Terms
                                {decision.filters?.excludedTerms?.matchedTerm && (
                                  <span className="ml-1 font-mono bg-red-900/50 px-1 rounded text-red-300">{decision.filters.excludedTerms.matchedTerm}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                        {filteringDecisions.length > 50 && (
                          <div className="text-center text-xs text-gray-400 py-2">
                            Showing first 50 of {filteringDecisions.length} decisions
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
        </div>
      </div>
    </div>
  );

  // Render modal in a portal to avoid z-index stacking issues
  return createPortal(modalOrDrawerContent, document.body);
};