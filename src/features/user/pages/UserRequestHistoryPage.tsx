import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, Download, Check, X, LayoutGrid, LayoutList, History, Film, Drama as Tv, ChevronDown } from '../../../shared/components/ui/icons';
import { Movie, TVShow, MovieRequest, TVShowRequest } from '../../../shared/types';
import { useAuth } from '../../authentication/AuthContext';
import { useUserRequests } from '../hooks/useUserRequests';
import { useUserTVShowRequests } from '../hooks/useUserTVShowRequests';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { PlexAvailabilityBadge } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { extractYear } from '../../../shared/utils/dateUtils';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { BottomDrawer } from '../../../shared/components/ui/BottomDrawer';
import { useUI } from '../../../shared/contexts/UIContext';
import { REQUEST_STATUS_LABELS, requestStatusLabel } from '../../../shared/utils/requestStatusLabels';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { ReadyBadge } from '../../../shared/components/ui/ReadyBadge';
import { useEpisodeRequests } from '../../tv-shows/hooks/useEpisodeRequests';
import { movieReadySources, showReadySources, type ReadySources } from '../../../shared/utils/readySources';
import { useDownloadingMovies } from '../../movies/contexts/DownloadingMoviesContext';
import { useDownloadingEpisodes } from '../../tv-shows/contexts/DownloadingEpisodesContext';
import { movieRequestProgress, showRequestProgress, type RequestProgress } from '../utils/requestProgress';
import { RequestProgressIndicator } from '../components/RequestProgressIndicator';

// Status badge helper functions
const getStatusIcon = (status: string) => {
  switch (status) {
    case 'wanted':
    case 'pending':
      return <Clock className="h-3 w-3" />;
    case 'acquiring':
      return <Download className="h-3 w-3" />;
    case 'downloaded':
    case 'available':
      return <Check className="h-3 w-3" />;
    case 'rejected':
      return <X className="h-3 w-3" />;
    default:
      return <Clock className="h-3 w-3" />;
  }
};

const getStatusColor = (status: string) => {
  switch (status) {
    case 'wanted':
    case 'pending':
      return 'bg-yellow-900/50 text-yellow-300 border border-yellow-600';
    case 'acquiring':
      return 'bg-blue-900/50 text-blue-300 border border-blue-600';
    case 'downloaded':
      return 'bg-blue-900/50 text-blue-300 border border-blue-600';
    case 'available':
      return 'bg-green-900/50 text-green-300 border border-green-600';
    case 'rejected':
      return 'bg-red-900/50 text-red-300 border border-red-600';
    default:
      return 'bg-gray-900/50 text-gray-300 border border-gray-600';
  }
};

const getStatusText = (status: string) => requestStatusLabel(status);

const STATUS_FILTERS: StatusFilter[] = ['pending', 'wanted', 'acquiring', 'available', 'downloaded', 'rejected', 'archived'];

const parseStatusParam = (value: string | null): StatusFilter[] =>
  (value ?? '').split(',').map(s => s.trim()).filter((s): s is StatusFilter => (STATUS_FILTERS as string[]).includes(s));

interface MinePrefs {
  statuses?: StatusFilter[];
  contentType?: ContentType;
  sortField?: SortField;
  sortDirection?: SortDirection;
  viewMode?: ViewMode;
}

/** Per-browser convenience only: storage can be blocked or cleared, so failures fall back to defaults. */
function loadMinePrefs(key: string): MinePrefs {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      statuses: Array.isArray(parsed.statuses) ? parseStatusParam(parsed.statuses.join(',')) : undefined,
      contentType: ['all', 'movies', 'tv-shows'].includes(parsed.contentType) ? parsed.contentType : undefined,
      sortField: ['title', 'status', 'availability', 'requested'].includes(parsed.sortField) ? parsed.sortField : undefined,
      sortDirection: ['asc', 'desc'].includes(parsed.sortDirection) ? parsed.sortDirection : undefined,
      viewMode: ['grid', 'list'].includes(parsed.viewMode) ? parsed.viewMode : undefined,
    };
  } catch {
    return {};
  }
}

function saveMinePrefs(key: string, prefs: MinePrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Storage unavailable (private window, blocked site data): keep working without it.
  }
}

type SortField = 'title' | 'status' | 'availability' | 'requested';
type SortDirection = 'asc' | 'desc';
type ViewMode = 'grid' | 'list';
type ContentType = 'all' | 'movies' | 'tv-shows';
type StatusFilter = 'pending' | 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected' | 'archived';

// Unified request type for display
type UnifiedRequest = {
  id: string;
  type: 'movie' | 'tv-show';
  title: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  rotten_tomatoes?: {
    critics_score?: number;
  };
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  requestedAt: Date;
  status: 'pending' | 'wanted' | 'acquiring' | 'available' | 'downloaded' | 'rejected';
  notes?: string;
  archivedAt?: Date | null;
  availableAt?: Date | null;
  /** Set when wanted and a source is found: the card shows the Ready pill (PLX-345). */
  readySources?: ReadySources | null;
  /** Live download, or Radarr/Sonarr still searching; null shows the status alone. */
  progress?: RequestProgress | null;
  // TV show specific fields
  requestedSeasons?: number[] | 'all';
  requestedEpisodes?: { [seasonNumber: number]: number[] };
  // Original request data for navigation
  movie?: Movie;
  tvShow?: TVShow;
};

// Helper function to format season/episode information
const formatSeasonEpisodeInfo = (request: UnifiedRequest): string | null => {
  if (request.type !== 'tv-show') return null;
  
  const { requestedSeasons, requestedEpisodes } = request;
  
  // If all seasons requested
  if (requestedSeasons === 'all') {
    return 'All Seasons';
  }
  
  // Check if specific episodes are requested
  const hasEpisodes = requestedEpisodes && Object.keys(requestedEpisodes).length > 0;
  
  // If specific seasons requested
  if (requestedSeasons && requestedSeasons.length > 0) {
    const sortedSeasons = [...requestedSeasons].sort((a, b) => a - b);
    const seasonText = sortedSeasons.length === 1 
      ? `S${sortedSeasons[0]}` 
      : `S${sortedSeasons.join(', S')}`;
    
    // If episodes are also specified, show episodes (more specific)
    if (hasEpisodes) {
      const episodeParts: string[] = [];
      Object.entries(requestedEpisodes).forEach(([season, episodes]) => {
        const seasonNum = parseInt(season);
        const sortedEpisodes = [...episodes].sort((a, b) => a - b);
        if (sortedEpisodes.length === 1) {
          episodeParts.push(`S${seasonNum}E${sortedEpisodes[0]}`);
        } else if (sortedEpisodes.length <= 3) {
          // Show individual episodes if 3 or fewer
          episodeParts.push(`S${seasonNum}E${sortedEpisodes.join(', E')}`);
        } else {
          // Show range for many episodes
          episodeParts.push(`S${seasonNum}E${sortedEpisodes[0]}-${sortedEpisodes[sortedEpisodes.length - 1]}`);
        }
      });
      return episodeParts.join(', ');
    }
    
    return seasonText;
  }
  
  // If only specific episodes requested (no seasons)
  if (hasEpisodes) {
    const episodeParts: string[] = [];
    Object.entries(requestedEpisodes).forEach(([season, episodes]) => {
      const seasonNum = parseInt(season);
      const sortedEpisodes = [...episodes].sort((a, b) => a - b);
      if (sortedEpisodes.length === 1) {
        episodeParts.push(`S${seasonNum}E${sortedEpisodes[0]}`);
      } else if (sortedEpisodes.length <= 3) {
        // Show individual episodes if 3 or fewer
        episodeParts.push(`S${seasonNum}E${sortedEpisodes.join(', E')}`);
      } else {
        // Show range for many episodes
        episodeParts.push(`S${seasonNum}E${sortedEpisodes[0]}-${sortedEpisodes[sortedEpisodes.length - 1]}`);
      }
    });
    return episodeParts.join(', ');
  }
  
  return null;
};

/** Poster tracks the same width as the shelves' cards (w-36 sm:w-44), so posters don't grow to fill a wide row. */
const POSTER_GRID = 'grid grid-cols-[repeat(auto-fill,9rem)] sm:grid-cols-[repeat(auto-fill,11rem)] gap-3 sm:gap-4';

// Extract the main content component for reuse in drawer
/**
 * `inDrawer` is the phone's request-history drawer, which scrolls inside itself: it keeps
 * the black panel and the sticky filter bar. On the Requests page (Mine) the content sits
 * on the app's backdrop with no panel of its own, like the Queue tab (PLX-320).
 */
export const UserRequestHistoryContent: React.FC<{ inDrawer?: boolean }> = ({ inDrawer = false }) => {
  const { user } = useAuth();
  const { requests: movieRequests, loading: moviesLoading } = useUserRequests();
  const { requests: tvShowRequests, loading: tvShowsLoading } = useUserTVShowRequests();
  // Show-level rows carry no source count; their episodes do.
  const { episodeRequests } = useEpisodeRequests();
  const { downloadingMovies } = useDownloadingMovies();
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();
  const { isMobile, isTablet } = useViewportDetection();
  const { modals: { closeRequestHistoryDrawer }, state: { modals } } = useUI();
  const isMobileView = isMobile || isTablet;
  // Filters, sort and view are remembered per user in this browser. A `?status=` link
  // (e.g. "wanted" from the Home shelf, comma-separated for several) overrides the saved statuses.
  const prefsKey = `requests-mine-prefs:${user?.username ?? 'anonymous'}`;
  const [savedPrefs] = useState(() => loadMinePrefs(prefsKey));
  const [searchParams] = useSearchParams();
  const [selectedStatuses, setSelectedStatuses] = useState<StatusFilter[]>(() =>
    searchParams.has('status') ? parseStatusParam(searchParams.get('status')) : savedPrefs.statuses ?? []
  );
  const [contentType, setContentType] = useState<ContentType>(savedPrefs.contentType ?? 'all');
  const [sortField, setSortField] = useState<SortField>(savedPrefs.sortField ?? 'requested');
  const [sortDirection, setSortDirection] = useState<SortDirection>(savedPrefs.sortDirection ?? 'desc');
  const [viewMode, setViewMode] = useState<ViewMode>(savedPrefs.viewMode ?? 'grid');
  const [isStatusDrawerOpen, setIsStatusDrawerOpen] = useState(false);
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const filterControlsRef = useRef<HTMLDivElement>(null);
  const [filterControlsHeight, setFilterControlsHeight] = useState(60);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const headerScrollRef = useRef<HTMLDivElement>(null);
  
  const loading = moviesLoading || tvShowsLoading;

  // Force list view on mobile/tablet
  useEffect(() => {
    if (isMobileView) {
      setViewMode('list');
    }
  }, [isMobileView]);

  // Remember the choices. The phone's forced list view is not saved over the desktop choice.
  useEffect(() => {
    const previous = loadMinePrefs(prefsKey);
    saveMinePrefs(prefsKey, {
      statuses: selectedStatuses,
      contentType,
      sortField,
      sortDirection,
      viewMode: isMobileView ? previous.viewMode : viewMode,
    });
  }, [prefsKey, selectedStatuses, contentType, sortField, sortDirection, viewMode, isMobileView]);

  // Convert requests to unified format
  const unifiedRequests = useMemo<UnifiedRequest[]>(() => {
    const movieUnified: UnifiedRequest[] = movieRequests.map((req: MovieRequest) => ({
      id: req.id,
      type: 'movie',
      title: req.movie.title,
      poster_path: req.movie.poster_path,
      release_date: req.movie.release_date,
      vote_average: req.movie.vote_average,
      rotten_tomatoes: req.movie.rotten_tomatoes,
      isAvailableOnPlex: req.movie.isAvailableOnPlex,
      isManualOverride: req.movie.isManualOverride,
      requestedAt: req.requestedAt,
      status: req.status,
      notes: req.notes,
      archivedAt: req.archivedAt,
      availableAt: req.availableAt,
      readySources: movieReadySources(req),
      progress: movieRequestProgress(
        req,
        downloadingMovies.find(dm => String(dm.id) === String(req.id)),
      ),
      movie: req.movie,
    }));

    const tvShowUnified: UnifiedRequest[] = tvShowRequests.map((req: TVShowRequest) => ({
      id: req.id,
      type: 'tv-show',
      title: req.tvshow.name,
      poster_path: req.tvshow.poster_path,
      first_air_date: req.tvshow.first_air_date,
      vote_average: req.tvshow.vote_average,
      rotten_tomatoes: req.tvshow.rotten_tomatoes,
      isAvailableOnPlex: req.tvshow.isAvailableOnPlex,
      isManualOverride: req.tvshow.isManualOverride,
      requestedAt: req.requestedAt,
      status: req.status,
      notes: req.notes,
      archivedAt: req.archivedAt,
      availableAt: req.availableAt,
      requestedSeasons: req.requestedSeasons,
      requestedEpisodes: req.requestedEpisodes,
      readySources: showReadySources(req.status, req.tvshow.id, episodeRequests, user?.username),
      // Only this user's episodes of the show: the row is their request.
      progress: showRequestProgress(
        downloadingEpisodes.filter(de => de.tmdbId === req.tvshow.id && de.requesterName === user?.username),
        episodeRequests.filter(er =>
          er.tvshow.id === req.tvshow.id &&
          er.requestedBy === user?.username &&
          er.status !== 'available' && er.status !== 'rejected'),
      ),
      tvShow: req.tvshow,
    }));

    return [...movieUnified, ...tvShowUnified];
  }, [movieRequests, tvShowRequests, episodeRequests, downloadingMovies, downloadingEpisodes, user?.username]);

  // Filter and sort requests (default sort: newest first)
  const filteredAndSortedRequests = useMemo(() => {
    let filtered = [...unifiedRequests];

    // Apply content type filter
    if (contentType === 'movies') {
      filtered = filtered.filter(req => req.type === 'movie');
    } else if (contentType === 'tv-shows') {
      filtered = filtered.filter(req => req.type === 'tv-show');
    }

    // Apply status filter (multi-select)
    if (selectedStatuses.length > 0) {
      filtered = filtered.filter(req => {
        // Check if status matches any selected status
        const statusMatch = selectedStatuses.includes(req.status as StatusFilter);
        // Check if archived status is selected
        const archivedMatch = selectedStatuses.includes('archived') && 
          req.archivedAt !== null && req.archivedAt !== undefined;
        return statusMatch || archivedMatch;
      });
    }

    // Apply sorting
    filtered.sort((a, b) => {
      let comparison = 0;
      
      switch (sortField) {
        case 'title':
          comparison = a.title.localeCompare(b.title);
          break;
        case 'status': {
          const statusOrder: Record<string, number> = {
            'pending': 0.5,
            'wanted': 1,
            'acquiring': 2,
            'available': 3,
            'downloaded': 4,
            'rejected': 5,
          };
          comparison = (statusOrder[a.status] || 0) - (statusOrder[b.status] || 0);
          break;
        }
        case 'availability': {
          // Use Number.MAX_SAFE_INTEGER for null values to sort them to the end
          // This ensures items without availableAt (non-available status) appear after available items
          const availA = a.availableAt ? new Date(a.availableAt).getTime() : Number.MAX_SAFE_INTEGER;
          const availB = b.availableAt ? new Date(b.availableAt).getTime() : Number.MAX_SAFE_INTEGER;
          comparison = availA - availB;
          break;
        }
        case 'requested':
        default: {
          const dateA = new Date(a.requestedAt).getTime();
          const dateB = new Date(b.requestedAt).getTime();
          comparison = dateA - dateB;
          break;
        }
      }
      
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return filtered;
  }, [unifiedRequests, selectedStatuses, contentType, sortField, sortDirection]);

  const handleItemClick = (request: UnifiedRequest) => {
    // Close request history drawer if open (mobile/tablet)
    if ((isMobile || isTablet) && modals.requestHistoryDrawer.isOpen) {
      closeRequestHistoryDrawer();
      // Small delay to allow drawer close animation before opening details
      setTimeout(() => {
        if (request.type === 'movie' && request.movie) {
          navigateToMovie({
            movie: request.movie,
            context: 'history',
            fromSearchDrawer: false,
          });
        } else if (request.type === 'tv-show' && request.tvShow) {
          navigateToTVShow({
            tvShow: request.tvShow,
            context: 'history',
            fromSearchDrawer: false,
          });
        }
      }, 300);
    } else {
      // Desktop or drawer not open - navigate normally
      if (request.type === 'movie' && request.movie) {
        navigateToMovie({
          movie: request.movie,
          context: 'history',
          fromSearchDrawer: false,
        });
      } else if (request.type === 'tv-show' && request.tvShow) {
        navigateToTVShow({
          tvShow: request.tvShow,
          context: 'history',
          fromSearchDrawer: false,
        });
      }
    }
  };

  const formatDate = (date: Date | string) => {
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    return dateObj.toLocaleDateString('en-US', {
      year: '2-digit',
      month: 'numeric',
      day: 'numeric'
    });
  };

  // Get count for each status
  const getStatusCounts = () => {
    const pending = unifiedRequests.filter(req => req.status === 'pending').length;
    const wanted = unifiedRequests.filter(req => req.status === 'wanted').length;
    const acquiring = unifiedRequests.filter(req => req.status === 'acquiring').length;
    const available = unifiedRequests.filter(req => req.status === 'available').length;
    const rejected = unifiedRequests.filter(req => req.status === 'rejected').length;
    const archived = unifiedRequests.filter(req => req.archivedAt !== null && req.archivedAt !== undefined).length;

    return { pending, wanted, acquiring, available, rejected, archived };
  };

  const statusCounts = getStatusCounts();

  // Status filter options
  // "Awaiting approval" only exists while movies go through Radarr, so it is hidden when empty.
  const statusOptions: Array<{ value: StatusFilter; label: string; icon: React.ReactNode; count: number }> = [
    ...(statusCounts.pending > 0
      ? [{ value: 'pending' as const, label: REQUEST_STATUS_LABELS.pending, icon: <Clock className="w-4 h-4" />, count: statusCounts.pending }]
      : []),
    { value: 'wanted', label: REQUEST_STATUS_LABELS.wanted, icon: <Clock className="w-4 h-4" />, count: statusCounts.wanted },
    { value: 'acquiring', label: REQUEST_STATUS_LABELS.acquiring, icon: <Download className="w-4 h-4" />, count: statusCounts.acquiring },
    { value: 'available', label: REQUEST_STATUS_LABELS.available, icon: <Check className="w-4 h-4" />, count: statusCounts.available },
    { value: 'rejected', label: REQUEST_STATUS_LABELS.rejected, icon: <X className="w-4 h-4" />, count: statusCounts.rejected },
    { value: 'archived', label: 'Archived', icon: <History className="w-4 h-4" />, count: statusCounts.archived },
  ];

  // Toggle status selection
  const toggleStatus = (status: StatusFilter) => {
    setSelectedStatuses(prev => 
      prev.includes(status) 
        ? prev.filter(s => s !== status)
        : [...prev, status]
    );
  };

  // Get display text for status filter button
  const getStatusFilterDisplayText = () => {
    if (selectedStatuses.length === 0) return 'All Statuses';
    if (selectedStatuses.length === 1) {
      const option = statusOptions.find(opt => opt.value === selectedStatuses[0]);
      return option?.label || 'Status';
    }
    return `${selectedStatuses.length} selected`;
  };

  // Handle click outside for dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(event.target as Node)) {
        setIsStatusDropdownOpen(false);
      }
    };

    if (isStatusDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isStatusDropdownOpen]);

  // Measure filter controls height for sticky table header positioning
  useEffect(() => {
    const updateFilterHeight = () => {
      if (filterControlsRef.current) {
        const height = filterControlsRef.current.getBoundingClientRect().height;
        setFilterControlsHeight(height);
      }
    };

    // Initial measurement with a slight delay to ensure DOM is ready
    const timeoutId = setTimeout(updateFilterHeight, 0);
    
    // Update on resize
    window.addEventListener('resize', updateFilterHeight);
    
    // Use ResizeObserver for more accurate measurements
    let resizeObserver: ResizeObserver | null = null;
    if (filterControlsRef.current && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateFilterHeight);
      resizeObserver.observe(filterControlsRef.current);
    }

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('resize', updateFilterHeight);
      if (resizeObserver && filterControlsRef.current) {
        resizeObserver.unobserve(filterControlsRef.current);
      }
    };
  }, []);

  // Sync horizontal scroll between header and table body
  useEffect(() => {
    const tableScroll = tableScrollRef.current;
    const headerScroll = headerScrollRef.current;
    
    if (!tableScroll || !headerScroll) return;

    const handleTableScroll = () => {
      headerScroll.scrollLeft = tableScroll.scrollLeft;
    };

    const handleHeaderScroll = () => {
      tableScroll.scrollLeft = headerScroll.scrollLeft;
    };

    tableScroll.addEventListener('scroll', handleTableScroll);
    headerScroll.addEventListener('scroll', handleHeaderScroll);

    return () => {
      tableScroll.removeEventListener('scroll', handleTableScroll);
      headerScroll.removeEventListener('scroll', handleHeaderScroll);
    };
  }, [filteredAndSortedRequests.length]);

  if (!user) {
    return (
      <div className="min-h-screen bg-plex-black text-white flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-400">Please log in to view your request history.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={inDrawer ? 'bg-plex-black text-white px-4' : 'text-white'}>
      <div className="w-full">
        {/* Controls Row - Responsive layout - Sticky */}
        <div ref={filterControlsRef} className={`${inDrawer ? 'sticky top-0 z-30 bg-plex-black backdrop-blur-sm -mx-4 px-4 pt-2' : 'relative z-30'} pb-3 sm:pb-4 flex flex-wrap gap-2 sm:gap-3 items-center mb-3 sm:mb-4 border-b border-plex-gray/30`}>
          {/* Content Type Filter - Pill buttons */}
          <div className="flex bg-gray-800/50 rounded-full p-1">
            <button
              onClick={() => setContentType('all')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                contentType === 'all'
                  ? 'bg-plex-orange text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>All</span>
            </button>
            <button
              onClick={() => setContentType('movies')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                contentType === 'movies'
                  ? 'bg-plex-orange text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Film className="w-4 h-4" />
              <span>Movies</span>
            </button>
            <button
              onClick={() => setContentType('tv-shows')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                contentType === 'tv-shows'
                  ? 'bg-plex-orange text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>TV</span>
            </button>
          </div>

          {/* Status Filter - Multi-select dropdown */}
          <div className={`relative ${isMobileView ? 'ml-auto' : ''}`} ref={statusDropdownRef}>
            <button
              onClick={() => {
                if (isMobileView) {
                  setIsStatusDrawerOpen(true);
                } else {
                  setIsStatusDropdownOpen(!isStatusDropdownOpen);
                }
              }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap min-w-[120px] justify-center ${
                selectedStatuses.length > 0
                  ? 'bg-plex-orange text-white'
                  : 'bg-gray-800/50 text-gray-400 hover:text-white'
              }`}
            >
              <span className="truncate">{getStatusFilterDisplayText()}</span>
              <ChevronDown className={`w-4 h-4 transition-transform flex-shrink-0 ${isStatusDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Desktop Dropdown */}
            {!isMobileView && isStatusDropdownOpen && (
              <div className="absolute left-0 top-full mt-2 w-56 bg-plex-black border border-plex-gray-light rounded-lg shadow-xl z-50">
                <div className="p-2">
                  {statusOptions.map((option) => (
                    <label
                      key={option.value}
                      className="flex items-center justify-between p-2 hover:bg-plex-gray-light cursor-pointer rounded"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedStatuses.includes(option.value)}
                          onChange={() => toggleStatus(option.value)}
                          className="rounded border-plex-gray-light bg-plex-gray text-plex-orange focus:ring-plex-orange focus:ring-offset-0"
                        />
                        <div className="flex items-center gap-2 text-sm text-white">
                          {option.icon}
                          <span>{option.label}</span>
                        </div>
                      </div>
                      <span className="text-xs text-gray-400">({option.count})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* View Mode Toggle - Hidden on mobile when in list view for better UX */}
          {!isMobileView && (
            <div className="flex items-center bg-plex-gray border border-plex-gray-light rounded-lg">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-2 sm:p-2 rounded-l-lg transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-plex-orange text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
                title="Grid View"
              >
                <LayoutGrid className="h-5 w-5" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-2 sm:p-2 rounded-r-lg transition-colors ${
                  viewMode === 'list'
                    ? 'bg-plex-orange text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
                title="List View"
              >
                <LayoutList className="h-5 w-5" />
              </button>
            </div>
          )}

          {/* Sort Toggle - Only show in grid view on desktop, list view uses column headers */}
          {!isMobileView && viewMode === 'grid' && (
            <button
              onClick={() => {
                if (sortField === 'requested') {
                  setSortDirection(sortDirection === 'desc' ? 'asc' : 'desc');
                } else {
                  setSortField('requested');
                  setSortDirection('desc');
                }
              }}
              className="flex items-center space-x-1 sm:space-x-2 px-3 sm:px-4 py-2 bg-gray-800/50 hover:bg-gray-700/50 rounded-lg transition-colors text-sm whitespace-nowrap text-gray-300 hover:text-white"
            >
              <span className="hidden sm:inline">
                {sortField === 'requested' && sortDirection === 'desc' ? 'Newest First' : 'Oldest First'}
              </span>
              <span className="sm:hidden">
                {sortField === 'requested' && sortDirection === 'desc' ? 'Newest' : 'Oldest'}
              </span>
            </button>
          )}
        </div>

        {/* Mobile Status Filter Drawer */}
        {isMobileView && (
          <BottomDrawer
            isOpen={isStatusDrawerOpen}
            onClose={() => setIsStatusDrawerOpen(false)}
            title="Filter by Status"
            zIndex={470}
            backdropZIndex={460}
          >
            <div className="space-y-2">
              {statusOptions.map((option) => (
                <label
                  key={option.value}
                  className="flex items-center justify-between p-3 hover:bg-plex-gray-light cursor-pointer rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selectedStatuses.includes(option.value)}
                      onChange={() => toggleStatus(option.value)}
                      className="rounded border-plex-gray-light bg-plex-gray text-plex-orange focus:ring-plex-orange focus:ring-offset-0 w-5 h-5"
                    />
                    <div className="flex items-center gap-2 text-base text-white">
                      {option.icon}
                      <span>{option.label}</span>
                    </div>
                  </div>
                  <span className="text-sm text-gray-400">({option.count})</span>
                </label>
              ))}
            </div>
          </BottomDrawer>
        )}

        {/* Loading State: poster outlines in grid view, a spinner for the table */}
        {loading && viewMode === 'grid' && (
          <div className={POSTER_GRID} data-testid="mine-grid-skeleton" aria-busy="true" aria-label="Loading your requests">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="animate-pulse" aria-hidden="true">
                <div className="aspect-[2/3] rounded-lg border border-plex-gray bg-plex-gray/60" />
                <div className="pt-1.5 sm:pt-2 space-y-0.5 sm:space-y-1">
                  <div className="flex h-4 sm:h-5 items-center"><div className="h-3 sm:h-3.5 w-4/5 rounded bg-plex-gray/60" /></div>
                  <div className="flex h-4 items-center"><div className="h-2.5 sm:h-3 w-3/5 rounded bg-plex-gray/60" /></div>
                </div>
              </div>
            ))}
          </div>
        )}
        {loading && viewMode !== 'grid' && (
          <div className="text-center py-12">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-plex-orange"></div>
            <p className="mt-4 text-gray-400">Loading your requests...</p>
          </div>
        )}

        {/* Empty State */}
        {!loading && filteredAndSortedRequests.length === 0 && (
          selectedStatuses.length === 0 && contentType === 'all' ? (
            <EmptyState
              icon={History}
              className="py-12"
              message="You haven't requested anything yet. Find a movie or show and tap Request."
              action={{ label: 'Browse Discover', to: '/discover' }}
            />
          ) : (
            <EmptyState
              icon={History}
              className="py-12"
              message="None of your requests match these filters."
              action={{ label: 'Show all requests', onClick: () => { setSelectedStatuses([]); setContentType('all'); } }}
            />
          )
        )}

        {/* Grid View */}
        {!loading && filteredAndSortedRequests.length > 0 && viewMode === 'grid' && (
          <div className={POSTER_GRID}>
            {filteredAndSortedRequests.map((request) => (
              <div
                key={request.id}
                className="group cursor-pointer"
                onClick={() => handleItemClick(request)}
              >
                {/* Poster Card */}
                <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark hover:outline hover:outline-2 hover:outline-plex-orange transition-all">
                  <FadeInPoster
                    posterPath={request.poster_path}
                    alt={request.title}
                    className="w-full aspect-[2/3] object-contain"
                    fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
                  />

                  {/* Dark gradient for better overlay visibility */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"></div>

                  {/* Download progress, or Radarr/Sonarr still searching. Fades on hover for the request info. */}
                  {request.progress && <RequestProgressIndicator progress={request.progress} variant="overlay" />}

                  {/* Status badge - Responsive sizing */}
                  <div className="absolute top-1 sm:top-2 right-1 sm:right-2 z-10">
                    {request.readySources ? (
                      <ReadyBadge count={request.readySources.count} healthScore={request.readySources.healthScore} />
                    ) : (
                      <div className={`flex items-center px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs font-medium ${getStatusColor(request.status)}`}>
                        {getStatusIcon(request.status)}
                        <span className="ml-1 hidden sm:inline">{getStatusText(request.status)}</span>
                      </div>
                    )}
                  </div>

                  {/* Archived badge - Responsive sizing */}
                  {request.archivedAt && (
                    <div className="absolute top-1 sm:top-2 left-1 sm:left-2 z-10">
                      <div className="bg-gray-900/90 text-gray-300 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded text-xs font-medium border border-gray-600">
                        <span className="hidden sm:inline">Archived</span>
                        <span className="sm:hidden">Arch</span>
                      </div>
                    </div>
                  )}

                  {/* Request info hover overlay */}
                  <div className="absolute left-2 right-2 bottom-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <div className="text-white text-xs space-y-1">
                      {request.type === 'tv-show' && formatSeasonEpisodeInfo(request) && (
                        <div className="text-plex-orange/90 text-xs">
                          {formatSeasonEpisodeInfo(request)}
                        </div>
                      )}
                      {request.notes && (
                        <div className="text-gray-400 text-xs truncate">
                          Note: {request.notes}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Content details - Mobile optimized */}
                <div className="pt-1.5 sm:pt-2 space-y-0.5 sm:space-y-1">
                  <div className="flex items-center space-x-1.5 min-w-0">
                    <h3 className="text-white font-medium text-xs sm:text-sm truncate flex-1 min-w-0" title={request.title}>
                      {request.title}
                    </h3>
                    {request.type === 'tv-show' && (
                      <span className="text-[10px] sm:text-xs text-plex-orange bg-plex-orange/20 px-1.5 py-0.5 rounded flex-shrink-0">
                        TV
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col space-y-0.5 text-xs text-gray-400">
                    <span className="text-[10px] sm:text-xs">
                      {(request.release_date || request.first_air_date) && (
                        <>{extractYear(request.release_date || request.first_air_date || '')} · </>
                      )}
                      Requested {formatDate(request.requestedAt)}
                    </span>
                    {request.type === 'tv-show' && formatSeasonEpisodeInfo(request) && (
                      <span className="text-[10px] sm:text-xs text-plex-orange/80">
                        {formatSeasonEpisodeInfo(request)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* List/Table View - Horizontal scroll on mobile */}
        {!loading && filteredAndSortedRequests.length > 0 && viewMode === 'list' && (
          <div className={inDrawer ? 'bg-plex-dark -mx-4' : 'bg-plex-dark/60 rounded-lg overflow-hidden'}>
            {/* Sticky header - outside overflow container */}
            <div 
              ref={headerScrollRef}
              className="sticky z-20 bg-plex-gray border-b border-plex-gray-light backdrop-blur-sm overflow-x-auto"
              style={{ top: `${filterControlsHeight}px` }}
            >
              <table className="w-full border-collapse" style={{ tableLayout: 'fixed', width: '100%' }}>
                <colgroup>
                  <col style={{ width: isMobileView ? '50px' : '90px' }} />
                  <col style={{ width: isMobileView ? '120px' : '300px' }} />
                  <col style={{ width: isMobileView ? '60px' : '80px' }} />
                  <col style={{ width: '100px', display: isMobileView ? 'none' : 'table-column' }} />
                  <col style={{ width: isMobileView ? '60px' : '80px' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="px-1.5 sm:px-4 py-2 sm:py-3"></th>
                    <th 
                      className="px-1.5 sm:px-4 py-2 sm:py-3 text-left text-xs sm:text-sm font-medium text-gray-300 cursor-pointer hover:text-white transition-colors select-none"
                      onClick={() => {
                        if (sortField === 'title') {
                          setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortField('title');
                          setSortDirection('asc');
                        }
                      }}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Title</span>
                        {sortField === 'title' && (
                          <span className="text-plex-orange">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                        )}
                      </div>
                    </th>
                    <th 
                      className="px-1.5 sm:px-4 py-2 sm:py-3 text-left text-xs sm:text-sm font-medium text-gray-300 whitespace-nowrap cursor-pointer hover:text-white transition-colors select-none"
                      onClick={() => {
                        if (sortField === 'status') {
                          setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortField('status');
                          setSortDirection('asc');
                        }
                      }}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Status</span>
                        {sortField === 'status' && (
                          <span className="text-plex-orange">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                        )}
                      </div>
                    </th>
                    <th 
                      className="px-1.5 sm:px-4 py-2 sm:py-3 text-left text-xs sm:text-sm font-medium text-gray-300 hidden md:table-cell cursor-pointer hover:text-white transition-colors select-none"
                      onClick={() => {
                        if (sortField === 'availability') {
                          setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortField('availability');
                          setSortDirection('asc');
                        }
                      }}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Availability</span>
                        {sortField === 'availability' && (
                          <span className="text-plex-orange">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                        )}
                      </div>
                    </th>
                    <th 
                      className="px-1.5 sm:px-4 py-2 sm:py-3 text-left text-xs sm:text-sm font-medium text-gray-300 whitespace-nowrap cursor-pointer hover:text-white transition-colors select-none"
                      onClick={() => {
                        if (sortField === 'requested') {
                          setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortField('requested');
                          setSortDirection('desc');
                        }
                      }}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Requested</span>
                        {sortField === 'requested' && (
                          <span className="text-plex-orange">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                        )}
                      </div>
                    </th>
                  </tr>
                </thead>
              </table>
            </div>
            {/* Table body - with horizontal scroll */}
            <div ref={tableScrollRef} className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ tableLayout: 'fixed', width: '100%' }}>
                <colgroup>
                  <col style={{ width: isMobileView ? '50px' : '90px' }} />
                  <col style={{ width: isMobileView ? '120px' : '300px' }} />
                  <col style={{ width: isMobileView ? '60px' : '80px' }} />
                  <col style={{ width: '100px', display: isMobileView ? 'none' : 'table-column' }} />
                  <col style={{ width: isMobileView ? '60px' : '80px' }} />
                </colgroup>
                <tbody className="divide-y divide-plex-gray">
                {filteredAndSortedRequests.map((request) => (
                  <tr
                    key={request.id}
                    className="hover:bg-plex-gray/50 cursor-pointer transition-colors"
                    onClick={() => handleItemClick(request)}
                  >
                    {/* Poster */}
                    <td className="px-1.5 sm:px-4 py-2 sm:py-3">
                      <div className="w-[65px] h-[91px] sm:w-[70px] sm:h-[98px] rounded overflow-hidden border border-plex-gray-light flex-shrink-0 ml-2 sm:ml-0">
                        <FadeInPoster
                          posterPath={request.poster_path}
                          alt={request.title}
                          className="w-full h-full object-cover"
                          fallbackClassName="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
                        />
                      </div>
                    </td>

                    {/* Title & Year */}
                    <td className="px-1.5 sm:px-4 py-2 sm:py-3 text-left">
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
                          <span className="text-white font-medium text-xs sm:text-base truncate flex-1 min-w-0" title={request.title}>
                            {request.title}
                          </span>
                          {request.type === 'tv-show' && (
                            <span className="text-[9px] sm:text-xs text-plex-orange bg-plex-orange/20 px-1 sm:px-1.5 py-0.5 rounded flex-shrink-0">
                              TV
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col space-y-0.5 mt-0.5 min-w-0">
                          <span className="text-[10px] sm:text-sm text-gray-400 truncate">
                            {(request.release_date || request.first_air_date) && 
                              extractYear(request.release_date || request.first_air_date || '')}
                          </span>
                          {request.type === 'tv-show' && formatSeasonEpisodeInfo(request) && (
                            <span className="text-[10px] sm:text-xs text-plex-orange/80 truncate">
                              {formatSeasonEpisodeInfo(request)}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Request Status */}
                    <td className="px-1.5 sm:px-4 py-2 sm:py-3">
                      <div className="flex flex-col space-y-0.5 sm:space-y-1">
                        {request.readySources ? (
                          <ReadyBadge className="w-fit" count={request.readySources.count} healthScore={request.readySources.healthScore} />
                        ) : (
                          <div className={`flex items-center px-1 sm:px-2 py-0.5 sm:py-1 rounded text-[10px] sm:text-xs font-medium ${getStatusColor(request.status)} w-fit`}>
                            <span className="text-[10px] sm:text-xs">{getStatusIcon(request.status)}</span>
                            <span className="ml-0.5 sm:ml-1 whitespace-nowrap text-[10px] sm:text-xs">{getStatusText(request.status)}</span>
                          </div>
                        )}
                        {request.progress && <RequestProgressIndicator progress={request.progress} variant="inline" />}
                        {request.archivedAt && (
                          <span className="text-[9px] sm:text-xs text-gray-500">(Archived)</span>
                        )}
                      </div>
                    </td>

                    {/* Availability on Plex - Hidden on mobile */}
                    <td className="px-1.5 sm:px-4 py-2 sm:py-3 text-left hidden md:table-cell">
                      {request.status === 'available' && request.availableAt ? (
                        <div className="text-xs text-green-300">
                          {formatDate(request.availableAt)}
                        </div>
                      ) : request.status === 'available' ? (
                        <div className="text-xs text-green-300">
                          {formatDate(request.requestedAt)}
                        </div>
                      ) : request.isAvailableOnPlex ? (
                        <PlexAvailabilityBadge
                          isAvailableOnPlex={request.isAvailableOnPlex}
                          isManualOverride={request.isManualOverride}
                        />
                      ) : (
                        <span className="text-xs text-gray-500">—</span>
                      )}
                    </td>

                    {/* Date Requested */}
                    <td className="px-1.5 sm:px-4 py-2 sm:py-3 text-left text-[10px] sm:text-sm text-gray-300 whitespace-nowrap">
                      <span>{formatDate(request.requestedAt)}</span>
                    </td>
                  </tr>
                ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Export wrapper component for route usage with full page layout
export const UserRequestHistoryPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-plex-black text-white pt-24 pb-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6 sm:mb-8">
          {/* Title Row - Always visible */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-2 sm:space-x-3 flex-1 min-w-0">
              <History className="h-6 w-6 sm:h-8 sm:w-8 text-plex-orange flex-shrink-0" />
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold truncate">Request History</h1>
            </div>
          </div>
        </div>
        <UserRequestHistoryContent />
      </div>
    </div>
  );
};
