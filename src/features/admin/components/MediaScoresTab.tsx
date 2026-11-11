import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { apiClient } from '../../../shared/utils/apiClient';
import { Trash2, RefreshCw, X, AlertCircle, Flag, ArrowUp, ChevronDown, Film, TVIcon, Filter } from '../../../shared/components/ui/icons';
import { RottenTomatoesIcon } from '../../../shared/components/ui/RottenTomatoesIcon';
import { TMDBIcon } from '../../../shared/components/ui/icons';
import { formatTmdbRatingAsPercentage, isValidTmdbRating, tmdbRatingToPercentage } from '../../../shared/utils/ratingUtils';
import { DeletionConfirmModal } from './DeletionConfirmModal';
import { ScoringConfigPanel } from './ScoringConfigPanel';
import { BottomDrawer } from '../../../shared/components/ui/BottomDrawer';
import { useUI } from '../../../shared/contexts/UIContext';
import { appUrl } from '../../../shared/utils/basePath';

interface MediaScore {
  id: number;
  mediaType: 'movie' | 'tv';
  plexRatingKey: string;
  tmdbId: number | null;
  title: string;
  year: number | null;
  finalScore: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scoreBreakdown: any;
  isUpgradeCandidate: boolean;
  markedForDeletion: boolean;
  markedForUpgrade: boolean;
  markedAt: string | null;
  lastCalculated: string;
  fileSize: number | null;
}

type CategoryFilter = 'all' | 'deletion' | 'upgrade' | 'marked-deletion' | 'marked-upgrade' | 'neither';

type RatingFilter = 'rt-certified-fresh' | 'rt-fresh' | 'rt-rotten' | 'tmdb-excellent' | 'tmdb-good' | 'tmdb-mixed' | 'tmdb-poor' | 'no-rating';

interface Filters {
  titleSearch: string;
  mediaTypes: Array<'movie' | 'tv'>;
  categories: CategoryFilter[];
  minScore: number;
  maxScore: number;
  qualities: string[];
  ratings: RatingFilter[];
}

interface SummaryData {
  total: number;
  deletionCandidates: number;
  upgradeCandidates: number;
  markedForDeletion: number;
  markedForUpgrade: number;
  neither: number;
}

interface MediaScoresTabProps {
  onRecalculationStart?: () => void;
  onRecalculationComplete?: () => void;
  isRecalculating?: boolean;
  isMobile?: boolean;
  onOpenDetail?: (tmdbId: number, mediaType: 'movie' | 'tv', title: string) => void;
}

const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  'all': 'All Media',
  'deletion': 'Deletion Candidates',
  'upgrade': 'Upgrade Candidates',
  'marked-deletion': 'Marked for Deletion',
  'marked-upgrade': 'Marked for Upgrade',
  'neither': 'No Action Needed'
};

const RATING_FILTER_OPTIONS: Array<{ value: RatingFilter; label: string; group: 'rt' | 'tmdb' | 'other' }> = [
  { value: 'rt-certified-fresh', label: 'Certified Fresh (75%+)', group: 'rt' },
  { value: 'rt-fresh', label: 'Fresh (60-74%)', group: 'rt' },
  { value: 'rt-rotten', label: 'Rotten (<60%)', group: 'rt' },
  { value: 'tmdb-excellent', label: 'Excellent (80%+)', group: 'tmdb' },
  { value: 'tmdb-good', label: 'Good (60-79%)', group: 'tmdb' },
  { value: 'tmdb-mixed', label: 'Mixed (40-59%)', group: 'tmdb' },
  { value: 'tmdb-poor', label: 'Poor (<40%)', group: 'tmdb' },
  { value: 'no-rating', label: 'No Rating', group: 'other' },
];

export const MediaScoresTab: React.FC<MediaScoresTabProps> = ({
  onRecalculationStart,
  onRecalculationComplete,
  isRecalculating: parentRecalculating,
  isMobile = false,
  onOpenDetail,
}) => {
  const { toast: { showToast }, modals: { closeNASStorageDrawer } } = useUI();
  const navigate = useNavigate();
  const [items, setItems] = useState<MediaScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<SummaryData | null>(null);
  type SortColumn = 'score' | 'title' | 'year' | 'rating' | 'views' | 'watchScore' | 'quality' | 'qualityScore' | 'lists' | 'listScore' | 'request' | 'lastWatched' | 'fileSize';
  const [sortBy, setSortBy] = useState<SortColumn>('score');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [openFilter, setOpenFilter] = useState<string | null>(null);
  const [recalculationStartTime, setRecalculationStartTime] = useState<Date | null>(null);
  const [filters, setFilters] = useState<Filters>({
    titleSearch: '',
    mediaTypes: [], // Empty = all types
    categories: ['deletion'], // Default to deletion candidates
    minScore: 0,
    maxScore: 5,
    qualities: [], // Empty = all qualities
    ratings: [] // Empty = all ratings
  });
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showSortDrawer, setShowSortDrawer] = useState(false);
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [marking, setMarking] = useState(false);
  const filterRef = useRef<HTMLTableRowElement>(null);

  // Calculate total size of selected items
  const selectedTotalSize = useMemo(() => {
    return items
      .filter(item => selectedItems.has(item.id))
      .reduce((total, item) => total + (item.fileSize || 0), 0);
  }, [items, selectedItems]);

  // Count active filters for mobile badge
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.categories.length > 0) count++;
    if (filters.mediaTypes.length > 0) count++;
    if (filters.qualities.length > 0) count++;
    if (filters.ratings.length > 0) count++;
    const defaultMax = filters.categories.length === 1 && filters.categories[0] === 'deletion' ? 5 : 10;
    if (filters.minScore !== 0 || filters.maxScore !== defaultMax) count++;
    return count;
  }, [filters]);

  // Fetch summary counts for badges
  const fetchSummary = useCallback(async () => {
    try {
      const data = await apiClient.getMediaScoresSummary();
      setSummary(data);
    } catch (err) {
      console.error('Error fetching summary:', err);
    }
  }, []);

  const fetchItems = useCallback(async (silent = false) => {
    try {
      // Only show loading spinner for non-silent fetches (initial load, page change, etc.)
      // Silent fetches are used during progressive recalculation to avoid UI flashing
      if (!silent) {
        setLoading(true);
      }
      setError(null);

      const backendSortBy = getBackendSortBy(sortBy);

      // Convert multi-select filters to API format
      const mediaType = filters.mediaTypes.length === 0 || filters.mediaTypes.length === 2
        ? 'all'
        : filters.mediaTypes[0];
      const category = filters.categories.length === 0
        ? 'all'
        : filters.categories.length === 1
          ? filters.categories[0]
          : 'all'; // Multiple categories selected = show all
      const quality = filters.qualities.length === 1 ? filters.qualities[0] : undefined;

      const showScoreFilter = filters.categories.includes('deletion') || filters.categories.length === 0;

      const response = await apiClient.getDeletionCandidates({
        mediaType,
        category,
        minScore: showScoreFilter ? filters.minScore : undefined,
        maxScore: showScoreFilter ? filters.maxScore : undefined,
        quality,
        sortBy: backendSortBy,
        sortOrder,
        page,
        limit: pageSize,
        recalculationStartTime: recalculationStartTime?.toISOString() || undefined
      });

      // Client-side filtering for multi-select
      let filteredItems = response.items;

      // Filter by title search
      if (filters.titleSearch.trim()) {
        const searchLower = filters.titleSearch.toLowerCase().trim();
        filteredItems = filteredItems.filter(item =>
          item.title.toLowerCase().includes(searchLower)
        );
      }

      // Filter by multiple media types
      if (filters.mediaTypes.length === 1) {
        filteredItems = filteredItems.filter(item => item.mediaType === filters.mediaTypes[0]);
      }

      // Filter by multiple qualities (case-insensitive matching)
      if (filters.qualities.length > 0) {
        filteredItems = filteredItems.filter(item => {
          const quality = (item.scoreBreakdown?.factors?.video_quality || '').toLowerCase();
          return filters.qualities.some(q => {
            const filterQ = q.toLowerCase();
            // Handle SD matching (matches 'sd', 'sdp', etc.)
            if (filterQ === 'sd') return quality.includes('sd');
            // Handle other qualities
            return quality.includes(filterQ);
          });
        });
      }

      // Filter by rating categories
      if (filters.ratings.length > 0) {
        filteredItems = filteredItems.filter(item => {
          const factors = item.scoreBreakdown?.factors || {};
          const rt = factors.rotten_tomatoes;
          const tmdb = factors.tmdb_rating;
          const tmdbPercent = tmdb != null ? tmdb * 10 : null;

          return filters.ratings.some(ratingFilter => {
            switch (ratingFilter) {
              case 'rt-certified-fresh':
                return rt != null && rt >= 75;
              case 'rt-fresh':
                return rt != null && rt >= 60 && rt < 75;
              case 'rt-rotten':
                return rt != null && rt < 60;
              case 'tmdb-excellent':
                return tmdbPercent != null && tmdbPercent >= 80;
              case 'tmdb-good':
                return tmdbPercent != null && tmdbPercent >= 60 && tmdbPercent < 80;
              case 'tmdb-mixed':
                return tmdbPercent != null && tmdbPercent >= 40 && tmdbPercent < 60;
              case 'tmdb-poor':
                return tmdbPercent != null && tmdbPercent < 40;
              case 'no-rating':
                return rt == null && tmdb == null;
              default:
                return true;
            }
          });
        });
      }

      const sortedItems = getSortedItems(filteredItems);
      setItems(sortedItems);
      setTotalPages(response.pagination.totalPages);
      setTotal(response.pagination.total);
    } catch (err) {
      console.error('Error fetching media scores:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch media scores');
    } finally {
      setLoading(false);
    }
  }, [filters, sortBy, sortOrder, page, pageSize, recalculationStartTime]);

  useEffect(() => {
    fetchItems();
    fetchSummary();
  }, [fetchItems, fetchSummary]);

  // Update score range defaults when category changes
  useEffect(() => {
    if (filters.categories.length === 1 && filters.categories[0] === 'deletion') {
      setFilters(prev => ({ ...prev, minScore: 0, maxScore: 5 }));
    } else if (filters.categories.length === 0) {
      setFilters(prev => ({ ...prev, minScore: 0, maxScore: 10 }));
    }
  }, [filters.categories]);

  // Close filter dropdown when clicking outside
  useEffect(() => {
    if (!openFilter) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Check if click is inside the filter row (which contains all dropdowns)
      if (filterRef.current && !filterRef.current.contains(target)) {
        setOpenFilter(null);
      }
    };

    // Use mousedown for faster response
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openFilter]);

  const handleSort = (column: SortColumn) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
  };

  const getBackendSortBy = (column: SortColumn): 'score' | 'title' | 'year' | 'fileSize' | 'lastWatched' => {
    switch (column) {
      case 'title':
      case 'year':
      case 'score':
      case 'lastWatched':
      case 'fileSize':
        return column;
      default:
        return 'score';
    }
  };

  // Helper function to get numeric rank for video quality (higher = better quality)
  const getQualityRank = (quality: string | null | undefined): number => {
    if (!quality) return 0;
    const q = quality.toLowerCase();
    if (q.includes('4k') || q.includes('2160p')) return 5;
    if (q.includes('1080p') || q.includes('1080')) return 4;
    if (q.includes('720p') || q.includes('720')) return 3;
    if (q.includes('480p') || q.includes('480')) return 2;
    if (q.includes('sd') || q.includes('sdp')) return 1;
    return 0; // Unknown
  };

  const getSortedItems = (data: MediaScore[]): MediaScore[] => {
    const backendSortable = ['score', 'title', 'year', 'fileSize', 'lastWatched'];
    if (backendSortable.includes(sortBy)) {
      return data;
    }

    // Client-side sorting for columns not handled by backend
    return [...data].sort((a, b) => {
      const breakdownA = a.scoreBreakdown || {};
      const breakdownB = b.scoreBreakdown || {};
      const factorsA = breakdownA.factors || {};
      const factorsB = breakdownB.factors || {};

      let valueA: number | string = 0;
      let valueB: number | string = 0;

      switch (sortBy) {
        case 'rating':
          valueA = factorsA.rotten_tomatoes ?? tmdbRatingToPercentage(factorsA.tmdb_rating) ?? 0;
          valueB = factorsB.rotten_tomatoes ?? tmdbRatingToPercentage(factorsB.tmdb_rating) ?? 0;
          break;
        case 'views':
          valueA = factorsA.view_count ?? 0;
          valueB = factorsB.view_count ?? 0;
          break;
        case 'watchScore':
          valueA = breakdownA.watch_score ?? 0;
          valueB = breakdownB.watch_score ?? 0;
          break;
        case 'quality':
          // Use numeric rank for proper quality ordering: 4K > 1080p > 720p > 480p > SD
          valueA = getQualityRank(factorsA.video_quality);
          valueB = getQualityRank(factorsB.video_quality);
          break;
        case 'qualityScore':
          valueA = breakdownA.quality_score ?? 0;
          valueB = breakdownB.quality_score ?? 0;
          break;
        case 'lists':
          valueA = factorsA.list_count ?? 0;
          valueB = factorsB.list_count ?? 0;
          break;
        case 'listScore':
          valueA = breakdownA.list_score ?? 0;
          valueB = breakdownB.list_score ?? 0;
          break;
        case 'request':
          valueA = breakdownA.request_score ?? 0;
          valueB = breakdownB.request_score ?? 0;
          break;
        default:
          return 0;
      }

      if (typeof valueA === 'string' && typeof valueB === 'string') {
        return sortOrder === 'asc' ? valueA.localeCompare(valueB) : valueB.localeCompare(valueA);
      }

      const numA = Number(valueA);
      const numB = Number(valueB);
      return sortOrder === 'asc' ? numA - numB : numB - numA;
    });
  };

  const formatLastWatched = (timestamp: number | null | undefined): string => {
    if (!timestamp) return 'Never';
    try {
      const date = new Date(timestamp);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays < 1) return 'Today';
      if (diffDays === 1) return 'Yesterday';
      if (diffDays < 30) return `${diffDays}d ago`;
      if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
      return `${Math.floor(diffDays / 365)}y ago`;
    } catch {
      return 'Unknown';
    }
  };

  const formatFileSize = (bytes: number | null | undefined): string => {
    if (!bytes || bytes === 0) return '-';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let unitIndex = 0;
    let size = bytes;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`;
  };

  const toggleSelection = (id: number) => {
    setSelectedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  };

  const toggleSelectAll = () => {
    if (selectedItems.size === items.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(items.map(c => c.id)));
    }
  };

  // Sync with parent recalculation state
  useEffect(() => {
    if (parentRecalculating && !recalculating) {
      setRecalculating(true);
      setItems([]);
      setTotal(0);
      setTotalPages(0);
      setSelectedItems(new Set());
    }
  }, [parentRecalculating, recalculating]);

  // Progressive results loading during recalculation
  useEffect(() => {
    if (!recalculating) return;

    let lastProcessedCount = 0;
    let fetchInterval: ReturnType<typeof setInterval> | null = null;

    // Fetch immediately after a short delay to start showing results (silent to avoid UI flash)
    const initialFetch = setTimeout(() => {
      fetchItems(true); // silent = true
    }, 500);

    // Then poll frequently for updates
    fetchInterval = setInterval(async () => {
      try {
        const progress = await apiClient.getRecalculationProgress();

        if (progress.isCalculating) {
          const currentProcessed = progress.current;
          // Fetch if we've made progress since last check
          if (currentProcessed > lastProcessedCount) {
            lastProcessedCount = currentProcessed;
            fetchItems(true); // silent = true to avoid UI flash
          }
        } else {
          // Recalculation complete
          if (fetchInterval) clearInterval(fetchInterval);
          setRecalculating(false);
          setRecalculationStartTime(null);
          onRecalculationComplete?.();
          // Final fetch to ensure we have all results (silent to avoid flash)
          fetchItems(true);
          fetchSummary();
        }
      } catch (err) {
        console.error('Error fetching recalculation progress:', err);
        // Still try to fetch items even if progress check fails
        fetchItems(true);
      }
    }, 1000); // Poll every 1 second for faster updates

    return () => {
      clearTimeout(initialFetch);
      if (fetchInterval) clearInterval(fetchInterval);
    };
  }, [recalculating, fetchItems, fetchSummary, onRecalculationComplete]);

  const handleRecalculate = async () => {
    try {
      setRecalculating(true);
      setError(null);
      onRecalculationStart?.();

      const startTime = new Date();
      setRecalculationStartTime(startTime);

      // Clear items to start fresh - the progressive loading effect will populate them
      setItems([]);
      setTotal(0);
      setTotalPages(0);
      setSelectedItems(new Set());

      await apiClient.recalculateScores();
      // Progressive loading effect will handle fetching items as they're calculated
    } catch (err) {
      console.error('Error triggering recalculation:', err);
      setError(err instanceof Error ? err.message : 'Failed to trigger recalculation');
      setRecalculating(false);
      setRecalculationStartTime(null);
      onRecalculationComplete?.();
    }
  };

  const handleDelete = async () => {
    if (selectedItems.size === 0) return;

    const itemsToDelete = items
      .filter(c => selectedItems.has(c.id))
      .map(c => ({
        plexRatingKey: c.plexRatingKey,
        mediaType: c.mediaType,
        title: c.title
      }));

    try {
      setDeleting(true);
      const result = await apiClient.deleteMedia(itemsToDelete);

      const deletedKeys = new Set(
        result.results
          .filter(r => r.success)
          .map(r => {
            const item = items.find(c => c.plexRatingKey === r.plexRatingKey);
            return item?.id;
          })
          .filter((id): id is number => id !== undefined)
      );

      setItems(prev => prev.filter(c => !deletedKeys.has(c.id)));
      setSelectedItems(new Set());
      setShowDeleteModal(false);
      fetchSummary();

      if (result.summary.failed > 0) {
        setError(`Deleted ${result.summary.success} items, ${result.summary.failed} failed.`);
      } else if (result.summary.success > 0) {
        showToast(`Successfully deleted ${result.summary.success} item${result.summary.success !== 1 ? 's' : ''} from Plex`, 'success');
      }
    } catch (err) {
      console.error('Error deleting media:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete media');
    } finally {
      setDeleting(false);
    }
  };

  // Mark/unmark items
  const handleMark = async (action: 'mark-deletion' | 'unmark-deletion' | 'mark-upgrade' | 'unmark-upgrade', itemIds?: number[]) => {
    const idsToMark = itemIds || Array.from(selectedItems);
    if (idsToMark.length === 0) return;

    try {
      setMarking(true);
      const result = await apiClient.markMedia(idsToMark.map(id => ({ id, action })));

      if (result.summary.success > 0) {
        // Update local state
        setItems(prev => prev.map(item => {
          if (idsToMark.includes(item.id)) {
            const updated = { ...item };
            if (action === 'mark-deletion') updated.markedForDeletion = true;
            if (action === 'unmark-deletion') updated.markedForDeletion = false;
            if (action === 'mark-upgrade') updated.markedForUpgrade = true;
            if (action === 'unmark-upgrade') updated.markedForUpgrade = false;
            return updated;
          }
          return item;
        }));
        fetchSummary();
      }

      if (result.summary.failed > 0) {
        setError(`Marked ${result.summary.success} items, ${result.summary.failed} failed.`);
      }
    } catch (err) {
      console.error('Error marking media:', err);
      setError(err instanceof Error ? err.message : 'Failed to mark media');
    } finally {
      setMarking(false);
      setSelectedItems(new Set());
    }
  };

  const getScoreColor = (score: number): string => {
    if (score <= 2) return 'text-red-400';
    if (score <= 4) return 'text-orange-400';
    if (score <= 6) return 'text-yellow-400';
    return 'text-green-400';
  };

  const getCategoryBadge = (item: MediaScore) => {
    const badges = [];

    // Auto-detected badges
    if (item.isUpgradeCandidate) {
      badges.push(
        <span key="upgrade" className="bg-blue-500/20 text-blue-400 border border-blue-600 px-1.5 py-0.5 rounded text-[10px] mr-1">
          Upgrade
        </span>
      );
    } else if (item.finalScore <= 5) {
      badges.push(
        <span key="delete" className="bg-red-500/20 text-red-400 border border-red-600 px-1.5 py-0.5 rounded text-[10px] mr-1">
          Delete
        </span>
      );
    }

    // User-marked flags
    if (item.markedForDeletion) {
      badges.push(
        <span key="marked-del" className="text-red-400 ml-1" title="Marked for deletion">
          <Flag className="h-3 w-3 inline fill-current" />
        </span>
      );
    }
    if (item.markedForUpgrade) {
      badges.push(
        <span key="marked-upg" className="text-blue-400 ml-1" title="Marked for upgrade">
          <ArrowUp className="h-3 w-3 inline" />
        </span>
      );
    }

    return badges.length > 0 ? badges : <span className="text-gray-600 text-[10px]">-</span>;
  };

  const selectedItemsData = items.filter(c => selectedItems.has(c.id));

  // Adjust height when progress bar is visible (adds ~120px)
  const containerHeight = parentRecalculating
    ? 'h-[calc(100vh-500px)]'
    : 'h-[calc(100vh-380px)]';

  // Mobile sort options
  const MOBILE_SORT_OPTIONS: Array<{ value: SortColumn; label: string }> = [
    { value: 'score', label: 'Score' },
    { value: 'title', label: 'Title' },
    { value: 'year', label: 'Year' },
    { value: 'rating', label: 'Rating' },
    { value: 'fileSize', label: 'Size' },
    { value: 'lastWatched', label: 'Last Watched' },
    { value: 'quality', label: 'Quality' },
    { value: 'views', label: 'Views' },
  ];


  const renderMobileCard = (item: MediaScore) => {
    const isSelected = selectedItems.has(item.id);
    const breakdown = item.scoreBreakdown;
    const factors = breakdown?.factors || {};

    return (
      <div
        key={item.id}
        className={`bg-plex-gray rounded-lg px-2.5 py-2 mb-1.5 border ${isSelected ? 'border-plex-orange' : 'border-gray-700/50'}`}
      >
        {/* Row 1: Checkbox, Title, Type pill, Score */}
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelection(item.id)}
            className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange min-w-[16px] min-h-[16px]"
          />
          <div className="flex-1 min-w-0 flex items-center gap-1.5">
            {item.mediaType === 'movie' ? (
              <Film className="h-3 w-3 text-blue-400 flex-shrink-0" />
            ) : (
              <TVIcon className="h-3 w-3 text-orange-400 flex-shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              {item.tmdbId ? (
                onOpenDetail ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDetail(item.tmdbId!, item.mediaType, item.title);
                    }}
                    className="text-white font-medium text-xs hover:text-plex-orange transition-colors line-clamp-1 text-left"
                  >
                    {item.title}
                    {item.year && <span className="text-gray-500 font-normal"> ({item.year})</span>}
                  </button>
                ) : (
                  <Link
                    to={`/${item.mediaType === 'movie' ? 'movie' : 'tv'}/${item.tmdbId}`}
                    className="text-white font-medium text-xs hover:text-plex-orange transition-colors line-clamp-1 text-left block"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {item.title}
                    {item.year && <span className="text-gray-500 font-normal"> ({item.year})</span>}
                  </Link>
                )
              ) : (
                onOpenDetail ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeNASStorageDrawer();
                      navigate(`/media/${item.plexRatingKey}?mediaType=${item.mediaType}`);
                    }}
                    className="text-white font-medium text-xs hover:text-plex-orange transition-colors line-clamp-1 text-left"
                  >
                    {item.title}
                    {item.year && <span className="text-gray-500 font-normal"> ({item.year})</span>}
                  </button>
                ) : (
                  <Link
                    to={`/media/${item.plexRatingKey}?mediaType=${item.mediaType}`}
                    className="text-white font-medium text-xs hover:text-plex-orange transition-colors line-clamp-1 text-left block"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {item.title}
                    {item.year && <span className="text-gray-500 font-normal"> ({item.year})</span>}
                  </Link>
                )
              )}
            </div>
            {getCategoryBadge(item)}
          </div>
          <span className={`font-bold text-xs flex-shrink-0 ${getScoreColor(item.finalScore)}`}>
            {item.finalScore.toFixed(1)}
          </span>
        </div>

        {/* Row 2: Ratings, Quality, Size, Last Watched, Actions - all inline */}
        <div className="flex items-center gap-2 mt-1 pl-6 text-[10px]">
          {/* Ratings */}
          <div className="flex items-center gap-1.5">
            {factors.rotten_tomatoes != null && (
              <span className="flex items-center gap-0.5">
                <RottenTomatoesIcon score={factors.rotten_tomatoes} className="w-2.5 h-2.5" />
                <span className={factors.rotten_tomatoes >= 75 ? 'text-yellow-400' : factors.rotten_tomatoes >= 60 ? 'text-green-400' : 'text-red-400'}>
                  {factors.rotten_tomatoes}%
                </span>
              </span>
            )}
            {isValidTmdbRating(factors.tmdb_rating) && (
              <span className="flex items-center gap-0.5">
                <TMDBIcon className="h-2.5 w-2.5" />
                <span className="text-white">{formatTmdbRatingAsPercentage(factors.tmdb_rating)}</span>
              </span>
            )}
            {factors.rotten_tomatoes == null && !isValidTmdbRating(factors.tmdb_rating) && (
              <span className="text-gray-600">N/A</span>
            )}
          </div>
          <span className="text-gray-600">|</span>
          <span className="text-gray-400">{factors.video_quality || '?'}</span>
          <span className="text-gray-600">|</span>
          <span className="text-gray-400">{formatFileSize(item.fileSize)}</span>
          <span className="text-gray-600">|</span>
          <span className="text-gray-500">{factors.last_watched ? formatLastWatched(factors.last_watched) : 'Never'}</span>

          {/* Actions pushed right */}
          <div className="flex items-center gap-0.5 ml-auto">
            <button
              onClick={() => handleMark(item.markedForDeletion ? 'unmark-deletion' : 'mark-deletion', [item.id])}
              className={`p-1.5 rounded min-w-[28px] min-h-[28px] flex items-center justify-center ${
                item.markedForDeletion ? 'bg-red-600 text-white' : 'text-gray-500 hover:text-red-400'
              }`}
              disabled={marking}
              title={item.markedForDeletion ? 'Unmark deletion' : 'Mark for deletion'}
            >
              <Flag className="h-3 w-3" />
            </button>
            <button
              onClick={() => handleMark(item.markedForUpgrade ? 'unmark-upgrade' : 'mark-upgrade', [item.id])}
              className={`p-1.5 rounded min-w-[28px] min-h-[28px] flex items-center justify-center ${
                item.markedForUpgrade ? 'bg-blue-600 text-white' : 'text-gray-500 hover:text-blue-400'
              }`}
              disabled={marking}
              title={item.markedForUpgrade ? 'Unmark upgrade' : 'Mark for upgrade'}
            >
              <ArrowUp className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderMobileView = () => (
    <div>
      {/* Mobile Header - scrolls away with tabs */}
      <div className="mb-2">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Media Scores</h3>
          <div className="flex items-center gap-1">
            <button
              onClick={handleRecalculate}
              className={`p-2 rounded min-h-[44px] min-w-[44px] flex items-center justify-center ${recalculating ? 'text-plex-orange' : 'text-gray-400'}`}
              disabled={recalculating}
              title="Recalculate"
            >
              <RefreshCw className={`h-4 w-4 ${recalculating ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        <p className="text-xs text-gray-400">
          {total} items
          {recalculating && <span className="text-plex-orange ml-1">updating...</span>}
        </p>
      </div>

      {error && (
        <div className="p-3 mb-2 bg-red-900/20 border border-red-600 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-400 flex-shrink-0" />
              <p className="text-red-400 text-xs">{error}</p>
            </div>
            <button onClick={() => setError(null)} className="text-red-400 p-1">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Sticky search + toolbar - sticks when scrolled to drawer title */}
      <div className="sticky top-0 z-10 bg-plex-dark -mx-4 px-4 pb-2 pt-2">
        {/* Mobile Search */}
        <div className="mb-2">
          <input
            type="text"
            value={filters.titleSearch}
            onChange={(e) => {
              setFilters(prev => ({ ...prev, titleSearch: e.target.value }));
              setPage(1);
            }}
            placeholder="Search titles..."
            className="w-full bg-plex-gray border border-gray-600 text-white rounded-lg px-3 py-2.5 text-sm placeholder-gray-500 focus:outline-none focus:border-plex-orange min-h-[44px]"
          />
        </div>

        {/* Mobile Toolbar: Filter, Sort, Select All */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowFilterDrawer(true)}
            className={`bg-plex-gray border rounded-lg px-2.5 py-2 text-xs min-h-[36px] flex items-center gap-1.5 ${
              activeFilterCount > 0 ? 'border-plex-orange text-plex-orange' : 'border-gray-600 text-gray-400'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="bg-plex-orange text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowSortDrawer(true)}
            className="flex-1 bg-plex-gray border border-gray-600 text-white rounded-lg px-2 py-2 text-xs min-h-[36px] flex items-center justify-between"
          >
            <span className="text-gray-400 mr-1">Sort:</span>
            <span>{MOBILE_SORT_OPTIONS.find(o => o.value === sortBy)?.label || 'Score'}</span>
            <ChevronDown className="h-3 w-3 text-gray-500 ml-1" />
          </button>
          <button
            onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
            className="bg-plex-gray border border-gray-600 text-white rounded-lg px-3 py-2 text-xs min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            {sortOrder === 'asc' ? '↑' : '↓'}
          </button>
          <button
            onClick={toggleSelectAll}
            className={`bg-plex-gray border rounded-lg px-3 py-2 text-xs min-h-[36px] whitespace-nowrap ${
              selectedItems.size === items.length && items.length > 0
                ? 'border-plex-orange text-plex-orange'
                : 'border-gray-600 text-gray-400'
            }`}
          >
            {selectedItems.size === items.length && items.length > 0 ? 'Deselect' : 'Select All'}
          </button>
        </div>
      </div>

      {/* Sort Drawer */}
      <BottomDrawer isOpen={showSortDrawer} onClose={() => setShowSortDrawer(false)} title="Sort By">
        <div className="space-y-1">
          {MOBILE_SORT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => {
                if (sortBy === opt.value) {
                  setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                } else {
                  setSortBy(opt.value);
                  setSortOrder('asc');
                }
                setShowSortDrawer(false);
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-lg text-sm min-h-[44px] ${
                sortBy === opt.value
                  ? 'bg-plex-orange/20 text-plex-orange'
                  : 'text-gray-300 hover:bg-gray-800'
              }`}
            >
              <span>{opt.label}</span>
              {sortBy === opt.value && (
                <span className="text-plex-orange font-medium">{sortOrder === 'asc' ? '↑ Asc' : '↓ Desc'}</span>
              )}
            </button>
          ))}
        </div>
      </BottomDrawer>

      {/* Filter Drawer */}
      <BottomDrawer isOpen={showFilterDrawer} onClose={() => setShowFilterDrawer(false)} title="Filters">
        <div className="space-y-5 max-h-[60vh] overflow-auto">
          {/* Category */}
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2 font-medium">Category</div>
            <div className="space-y-1">
              {(Object.entries(CATEGORY_LABELS).filter(([key]) => key !== 'all') as [CategoryFilter, string][]).map(([value, label]) => {
                const count = value === 'deletion' ? summary?.deletionCandidates
                  : value === 'upgrade' ? summary?.upgradeCandidates
                  : value === 'marked-deletion' ? summary?.markedForDeletion
                  : value === 'marked-upgrade' ? summary?.markedForUpgrade
                  : value === 'neither' ? summary?.neither
                  : undefined;
                return (
                  <label key={value} className="flex items-center justify-between px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={filters.categories.includes(value)}
                        onChange={() => {
                          setFilters(prev => ({
                            ...prev,
                            categories: prev.categories.includes(value)
                              ? prev.categories.filter(c => c !== value)
                              : [...prev.categories, value]
                          }));
                          setPage(1);
                        }}
                        className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                      />
                      <span className="text-sm text-gray-300">{label}</span>
                    </div>
                    {count != null && <span className="text-xs text-gray-500">{count}</span>}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Media Type */}
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2 font-medium">Media Type</div>
            <div className="space-y-1">
              {([{ value: 'movie' as const, label: 'Movies' }, { value: 'tv' as const, label: 'TV Shows' }]).map((opt) => (
                <label key={opt.value} className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={filters.mediaTypes.includes(opt.value)}
                    onChange={() => {
                      setFilters(prev => ({
                        ...prev,
                        mediaTypes: prev.mediaTypes.includes(opt.value)
                          ? prev.mediaTypes.filter(t => t !== opt.value)
                          : [...prev.mediaTypes, opt.value]
                      }));
                      setPage(1);
                    }}
                    className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                  />
                  <span className="text-sm text-gray-300">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Quality */}
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2 font-medium">Quality</div>
            <div className="space-y-1">
              {[{ value: '4K', label: '4K' }, { value: '1080p', label: '1080p' }, { value: '720p', label: '720p' }, { value: '480p', label: '480p' }, { value: 'sd', label: 'SD' }].map((opt) => (
                <label key={opt.value} className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={filters.qualities.includes(opt.value)}
                    onChange={() => {
                      setFilters(prev => ({
                        ...prev,
                        qualities: prev.qualities.includes(opt.value)
                          ? prev.qualities.filter(q => q !== opt.value)
                          : [...prev.qualities, opt.value]
                      }));
                      setPage(1);
                    }}
                    className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                  />
                  <span className="text-sm text-gray-300">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Ratings */}
          <div>
            <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2 font-medium">Ratings</div>
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500 px-3 mb-1">Rotten Tomatoes</div>
              {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'rt').map((opt) => {
                const iconScore = opt.value === 'rt-certified-fresh' ? 85 : opt.value === 'rt-fresh' ? 65 : 40;
                return (
                  <label key={opt.value} className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={filters.ratings.includes(opt.value)}
                      onChange={() => {
                        setFilters(prev => ({
                          ...prev,
                          ratings: prev.ratings.includes(opt.value)
                            ? prev.ratings.filter(r => r !== opt.value)
                            : [...prev.ratings, opt.value]
                        }));
                        setPage(1);
                      }}
                      className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                    />
                    <RottenTomatoesIcon score={iconScore} className="w-4 h-4" />
                    <span className="text-sm text-gray-300">{opt.label}</span>
                  </label>
                );
              })}
              <div className="text-[10px] text-gray-500 px-3 mt-2 mb-1 flex items-center gap-1">
                <TMDBIcon className="h-3 w-3" /> TMDB
              </div>
              {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'tmdb').map((opt) => (
                <label key={opt.value} className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={filters.ratings.includes(opt.value)}
                    onChange={() => {
                      setFilters(prev => ({
                        ...prev,
                        ratings: prev.ratings.includes(opt.value)
                          ? prev.ratings.filter(r => r !== opt.value)
                          : [...prev.ratings, opt.value]
                      }));
                      setPage(1);
                    }}
                    className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                  />
                  <span className="text-sm text-gray-300">{opt.label}</span>
                </label>
              ))}
              {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'other').map((opt) => (
                <label key={opt.value} className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg hover:bg-gray-800 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={filters.ratings.includes(opt.value)}
                    onChange={() => {
                      setFilters(prev => ({
                        ...prev,
                        ratings: prev.ratings.includes(opt.value)
                          ? prev.ratings.filter(r => r !== opt.value)
                          : [...prev.ratings, opt.value]
                      }));
                      setPage(1);
                    }}
                    className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange w-4 h-4"
                  />
                  <span className="text-sm text-gray-300">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Score Range */}
          {(filters.categories.includes('deletion') || filters.categories.length === 0) && (
            <div>
              <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2 font-medium">Score Range</div>
              <div className="flex items-center gap-3 px-3">
                <div className="flex-1">
                  <label className="block text-[10px] text-gray-400 mb-1">Min</label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    step="0.5"
                    value={filters.minScore}
                    onChange={(e) => { setFilters(prev => ({ ...prev, minScore: parseFloat(e.target.value) || 0 })); setPage(1); }}
                    className="w-full bg-plex-gray border border-gray-600 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-plex-orange min-h-[44px]"
                  />
                </div>
                <span className="text-gray-500 mt-4">—</span>
                <div className="flex-1">
                  <label className="block text-[10px] text-gray-400 mb-1">Max</label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    step="0.5"
                    value={filters.maxScore}
                    onChange={(e) => { setFilters(prev => ({ ...prev, maxScore: parseFloat(e.target.value) || 10 })); setPage(1); }}
                    className="w-full bg-plex-gray border border-gray-600 text-white rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-plex-orange min-h-[44px]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Clear All Filters */}
          {activeFilterCount > 0 && (
            <button
              onClick={() => {
                setFilters(prev => ({
                  ...prev,
                  categories: ['deletion'],
                  mediaTypes: [],
                  qualities: [],
                  ratings: [],
                  minScore: 0,
                  maxScore: 5
                }));
                setPage(1);
              }}
              className="w-full py-3 text-sm text-red-400 hover:text-red-300 font-medium min-h-[44px]"
            >
              Clear All Filters
            </button>
          )}
        </div>
      </BottomDrawer>

      {/* Card list + pagination - flows naturally in drawer scroll */}
      <div className="mt-2">
        {loading && !recalculating ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
              <p className="text-gray-300 text-sm">Loading media scores...</p>
            </div>
          </div>
        ) : items.length === 0 && recalculating ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
              <p className="text-gray-300 text-sm">Calculating scores...</p>
              <p className="text-xs text-gray-500 mt-2">Results will appear as items are processed</p>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <p className="text-gray-400 text-sm">No items found</p>
              <p className="text-xs text-gray-500 mt-2">Try adjusting your filters</p>
            </div>
          </div>
        ) : (
          <div className="space-y-0">
            {items.map(renderMobileCard)}
          </div>
        )}

        {/* Pagination inside scroll area */}
        {totalPages >= 1 && (
          <div className="pt-3 border-t border-gray-700 mt-3 pb-2">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-400">
                {total > 0 ? `${((page - 1) * pageSize) + 1}-${Math.min(page * pageSize, total)} of ${total}` : '0 results'}
              </span>
              <div className="flex items-center gap-1">
                <span className="text-xs text-gray-500">Show:</span>
                <select
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                  className="bg-plex-gray border border-gray-600 text-white rounded px-1.5 py-1 text-xs focus:outline-none focus:border-plex-orange"
                >
                  {[25, 50, 100].map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-2">
                <Button
                  onClick={() => setPage(prev => Math.max(1, prev - 1))}
                  disabled={page === 1}
                  variant="secondary"
                  className="flex-1 text-xs min-h-[44px]"
                >
                  Prev
                </Button>
                <span className="text-xs text-gray-400 whitespace-nowrap">
                  Page {page} of {totalPages}
                </span>
                <Button
                  onClick={() => setPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={page === totalPages}
                  variant="secondary"
                  className="flex-1 text-xs min-h-[44px]"
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Bulk Action Bar - sticky bottom */}
      {selectedItems.size > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-plex-dark/95 backdrop-blur border-t border-plex-orange p-3 z-50">
          <div className="flex items-center justify-between mb-2">
            <span className="text-white text-xs font-medium">
              {selectedItems.size} selected
              {selectedTotalSize > 0 && (
                <span className="text-plex-orange ml-1">({formatFileSize(selectedTotalSize)})</span>
              )}
            </span>
            <button
              onClick={() => setSelectedItems(new Set())}
              className="text-gray-400 text-xs p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => handleMark('mark-deletion')}
              className="flex items-center justify-center gap-1 bg-plex-dark border border-red-600 text-red-400 rounded-lg py-2.5 text-xs font-medium min-h-[44px]"
              disabled={marking}
            >
              <Flag className="h-3.5 w-3.5" />
              Mark Delete
            </button>
            <button
              onClick={() => handleMark('mark-upgrade')}
              className="flex items-center justify-center gap-1 bg-plex-dark border border-blue-600 text-blue-400 rounded-lg py-2.5 text-xs font-medium min-h-[44px]"
              disabled={marking}
            >
              <ArrowUp className="h-3.5 w-3.5" />
              Mark Upgrade
            </button>
            <button
              onClick={() => handleMark('unmark-deletion')}
              className="flex items-center justify-center gap-1 bg-plex-dark border border-gray-600 text-gray-400 rounded-lg py-2.5 text-xs font-medium min-h-[44px]"
              disabled={marking}
            >
              Unmark Del
            </button>
            <button
              onClick={() => setShowDeleteModal(true)}
              className="flex items-center justify-center gap-1 bg-red-900/30 border border-red-600 text-red-400 rounded-lg py-2.5 text-xs font-medium min-h-[44px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Plex
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <DeletionConfirmModal
          items={selectedItemsData}
          onConfirm={handleDelete}
          onCancel={() => setShowDeleteModal(false)}
          isDeleting={deleting}
        />
      )}
    </div>
  );

  // --- Mobile view ends, desktop view below ---

  if (isMobile) {
    return renderMobileView();
  }

  return (
    <div className={`flex flex-col ${containerHeight} min-h-[400px]`}>
      <ScoringConfigPanel />

      {/* Header with actions */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-lg font-semibold text-white">Media Scores</h3>
          <p className="text-sm text-gray-400">
            {total} items found
            {summary && (
              <span className="ml-2 text-xs">
                ({summary.deletionCandidates} delete, {summary.upgradeCandidates} upgrade, {summary.markedForDeletion} marked delete, {summary.markedForUpgrade} marked upgrade)
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <Button
            onClick={handleRecalculate}
            variant="ghost"
            className={`flex items-center space-x-2 ${recalculating ? 'text-plex-orange' : ''}`}
            disabled={recalculating}
            title="Recalculate all scores"
          >
            <RefreshCw className={`h-4 w-4 ${recalculating ? 'animate-spin' : ''}`} />
            <span>{recalculating ? `Updating${total > 0 ? ` (${total})` : '...'}` : 'Recalculate'}</span>
          </Button>
          <Button
            onClick={() => { fetchItems(); fetchSummary(); }}
            variant="ghost"
            className="flex items-center space-x-2"
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedItems.size > 0 && (
        <Card className="p-3 mb-4 bg-plex-gray border-plex-orange">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-white text-sm">
              {selectedItems.size} items selected
              {selectedTotalSize > 0 && (
                <span className="text-plex-orange ml-2 font-medium">
                  ({formatFileSize(selectedTotalSize)} will be freed)
                </span>
              )}
            </span>
            <div className="flex items-center space-x-2">
              <Button
                onClick={() => handleMark('mark-deletion')}
                variant="ghost"
                className="text-xs border-red-600 text-red-400 hover:bg-red-900/20"
                disabled={marking}
              >
                <Flag className="h-3 w-3 mr-1" />
                Mark Delete
              </Button>
              <Button
                onClick={() => handleMark('unmark-deletion')}
                variant="ghost"
                className="text-xs"
                disabled={marking}
              >
                Unmark Delete
              </Button>
              <Button
                onClick={() => handleMark('mark-upgrade')}
                variant="ghost"
                className="text-xs border-blue-600 text-blue-400 hover:bg-blue-900/20"
                disabled={marking}
              >
                <ArrowUp className="h-3 w-3 mr-1" />
                Mark Upgrade
              </Button>
              <Button
                onClick={() => handleMark('unmark-upgrade')}
                variant="ghost"
                className="text-xs"
                disabled={marking}
              >
                Unmark Upgrade
              </Button>
              <Button
                onClick={() => setShowDeleteModal(true)}
                variant="secondary"
                className="text-xs border-red-600 text-red-400 hover:bg-red-900/20"
              >
                <Trash2 className="h-3 w-3 mr-1" />
                Delete from Plex
              </Button>
              <Button
                onClick={() => setSelectedItems(new Set())}
                variant="ghost"
                className="text-xs"
              >
                Clear
              </Button>
            </div>
          </div>
        </Card>
      )}

      {error && (
        <Card className="p-4 mb-4 bg-red-900/20 border-red-600">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <AlertCircle className="h-5 w-5 text-red-400" />
              <p className="text-red-400">{error}</p>
            </div>
            <Button onClick={() => setError(null)} variant="ghost" className="text-red-400 hover:text-red-300">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </Card>
      )}

      {/* Table container - grows to fill available space and scrolls */}
      <div className="flex-grow overflow-hidden min-h-0 flex flex-col border border-gray-700 rounded-lg">
        {loading && !recalculating ? (
          <div className="flex-grow flex items-center justify-center">
            <div className="text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
              <p className="text-gray-300">Loading media scores...</p>
            </div>
          </div>
        ) : items.length === 0 && recalculating ? (
          <div className="flex-grow flex items-center justify-center">
            <div className="text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
              <p className="text-gray-300">Calculating scores...</p>
              <p className="text-sm text-gray-500 mt-2">Results will appear as items are processed</p>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="flex-grow flex items-center justify-center">
            <div className="text-center">
              <p className="text-gray-400">No items found</p>
              <p className="text-sm text-gray-500 mt-2">Try adjusting your filters or recalculating scores</p>
            </div>
          </div>
        ) : (
          <div className="flex-grow overflow-auto min-h-0">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-plex-dark z-10">
              <tr ref={filterRef} className="border-b border-gray-700">
                <th className="px-2 py-1.5 text-left">
                  <input
                    type="checkbox"
                    checked={selectedItems.size === items.length && items.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                  />
                </th>
                {/* Title header with Title search and Media Type filter */}
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium relative">
                  <div className="flex items-center space-x-1">
                    <span
                      className="cursor-pointer hover:text-white flex items-center"
                      onClick={() => handleSort('title')}
                    >
                      Title
                      {(filters.titleSearch || filters.mediaTypes.length > 0) && (
                        <span className="ml-1 w-1.5 h-1.5 bg-plex-orange rounded-full" title="Filter active" />
                      )}
                    </span>
                    {sortBy === 'title' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                    <button
                      onClick={(e) => { e.stopPropagation(); setOpenFilter(openFilter === 'title' ? null : 'title'); }}
                      className={`ml-1 p-0.5 rounded hover:bg-gray-700 ${filters.titleSearch || filters.mediaTypes.length > 0 ? 'text-plex-orange' : 'text-gray-500'}`}
                    >
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </div>
                  {openFilter === 'title' && (
                    <div className="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-gray-600 rounded-lg shadow-xl shadow-black/50 z-20 min-w-[180px] p-2">
                      {/* Title search input */}
                      <div className="mb-2">
                        <input
                          type="text"
                          value={filters.titleSearch}
                          onChange={(e) => {
                            setFilters(prev => ({ ...prev, titleSearch: e.target.value }));
                            setPage(1);
                          }}
                          placeholder="Search title..."
                          className="w-full bg-plex-gray border border-gray-600 text-white rounded px-2 py-1.5 text-xs placeholder-gray-500 focus:outline-none focus:border-plex-orange"
                          autoFocus
                        />
                      </div>
                      {/* Media type checkboxes */}
                      <div className="border-t border-gray-700 pt-2 mt-1">
                        <div className="text-[10px] text-gray-500 uppercase tracking-wide mb-1 px-2">Type</div>
                        {([{ value: 'movie', label: 'Movies' }, { value: 'tv', label: 'TV Shows' }] as const).map((opt) => (
                          <label key={opt.value} className="flex items-center space-x-2 px-2 py-1.5 hover:bg-gray-700 rounded cursor-pointer">
                            <input
                              type="checkbox"
                              checked={filters.mediaTypes.includes(opt.value)}
                              onChange={() => {
                                setFilters(prev => ({
                                  ...prev,
                                  mediaTypes: prev.mediaTypes.includes(opt.value)
                                    ? prev.mediaTypes.filter(t => t !== opt.value)
                                    : [...prev.mediaTypes, opt.value]
                                }));
                                setPage(1);
                              }}
                              className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                            />
                            <span className="text-xs text-gray-300">{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </th>
                {/* Category header with Category filter */}
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium relative">
                  <div className="flex items-center space-x-1">
                    <span className="flex items-center">
                      Category
                      {filters.categories.length > 0 && (
                        <span className="ml-1 w-1.5 h-1.5 bg-plex-orange rounded-full" title="Filter active" />
                      )}
                    </span>
                    <button
                      onClick={() => setOpenFilter(openFilter === 'category' ? null : 'category')}
                      className={`ml-1 p-0.5 rounded hover:bg-gray-700 ${filters.categories.length > 0 ? 'text-plex-orange' : 'text-gray-500'}`}
                    >
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </div>
                  {openFilter === 'category' && (
                    <div className="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-gray-600 rounded-lg shadow-xl shadow-black/50 z-20 min-w-[180px] p-2">
                      {(Object.entries(CATEGORY_LABELS).filter(([key]) => key !== 'all') as [CategoryFilter, string][]).map(([value, label]) => (
                        <label key={value} className="flex items-center space-x-2 px-2 py-1.5 hover:bg-gray-700 rounded cursor-pointer">
                          <input
                            type="checkbox"
                            checked={filters.categories.includes(value)}
                            onChange={() => {
                              setFilters(prev => ({
                                ...prev,
                                categories: prev.categories.includes(value)
                                  ? prev.categories.filter(c => c !== value)
                                  : [...prev.categories, value]
                              }));
                              setPage(1);
                            }}
                            className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                          />
                          <span className="text-xs text-gray-300">
                            {label}
                            {summary && value === 'deletion' && ` (${summary.deletionCandidates})`}
                            {summary && value === 'upgrade' && ` (${summary.upgradeCandidates})`}
                            {summary && value === 'marked-deletion' && ` (${summary.markedForDeletion})`}
                            {summary && value === 'marked-upgrade' && ` (${summary.markedForUpgrade})`}
                            {summary && value === 'neither' && ` (${summary.neither})`}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </th>
                {/* Score header with Score range filter */}
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium relative">
                  <div className="flex items-center space-x-1">
                    <span
                      className="cursor-pointer hover:text-white flex items-center"
                      onClick={() => handleSort('score')}
                    >
                      Score
                      {(filters.minScore !== 0 || filters.maxScore !== (filters.categories.length === 1 && filters.categories[0] === 'deletion' ? 5 : 10)) && (
                        <span className="ml-1 w-1.5 h-1.5 bg-plex-orange rounded-full" title="Filter active" />
                      )}
                    </span>
                    {sortBy === 'score' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                    {(filters.categories.includes('deletion') || filters.categories.length === 0) && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setOpenFilter(openFilter === 'score' ? null : 'score'); }}
                        className={`ml-1 p-0.5 rounded hover:bg-gray-700 ${(filters.minScore !== 0 || filters.maxScore !== (filters.categories.length === 1 && filters.categories[0] === 'deletion' ? 5 : 10)) ? 'text-plex-orange' : 'text-gray-500'}`}
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  {openFilter === 'score' && (filters.categories.includes('deletion') || filters.categories.length === 0) && (
                    <div className="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-gray-600 rounded-lg shadow-xl shadow-black/50 z-20 p-3 min-w-[140px]">
                      <div className="mb-2">
                        <label className="block text-[10px] text-gray-400 mb-1">Min</label>
                        <input
                          type="number"
                          min="0"
                          max="10"
                          step="0.5"
                          value={filters.minScore}
                          onChange={(e) => setFilters(prev => ({ ...prev, minScore: parseFloat(e.target.value) || 0 }))}
                          className="w-full bg-plex-gray border border-gray-600 text-white rounded px-2 py-1 text-xs"
                        />
                      </div>
                      <div className="mb-2">
                        <label className="block text-[10px] text-gray-400 mb-1">Max</label>
                        <input
                          type="number"
                          min="0"
                          max="10"
                          step="0.5"
                          value={filters.maxScore}
                          onChange={(e) => setFilters(prev => ({ ...prev, maxScore: parseFloat(e.target.value) || 10 }))}
                          className="w-full bg-plex-gray border border-gray-600 text-white rounded px-2 py-1 text-xs"
                        />
                      </div>
                      <button
                        onClick={() => { setPage(1); setOpenFilter(null); }}
                        className="w-full bg-plex-orange text-white rounded px-2 py-1 text-xs hover:bg-plex-orange/80"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </th>
                {/* Rating header with Rating filter */}
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium relative">
                  <div className="flex items-center space-x-1">
                    <span
                      className="cursor-pointer hover:text-white flex items-center"
                      onClick={() => handleSort('rating')}
                    >
                      Rating
                      {filters.ratings.length > 0 && (
                        <span className="ml-1 w-1.5 h-1.5 bg-plex-orange rounded-full" title="Filter active" />
                      )}
                    </span>
                    {sortBy === 'rating' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                    <button
                      onClick={(e) => { e.stopPropagation(); setOpenFilter(openFilter === 'rating' ? null : 'rating'); }}
                      className={`ml-1 p-0.5 rounded hover:bg-gray-700 ${filters.ratings.length > 0 ? 'text-plex-orange' : 'text-gray-500'}`}
                    >
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </div>
                  {openFilter === 'rating' && (
                    <div className="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-gray-600 rounded-lg shadow-xl shadow-black/50 z-20 min-w-[180px] p-2">
                      {/* Rotten Tomatoes section */}
                      <div className="mb-2">
                        <div className="text-[10px] text-gray-500 uppercase tracking-wide mb-1 px-2">
                          Rotten Tomatoes
                        </div>
                        {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'rt').map((opt) => {
                          // Get appropriate score for icon display
                          const iconScore = opt.value === 'rt-certified-fresh' ? 85
                            : opt.value === 'rt-fresh' ? 65
                            : 40;
                          return (
                            <label key={opt.value} className="flex items-center space-x-2 px-2 py-1 hover:bg-gray-700 rounded cursor-pointer">
                              <input
                                type="checkbox"
                                checked={filters.ratings.includes(opt.value)}
                                onChange={() => {
                                  setFilters(prev => ({
                                    ...prev,
                                    ratings: prev.ratings.includes(opt.value)
                                      ? prev.ratings.filter(r => r !== opt.value)
                                      : [...prev.ratings, opt.value]
                                  }));
                                  setPage(1);
                                }}
                                className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                              />
                              <RottenTomatoesIcon score={iconScore} className="w-3.5 h-3.5" />
                              <span className="text-xs text-gray-300">{opt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                      {/* TMDB section */}
                      <div className="border-t border-gray-700 pt-2 mb-2">
                        <div className="text-[10px] text-gray-500 uppercase tracking-wide mb-1 px-2 flex items-center">
                          <TMDBIcon className="h-3 w-3 mr-1" />
                          TMDB
                        </div>
                        {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'tmdb').map((opt) => (
                          <label key={opt.value} className="flex items-center space-x-2 px-2 py-1 hover:bg-gray-700 rounded cursor-pointer">
                            <input
                              type="checkbox"
                              checked={filters.ratings.includes(opt.value)}
                              onChange={() => {
                                setFilters(prev => ({
                                  ...prev,
                                  ratings: prev.ratings.includes(opt.value)
                                    ? prev.ratings.filter(r => r !== opt.value)
                                    : [...prev.ratings, opt.value]
                                }));
                                setPage(1);
                              }}
                              className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                            />
                            <span className="text-xs text-gray-300">{opt.label}</span>
                          </label>
                        ))}
                      </div>
                      {/* Other section */}
                      <div className="border-t border-gray-700 pt-2">
                        {RATING_FILTER_OPTIONS.filter(opt => opt.group === 'other').map((opt) => (
                          <label key={opt.value} className="flex items-center space-x-2 px-2 py-1 hover:bg-gray-700 rounded cursor-pointer">
                            <input
                              type="checkbox"
                              checked={filters.ratings.includes(opt.value)}
                              onChange={() => {
                                setFilters(prev => ({
                                  ...prev,
                                  ratings: prev.ratings.includes(opt.value)
                                    ? prev.ratings.filter(r => r !== opt.value)
                                    : [...prev.ratings, opt.value]
                                }));
                                setPage(1);
                              }}
                              className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                            />
                            <span className="text-xs text-gray-300">{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </th>
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium cursor-pointer hover:text-white" onClick={() => handleSort('views')}>
                  <div className="flex items-center space-x-1">
                    <span>Views</span>
                    {sortBy === 'views' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                  </div>
                </th>
                {/* Quality header with Quality filter */}
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium relative">
                  <div className="flex items-center space-x-1">
                    <span
                      className="cursor-pointer hover:text-white flex items-center"
                      onClick={() => handleSort('quality')}
                    >
                      Quality
                      {filters.qualities.length > 0 && (
                        <span className="ml-1 w-1.5 h-1.5 bg-plex-orange rounded-full" title="Filter active" />
                      )}
                    </span>
                    {sortBy === 'quality' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                    <button
                      onClick={(e) => { e.stopPropagation(); setOpenFilter(openFilter === 'quality' ? null : 'quality'); }}
                      className={`ml-1 p-0.5 rounded hover:bg-gray-700 ${filters.qualities.length > 0 ? 'text-plex-orange' : 'text-gray-500'}`}
                    >
                      <ChevronDown className="h-3 w-3" />
                    </button>
                  </div>
                  {openFilter === 'quality' && (
                    <div className="absolute top-full left-0 mt-1 bg-[#1a1a1a] border border-gray-600 rounded-lg shadow-xl shadow-black/50 z-20 min-w-[100px] p-2">
                      {[{ value: '4K', label: '4K' }, { value: '1080p', label: '1080p' }, { value: '720p', label: '720p' }, { value: '480p', label: '480p' }, { value: 'sd', label: 'SD' }].map((opt) => (
                        <label key={opt.value} className="flex items-center space-x-2 px-2 py-1.5 hover:bg-gray-700 rounded cursor-pointer">
                          <input
                            type="checkbox"
                            checked={filters.qualities.includes(opt.value)}
                            onChange={() => {
                              setFilters(prev => ({
                                ...prev,
                                qualities: prev.qualities.includes(opt.value)
                                  ? prev.qualities.filter(q => q !== opt.value)
                                  : [...prev.qualities, opt.value]
                              }));
                              setPage(1);
                            }}
                            className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                          />
                          <span className="text-xs text-gray-300">{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </th>
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium cursor-pointer hover:text-white" onClick={() => handleSort('fileSize')}>
                  <div className="flex items-center space-x-1">
                    <span>Size</span>
                    {sortBy === 'fileSize' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                  </div>
                </th>
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium cursor-pointer hover:text-white" onClick={() => handleSort('lastWatched')}>
                  <div className="flex items-center space-x-1">
                    <span>Last Watch</span>
                    {sortBy === 'lastWatched' && <span className="text-plex-orange">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
                  </div>
                </th>
                <th className="px-2 py-1.5 text-left text-gray-300 font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isSelected = selectedItems.has(item.id);
                const breakdown = item.scoreBreakdown;
                const factors = breakdown?.factors || {};

                return (
                  <tr key={item.id} className="border-b border-gray-800 hover:bg-plex-gray/50">
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelection(item.id)}
                        className="rounded border-gray-600 bg-plex-dark text-plex-orange focus:ring-plex-orange"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div>
                        <div className="text-white font-medium text-xs">
                          {item.tmdbId ? (
                            <a
                              href={appUrl(`${item.mediaType === 'movie' ? 'movie' : 'tv'}/${item.tmdbId}`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-plex-orange hover:underline transition-colors"
                            >
                              {item.title}
                            </a>
                          ) : (
                            <Link
                              to={`/media/${item.plexRatingKey}?mediaType=${item.mediaType}`}
                              className="hover:text-plex-orange hover:underline transition-colors"
                            >
                              {item.title}
                            </Link>
                          )}
                          {item.year && <span className="text-gray-400 ml-1">({item.year})</span>}
                        </div>
                        <div className="text-[10px] text-gray-500 mt-0.5">
                          {item.mediaType === 'movie' ? 'Movie' : 'TV Show'}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      {getCategoryBadge(item)}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className={`font-semibold ${getScoreColor(item.finalScore)}`}>
                        {item.finalScore.toFixed(1)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center space-x-2">
                        {factors.rotten_tomatoes !== null && factors.rotten_tomatoes !== undefined ? (
                          <div className="flex items-center space-x-1">
                            <RottenTomatoesIcon score={factors.rotten_tomatoes} className="w-3 h-3" />
                            <span className={factors.rotten_tomatoes >= 75 ? 'text-yellow-400' : factors.rotten_tomatoes >= 60 ? 'text-green-400' : 'text-red-400'}>
                              {factors.rotten_tomatoes}%
                            </span>
                          </div>
                        ) : null}
                        {isValidTmdbRating(factors.tmdb_rating) ? (
                          <div className="flex items-center space-x-1">
                            <TMDBIcon className="h-4 w-4" />
                            <span className="text-white">{formatTmdbRatingAsPercentage(factors.tmdb_rating)}</span>
                          </div>
                        ) : null}
                        {factors.rotten_tomatoes === null && !isValidTmdbRating(factors.tmdb_rating) && (
                          <span className="text-gray-600 text-xs">N/A</span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-gray-400">
                      {factors.view_count || 0}
                    </td>
                    <td className="px-2 py-1.5 text-gray-400">
                      {factors.video_quality || 'N/A'}
                    </td>
                    <td className="px-2 py-1.5 text-gray-400">
                      {formatFileSize(item.fileSize)}
                    </td>
                    <td className="px-2 py-1.5 text-gray-400">
                      {factors.last_watched ? formatLastWatched(factors.last_watched) : 'Never'}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center space-x-1">
                        <button
                          onClick={() => handleMark(item.markedForDeletion ? 'unmark-deletion' : 'mark-deletion', [item.id])}
                          className={`p-1 rounded ${item.markedForDeletion ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-red-400'}`}
                          title={item.markedForDeletion ? 'Unmark deletion' : 'Mark for deletion'}
                          disabled={marking}
                        >
                          <Flag className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => handleMark(item.markedForUpgrade ? 'unmark-upgrade' : 'mark-upgrade', [item.id])}
                          className={`p-1 rounded ${item.markedForUpgrade ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-blue-400'}`}
                          title={item.markedForUpgrade ? 'Unmark upgrade' : 'Mark for upgrade'}
                          disabled={marking}
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}

        {/* Pagination footer - stays at bottom of table container */}
        {totalPages >= 1 && (
          <div className="flex-shrink-0 bg-plex-dark/80 border-t border-gray-700 px-3 py-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
          {/* Left: Results info and page size selector */}
          <div className="flex items-center space-x-4">
            <div className="text-sm text-gray-400">
              {total > 0 ? (
                <>
                  {((page - 1) * pageSize) + 1}-{Math.min(page * pageSize, total)} of {total}
                </>
              ) : (
                '0 results'
              )}
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-xs text-gray-500">Show:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-plex-gray border border-gray-600 text-white rounded px-2 py-1 text-xs focus:outline-none focus:border-plex-orange"
              >
                {[25, 50, 100, 200].map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Right: Page navigation */}
          {totalPages > 1 && (
            <div className="flex items-center space-x-1">
              <Button
                onClick={() => setPage(1)}
                disabled={page === 1}
                variant="ghost"
                className="text-xs px-2"
                title="First page"
              >
                ««
              </Button>
              <Button
                onClick={() => setPage(prev => Math.max(1, prev - 1))}
                disabled={page === 1}
                variant="ghost"
                className="text-xs px-2"
              >
                Previous
              </Button>

              {/* Page number buttons */}
              <div className="flex items-center space-x-1">
                {(() => {
                  const pages: (number | string)[] = [];
                  const maxVisible = 7;

                  if (totalPages <= maxVisible) {
                    // Show all pages
                    for (let i = 1; i <= totalPages; i++) pages.push(i);
                  } else {
                    // Always show first page
                    pages.push(1);

                    if (page > 3) {
                      pages.push('...');
                    }

                    // Pages around current
                    const start = Math.max(2, page - 1);
                    const end = Math.min(totalPages - 1, page + 1);

                    for (let i = start; i <= end; i++) {
                      if (!pages.includes(i)) pages.push(i);
                    }

                    if (page < totalPages - 2) {
                      pages.push('...');
                    }

                    // Always show last page
                    if (!pages.includes(totalPages)) pages.push(totalPages);
                  }

                  return pages.map((p, idx) => (
                    typeof p === 'string' ? (
                      <span key={`ellipsis-${idx}`} className="text-gray-500 px-1">...</span>
                    ) : (
                      <button
                        key={p}
                        onClick={() => setPage(p)}
                        className={`min-w-[28px] h-7 px-2 text-xs rounded ${
                          page === p
                            ? 'bg-plex-orange text-white'
                            : 'text-gray-400 hover:text-white hover:bg-gray-700'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  ));
                })()}
              </div>

              <Button
                onClick={() => setPage(prev => Math.min(totalPages, prev + 1))}
                disabled={page === totalPages}
                variant="ghost"
                className="text-xs px-2"
              >
                Next
              </Button>
              <Button
                onClick={() => setPage(totalPages)}
                disabled={page === totalPages}
                variant="ghost"
                className="text-xs px-2"
                title="Last page"
              >
                »»
              </Button>
            </div>
          )}
            </div>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <DeletionConfirmModal
          items={selectedItemsData}
          onConfirm={handleDelete}
          onCancel={() => setShowDeleteModal(false)}
          isDeleting={deleting}
        />
      )}
    </div>
  );
};
