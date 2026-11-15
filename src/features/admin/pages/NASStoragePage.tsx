import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../authentication/AuthContext';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { HardDrive, RefreshCw, AlertCircle, XCircle, Settings } from '../../../shared/components/ui/icons';
import { Link } from 'react-router-dom';
import { useBreadcrumbs } from '../../../shared/contexts/BreadcrumbContext';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import { StorageTimelineChart } from '../components/StorageTimelineChart';
import { MediaScoresTab } from '../components/MediaScoresTab';
import { apiClient } from '../../../shared/utils/apiClient';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface NASOverview {
  filesystem: {
    totalBytes: string;
    usedBytes: string;
    freeBytes: string;
    totalGB: number;
    usedGB: number;
    freeGB: number;
    usedPercentage: number;
  };
  libraries: Array<{
    libraryType: 'movies' | 'tv' | 'other';
    libraryPath: string;
    directoryBytes: string;
    directoryGB: number;
    fileCount: number;
  }>;
  lastUpdated: string | null;
  fromCache: boolean;
}

interface ScanProgress {
  libraryType: 'movies' | 'tv' | 'other';
  filesScanned: number;
  sizeGB: number;
  currentPath?: string;
}

interface ScanningState {
  isScanning: boolean;
  moviesGB: number;
  moviesFiles: number;
  tvGB: number;
  tvFiles: number;
  otherGB: number;
  otherFiles: number;
}

interface StorageSnapshot {
  id: number;
  library_path: string;
  library_type: string;
  total_bytes: string;
  used_bytes: string;
  free_bytes: string;
  file_count: number;
  snapshot_date: string;
  directory_bytes?: string; // Directory size for this library (added in migration 091)
}

interface TimelineDataPoint {
  date: string;
  usedGB: number;
  freeGB: number;
  moviesGB?: number;
  tvGB?: number;
  otherGB?: number;
}

interface StorageForecast {
  daysUntilFull: number | null;
  dateWhenFull: Date | null;
  growthRateGBPerDay: number;
  isGrowing: boolean;
  confidence: 'high' | 'medium' | 'low';
}

interface NASStoragePageProps {
  isDrawer?: boolean;
  onOpenDetail?: (tmdbId: number, mediaType: 'movie' | 'tv', title: string) => void;
}

export const NASStoragePage: React.FC<NASStoragePageProps> = ({ isDrawer = false, onOpenDetail }) => {
  const { user } = useAuth();
  const { addBreadcrumb } = useBreadcrumbs();
  const serverEvents = useServerEvents();
  const { isMobile } = useViewportDetection();
  const [overview, setOverview] = useState<NASOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<Record<string, ScanProgress>>({});
  const [scanningState, setScanningState] = useState<ScanningState>({
    isScanning: false,
    moviesGB: 0,
    moviesFiles: 0,
    tvGB: 0,
    tvFiles: 0,
    otherGB: 0,
    otherFiles: 0
  });
  const [hoveredSegment, setHoveredSegment] = useState<'movies' | 'tv' | 'other' | null>(null);
  const [timelineData, setTimelineData] = useState<TimelineDataPoint[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [timelineDays, setTimelineDays] = useState<number>(30);
  const [activeTab, setActiveTab] = useState<'overview' | 'scores'>('overview');

  // Recalculation progress state
  const [recalculationProgress, setRecalculationProgress] = useState<{
    isCalculating: boolean;
    phase: 'movies' | 'tv' | 'complete' | 'idle';
    current: number;
    total: number;
    moviesProcessed: number;
    moviesTotal: number;
    tvShowsProcessed: number;
    tvShowsTotal: number;
  } | null>(null);
  const [recalculating, setRecalculating] = useState(false);

  useEffect(() => {
    if (!isDrawer) {
      addBreadcrumb({
        id: 'nas-storage',
        name: 'Storage',
        path: '/storage'
      });
    }

    // Check if recalculation is in progress when component mounts
    // This restores the progress bar when navigating back to the page
    const checkRecalculationStatus = async () => {
      try {
        const progress = await apiClient.getRecalculationProgress();
        if (progress.isCalculating) {
          setRecalculating(true);
          setRecalculationProgress(progress);
        }
      } catch (err) {
        // Silently fail - recalculation might not be in progress
        console.debug('No active recalculation:', err);
      }
    };
    
    checkRecalculationStatus();
  }, [addBreadcrumb]);
  
  // Poll for recalculation progress when active
  useEffect(() => {
    // Start polling if recalculation is in progress OR if we have progress data
    if (!recalculating && (!recalculationProgress || !recalculationProgress.isCalculating)) {
      return;
    }

    // If we have progress but recalculating is false, set it to true
    if (recalculationProgress?.isCalculating && !recalculating) {
      setRecalculating(true);
    }

    const pollInterval = setInterval(async () => {
      try {
        const progress = await apiClient.getRecalculationProgress();
        setRecalculationProgress(progress);
        
        // Update recalculating state based on progress
        if (progress.isCalculating && !recalculating) {
          setRecalculating(true);
        }
        
        // If calculation is complete or cancelled, stop polling
        if (!progress.isCalculating) {
          setRecalculating(false);
          
          if (progress.phase === 'complete') {
            // Clear progress after a moment
            setTimeout(() => {
              setRecalculationProgress(null);
            }, 2000);
          } else {
            // Cancelled or idle - clear progress
            setRecalculationProgress(null);
          }
        }
      } catch (err) {
        console.error('Error fetching recalculation progress:', err);
        // Continue polling on error
      }
    }, 1000); // Poll every second

    return () => {
      clearInterval(pollInterval);
    };
  }, [recalculating, recalculationProgress]);
  
  const handleCancelRecalculation = async () => {
    try {
      await apiClient.cancelRecalculation();
      setRecalculating(false);
      setRecalculationProgress(null);
    } catch (err) {
      console.error('Error cancelling recalculation:', err);
      setError(err instanceof Error ? err.message : 'Failed to cancel recalculation');
    }
  };

  // Debug: Log state changes
  useEffect(() => {
    console.log('[NASStorage] State update - refreshing:', refreshing, 'isScanning:', scanningState.isScanning);
  }, [refreshing, scanningState.isScanning]);

  const fetchData = useCallback(async (forceRefresh: boolean = false) => {
    try {
      setError(null);

      const token = localStorage.getItem('authToken');

      // If forceRefresh, trigger a new snapshot (returns 202 immediately)
      if (forceRefresh) {
        const snapshotResponse = await fetch('/api/nas-storage/snapshot', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });

        // 409: another admin (or the scheduler) already holds the single scan slot.
        // Progress for that scan is only broadcast to its owner, so say so rather than
        // failing generically or starting a second walk.
        if (snapshotResponse.status === 409) {
          const conflict = await snapshotResponse.json().catch(() => null);
          const owner = conflict?.scan?.trigger === 'scheduler' ? 'A scheduled' : 'Another';
          throw new Error(`${owner} storage scan is already running. Try again once it finishes.`);
        }

        if (!snapshotResponse.ok) {
          throw new Error('Failed to initiate storage snapshot');
          // Error will trigger catch block which stops refreshing
        }

        // Snapshot started (202 Accepted) - SSE events will provide progress
        // Keep refreshing state active - will be stopped by nas:scan-finished event
        setLoading(false); // Stop initial loading spinner
        return; // Exit early - SSE events will handle the rest
      }

      // Normal data fetch (not force refresh) - get cached data
      setLoading(true);
      const response = await fetch('/api/nas-storage/overview', {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error('Failed to fetch NAS storage data');
      }

      const data = await response.json();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storage data');
      // On error, always stop loading and refreshing
      setLoading(false);
      setRefreshing(false);
      return; // Exit without going to finally
    }

    // Success path - only stop states if NOT force refreshing
    setLoading(false);
    if (!forceRefresh) {
      setRefreshing(false);
    }
    // If forceRefresh, keep refreshing=true until SSE scan-finished event
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Fetch timeline data after overview is loaded
  const fetchTimelineData = useCallback(async (days: number) => {
    try {
      setTimelineError(null);
      setLoadingTimeline(true);

      const token = localStorage.getItem('authToken');
      const response = await fetch(`/api/nas-storage/snapshots?days=${days}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error('Failed to fetch storage snapshots');
      }

      const snapshotsByPath: Record<string, StorageSnapshot[]> = await response.json();

      // Use overview's totalBytes as the authoritative filesystem size
      // This ensures consistency and avoids issues with varying snapshot totalBytes values
      const authoritativeTotalBytes = overview 
        ? BigInt(overview.filesystem.totalBytes) 
        : BigInt(0);

      // First, deduplicate snapshots per library per day (use most recent if multiple exist)
      // Key: `${date}-${libraryPath}`, Value: most recent snapshot for that library on that date
      const deduplicatedSnapshots = new Map<string, StorageSnapshot>();
      
      Object.entries(snapshotsByPath).forEach(([libraryPath, snapshots]) => {
        // Group snapshots by date for this library
        const snapshotsByDate = new Map<string, StorageSnapshot>();
        
        snapshots.forEach((snapshot) => {
          const date = new Date(snapshot.snapshot_date).toISOString().split('T')[0];
          
          // Keep the most recent snapshot for each library-date combination
          if (!snapshotsByDate.has(date) || 
              new Date(snapshot.snapshot_date) > new Date(snapshotsByDate.get(date)!.snapshot_date)) {
            snapshotsByDate.set(date, snapshot);
          }
        });
        
        // Add deduplicated snapshots to the map
        snapshotsByDate.forEach((snapshot, date) => {
          deduplicatedSnapshots.set(`${date}-${libraryPath}`, snapshot);
        });
      });

      // Transform deduplicated snapshots into daily aggregated data with per-library breakdown
      const dailyData = new Map<string, { 
        moviesBytes: bigint; 
        tvBytes: bigint; 
        otherBytes: bigint; 
      }>();

      // Process each deduplicated snapshot
      deduplicatedSnapshots.forEach((snapshot) => {
        const date = new Date(snapshot.snapshot_date).toISOString().split('T')[0];
        // Use directory_bytes if available (actual library directory size), otherwise fall back to used_bytes
        // directory_bytes was added in migration 091 to store per-library directory sizes
        const directoryBytes = snapshot.directory_bytes 
          ? BigInt(snapshot.directory_bytes) 
          : BigInt(snapshot.used_bytes);
        const libraryType = snapshot.library_type as 'movies' | 'tv' | 'other';

        if (dailyData.has(date)) {
          const existing = dailyData.get(date)!;
          // Track per-library sizes separately for stacked chart
          if (libraryType === 'movies') {
            dailyData.set(date, {
              ...existing,
              moviesBytes: existing.moviesBytes + directoryBytes,
            });
          } else if (libraryType === 'tv') {
            dailyData.set(date, {
              ...existing,
              tvBytes: existing.tvBytes + directoryBytes,
            });
          } else {
            dailyData.set(date, {
              ...existing,
              otherBytes: existing.otherBytes + directoryBytes,
            });
          }
        } else {
          dailyData.set(date, {
            moviesBytes: libraryType === 'movies' ? directoryBytes : BigInt(0),
            tvBytes: libraryType === 'tv' ? directoryBytes : BigInt(0),
            otherBytes: libraryType === 'other' ? directoryBytes : BigInt(0),
          });
        }
      });

      // Convert to array and sort by date
      // Calculate free space the same way as the overview: total - used (sum of directory sizes)
      const timelinePoints: TimelineDataPoint[] = Array.from(dailyData.entries())
        .map(([date, { moviesBytes, tvBytes, otherBytes }]) => {
          const usedBytes = moviesBytes + tvBytes + otherBytes;
          const freeBytes = authoritativeTotalBytes - usedBytes;
          return {
            date,
            usedGB: Number(usedBytes) / (1024 ** 3),
            freeGB: Number(freeBytes) / (1024 ** 3),
            moviesGB: Number(moviesBytes) / (1024 ** 3),
            tvGB: Number(tvBytes) / (1024 ** 3),
            otherGB: Number(otherBytes) / (1024 ** 3)
          };
        })
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      setTimelineData(timelinePoints);
    } catch (err) {
      setTimelineError(err instanceof Error ? err.message : 'Failed to load timeline data');
      setTimelineData([]);
    } finally {
      setLoadingTimeline(false);
    }
  }, [overview]);

  useEffect(() => {
    // Fetch timeline data when overview is available or when timelineDays changes
    if (overview && !loading) {
      fetchTimelineData(timelineDays);
    }
  }, [overview, loading, timelineDays, fetchTimelineData]);

  // Calculate storage forecast based on historical free storage trends
  const forecast = useMemo<StorageForecast>(() => {
    if (!timelineData || timelineData.length < 3 || !overview) {
      return {
        daysUntilFull: null,
        dateWhenFull: null,
        growthRateGBPerDay: 0,
        isGrowing: false,
        confidence: 'low'
      };
    }

    // Use at least 7 data points, or all available if less
    const dataPoints = timelineData.slice(-Math.max(7, timelineData.length));
    
    // Convert dates to numeric values (days since first data point)
    const firstDate = new Date(dataPoints[0].date);
    const points = dataPoints.map((point) => {
      const date = new Date(point.date);
      const daysSinceStart = (date.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24);
      return {
        x: daysSinceStart,
        y: point.freeGB
      };
    });

    // Simple linear regression: y = mx + b
    // Calculate slope (m) and intercept (b)
    const n = points.length;
    const sumX = points.reduce((sum, p) => sum + p.x, 0);
    const sumY = points.reduce((sum, p) => sum + p.y, 0);
    const sumXY = points.reduce((sum, p) => sum + p.x * p.y, 0);
    const sumX2 = points.reduce((sum, p) => sum + p.x * p.x, 0);
    
    const denominator = n * sumX2 - sumX * sumX;
    if (Math.abs(denominator) < 0.0001) {
      // Not enough variation in data
      return {
        daysUntilFull: null,
        dateWhenFull: null,
        growthRateGBPerDay: 0,
        isGrowing: false,
        confidence: 'low'
      };
    }

    const slope = (n * sumXY - sumX * sumY) / denominator;
    const intercept = (sumY - slope * sumX) / n;

    // Growth rate is negative of slope (since free space decreases as used space increases)
    const growthRateGBPerDay = -slope;
    const isGrowing = growthRateGBPerDay > 0.01; // At least 0.01 GB/day growth

    // Calculate R-squared for confidence
    const meanY = sumY / n;
    const ssRes = points.reduce((sum, p) => {
      const predicted = slope * p.x + intercept;
      return sum + Math.pow(p.y - predicted, 2);
    }, 0);
    const ssTot = points.reduce((sum, p) => sum + Math.pow(p.y - meanY, 2), 0);
    const rSquared = ssTot > 0 ? 1 - (ssRes / ssTot) : 0;

    let confidence: 'high' | 'medium' | 'low' = 'low';
    if (rSquared > 0.7 && dataPoints.length >= 14) {
      confidence = 'high';
    } else if (rSquared > 0.5 && dataPoints.length >= 7) {
      confidence = 'medium';
    }

    // Calculate when free space will reach zero
    // freeGB = slope * days + intercept = 0
    // days = -intercept / slope
    let daysUntilFull: number | null = null;
    let dateWhenFull: Date | null = null;

    if (slope < 0) {
      // Free space is decreasing (slope is negative)
      const lastPoint = points[points.length - 1];
      // Calculate days from last point until free space reaches zero
      // Using the linear equation: y = slope * x + intercept
      // At last point: lastY = slope * lastX + intercept
      // We want: 0 = slope * (lastX + daysFromLastPoint) + intercept
      // Solving: daysFromLastPoint = -lastY / slope (since slope < 0, this is positive)
      const daysFromLastPoint = -lastPoint.y / slope;
      daysUntilFull = Math.max(0, daysFromLastPoint);
      
      if (daysUntilFull < 36500) { // Less than 100 years (reasonable limit)
        const lastDate = new Date(dataPoints[dataPoints.length - 1].date);
        dateWhenFull = new Date(lastDate.getTime() + daysUntilFull * 24 * 60 * 60 * 1000);
      }
    }

    return {
      daysUntilFull,
      dateWhenFull,
      growthRateGBPerDay,
      isGrowing,
      confidence
    };
  }, [timelineData, overview]);

  const handleTimelineDaysChange = (days: number) => {
    setTimelineDays(days);
  };

  // Handle scan start - reset to 0 and mark as scanning
  const handleScanStart = useCallback(() => {
    console.log('[NASStorage] SSE: scan-start received');
    setScanProgress({});
    setScanningState({
      isScanning: true,
      moviesGB: 0,
      moviesFiles: 0,
      tvGB: 0,
      tvFiles: 0,
      otherGB: 0,
      otherFiles: 0
    });
  }, []);

  // Handle scan progress updates - update both progress bars and main visualization
  const handleScanProgress = useCallback((data: ScanProgress) => {
    console.log('[NASStorage] SSE: scan-progress received', data);
    setScanProgress(prev => ({
      ...prev,
      [data.libraryType]: data
    }));

    // Update the main stacked bar visualization
    setScanningState(prev => {
      if (data.libraryType === 'movies') {
        return {
          ...prev,
          moviesGB: data.sizeGB,
          moviesFiles: data.filesScanned
        };
      } else if (data.libraryType === 'tv') {
        return {
          ...prev,
          tvGB: data.sizeGB,
          tvFiles: data.filesScanned
        };
      } else {
        return {
          ...prev,
          otherGB: data.sizeGB,
          otherFiles: data.filesScanned
        };
      }
    });
  }, []);

  // Handle library scan complete - mark as done
  const handleScanComplete = useCallback((data: ScanProgress) => {
    console.log('[NASStorage] SSE: scan-complete received', data);
    setScanProgress(prev => ({
      ...prev,
      [data.libraryType]: { ...data, currentPath: undefined }
    }));

    // Update final size for this library
    setScanningState(prev => {
      if (data.libraryType === 'movies') {
        return {
          ...prev,
          moviesGB: data.sizeGB,
          moviesFiles: data.filesScanned
        };
      } else if (data.libraryType === 'tv') {
        return {
          ...prev,
          tvGB: data.sizeGB,
          tvFiles: data.filesScanned
        };
      } else {
        return {
          ...prev,
          otherGB: data.sizeGB,
          otherFiles: data.filesScanned
        };
      }
    });
  }, []);

  // Handle all scans finished - fetch final data but keep progress visible
  const handleScanFinished = useCallback(async () => {
    console.log('[NASStorage] SSE: scan-finished received');
    await fetchData(); // Wait for fetch to complete before exiting scanning mode
    // Keep progress state visible to show completion
    setTimeout(() => {
      setScanningState(prev => ({ ...prev, isScanning: false }));
      setRefreshing(false);
    }, 500); // Exit scanning mode after brief delay
  }, [fetchData]);

  // Handle scan cancellation - fully reset state
  const handleScanCancelled = useCallback(() => {
    console.log('[NASStorage] SSE: scan-cancelled received, resetting UI state');
    setScanProgress({});
    setScanningState({
      isScanning: false,
      moviesGB: 0,
      moviesFiles: 0,
      tvGB: 0,
      tvFiles: 0,
      otherGB: 0,
      otherFiles: 0
    });
    setRefreshing(false);
  }, []);

  // SSE event listeners for real-time scan progress
  useEffect(() => {
    if (!serverEvents) return;

    console.log('[NASStorage] Setting up SSE subscriptions');

    // Subscribe to SSE events - each returns an unsubscribe function
    const unsubscribeScanStart = serverEvents.subscribe('nas:scan-start', handleScanStart);
    const unsubscribeScanProgress = serverEvents.subscribe('nas:scan-progress', handleScanProgress);
    const unsubscribeScanComplete = serverEvents.subscribe('nas:scan-complete', handleScanComplete);
    const unsubscribeScanFinished = serverEvents.subscribe('nas:scan-finished', handleScanFinished);
    const unsubscribeScanCancelled = serverEvents.subscribe('nas:scan-cancelled', handleScanCancelled);

    // Cleanup subscriptions on unmount
    return () => {
      console.log('[NASStorage] Cleaning up SSE subscriptions');
      unsubscribeScanStart();
      unsubscribeScanProgress();
      unsubscribeScanComplete();
      unsubscribeScanFinished();
      unsubscribeScanCancelled();
    };
  }, [serverEvents, handleScanStart, handleScanProgress, handleScanComplete, handleScanFinished, handleScanCancelled]);

  const handleRefresh = () => {
    console.log('[NASStorage] Refresh button clicked - resetting state');
    setRefreshing(true);
    // Immediately reset to scanning state with 0 values
    setScanningState({
      isScanning: true,
      moviesGB: 0,
      moviesFiles: 0,
      tvGB: 0,
      tvFiles: 0,
      otherGB: 0,
      otherFiles: 0
    });
    console.log('[NASStorage] State reset complete, refreshing =', true, 'isScanning =', true);
    fetchData(true); // Force a live scan
  };

  const handleCancel = async () => {
    try {
      const token = localStorage.getItem('authToken');
      const response = await fetch('/api/nas-storage/cancel', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error('Failed to cancel scan');
      }

      console.log('[NASStorage] Scan cancellation requested');
    } catch (error) {
      console.error('[NASStorage] Error cancelling scan:', error);
      setError(error instanceof Error ? error.message : 'Failed to cancel scan');
    }
  };

  const formatBytes = (gb: number) => {
    if (gb >= 1000) {
      return (gb / 1024).toFixed(2) + ' TB';
    }
    return gb.toFixed(2) + ' GB';
  };

  const formatFileCount = (count: number) => {
    return count.toLocaleString();
  };

  const formatLastUpdated = (timestamp: string | null) => {
    if (!timestamp) return 'Never';

    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
    return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
  };

  if (!user?.isAdmin) {
    return (
      <div className={isDrawer ? 'flex items-center justify-center p-8' : 'min-h-screen bg-plex-black flex items-center justify-center'}>
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
          <p className="text-gray-300">You need administrator privileges to access this page.</p>
        </Card>
      </div>
    );
  }

  if (loading && !refreshing) {
    return (
      <div className={isDrawer ? '' : 'min-h-screen bg-plex-black'}>
        <div className={isDrawer ? 'px-4 py-8' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24'}>
          <Card className="p-8 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto mb-4"></div>
            <p className="text-gray-300">Loading storage metrics...</p>
          </Card>
        </div>
      </div>
    );
  }

  const moviesLibrary = overview?.libraries.find(lib => lib.libraryType === 'movies');
  const tvLibrary = overview?.libraries.find(lib => lib.libraryType === 'tv');
  const otherLibrary = overview?.libraries.find(lib => lib.libraryType === 'other');

  // Use scanning state if we have recent scan data OR if currently scanning, otherwise use cached overview
  // When scanning starts, show 0 immediately (not cached values)
  const displayMoviesGB = (scanningState.isScanning || scanningState.moviesGB > 0) ? scanningState.moviesGB : (moviesLibrary?.directoryGB || 0);
  const displayTvGB = (scanningState.isScanning || scanningState.tvGB > 0) ? scanningState.tvGB : (tvLibrary?.directoryGB || 0);
  const displayOtherGB = (scanningState.isScanning || scanningState.otherGB > 0) ? scanningState.otherGB : (otherLibrary?.directoryGB || 0);
  const displayMoviesFiles = (scanningState.isScanning || scanningState.moviesFiles > 0) ? scanningState.moviesFiles : (moviesLibrary?.fileCount || 0);
  const displayTvFiles = (scanningState.isScanning || scanningState.tvFiles > 0) ? scanningState.tvFiles : (tvLibrary?.fileCount || 0);
  const displayOtherFiles = (scanningState.isScanning || scanningState.otherFiles > 0) ? scanningState.otherFiles : (otherLibrary?.fileCount || 0);

  // Calculate free space dynamically during scanning: Total - Used
  // This makes free space decrease in real-time as used space increases
  const totalUsedGB = displayMoviesGB + displayTvGB + displayOtherGB;
  const displayFreeGB = overview ? (overview.filesystem.totalGB - totalUsedGB) : 0;

  // Drawer mode: compact content without page wrapper
  if (isDrawer) {
    return (
      <div className="px-4 pb-4">
        {error && (
          <Card className="p-4 mb-4 bg-red-900/20 border-red-600">
            <p className="text-red-400 text-sm">{error}</p>
          </Card>
        )}

        {/* Recalculation Progress */}
        {recalculationProgress && recalculationProgress.isCalculating && (
          <Card className="p-3 mb-4 bg-plex-dark border border-plex-orange/50 rounded-lg">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-2">
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-plex-orange" />
                <span className="text-white font-medium text-sm">
                  Recalculating
                  {recalculationProgress.phase === 'movies' && ' (Movies)'}
                  {recalculationProgress.phase === 'tv' && ' (TV Shows)'}
                </span>
              </div>
              <Button
                onClick={handleCancelRecalculation}
                variant="ghost"
                size="sm"
                className="flex items-center space-x-1 text-red-400 hover:text-red-300"
              >
                <XCircle className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="w-full bg-gray-700 rounded-full h-1.5">
              <div
                className="bg-plex-orange h-1.5 rounded-full transition-all duration-300"
                style={{
                  width: `${recalculationProgress.total > 0 ? (recalculationProgress.current / recalculationProgress.total) * 100 : 0}%`
                }}
              />
            </div>
          </Card>
        )}

        {/* Page-level Tabs */}
        <div className="border-b border-gray-700 mb-4">
          <nav className="flex space-x-6">
            <button
              onClick={() => setActiveTab('overview')}
              className={`py-3 px-1 border-b-2 font-medium text-sm ${
                activeTab === 'overview'
                  ? 'border-plex-orange text-plex-orange'
                  : 'border-transparent text-gray-400 hover:text-gray-300 hover:border-gray-600'
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveTab('scores')}
              className={`py-3 px-1 border-b-2 font-medium text-sm ${
                activeTab === 'scores'
                  ? 'border-plex-orange text-plex-orange'
                  : 'border-transparent text-gray-400 hover:text-gray-300 hover:border-gray-600'
              }`}
            >
              Media Management
            </button>
          </nav>
        </div>

        {/* Overview Tab Content */}
        {activeTab === 'overview' && (
          <>
            {/* Scan Progress */}
            {(scanningState.isScanning || Object.keys(scanProgress).length > 0) && overview && (
              <Card className="p-4 mb-4 bg-plex-dark border-plex-orange">
                <div className="mb-3">
                  <h3 className="text-base font-semibold text-white">
                    {scanningState.isScanning ? 'Scanning Libraries...' : 'Scan Complete'}
                  </h3>
                </div>
                {moviesLibrary && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center">
                        <div className={`w-2.5 h-2.5 bg-blue-500 rounded-full mr-2 ${scanProgress.movies?.currentPath ? 'animate-pulse' : ''}`}></div>
                        <span className="text-white text-sm font-medium">Movies</span>
                        {scanProgress.movies && !scanProgress.movies.currentPath && (
                          <span className="ml-2 text-green-400 text-xs">Done</span>
                        )}
                      </div>
                      <span className="text-gray-400 text-xs">
                        {scanProgress.movies ? `${formatFileCount(scanProgress.movies.filesScanned)} files` : scanningState.isScanning ? 'Waiting...' : ''}
                      </span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-1.5 overflow-hidden">
                      <div className={`h-1.5 ${scanProgress.movies?.currentPath ? 'bg-blue-500 animate-pulse' : 'bg-blue-600'}`} style={{ width: '100%' }}></div>
                    </div>
                  </div>
                )}
                {tvLibrary && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center">
                        <div className={`w-2.5 h-2.5 bg-orange-500 rounded-full mr-2 ${scanProgress.tv?.currentPath ? 'animate-pulse' : ''}`}></div>
                        <span className="text-white text-sm font-medium">TV Shows</span>
                        {scanProgress.tv && !scanProgress.tv.currentPath && (
                          <span className="ml-2 text-green-400 text-xs">Done</span>
                        )}
                      </div>
                      <span className="text-gray-400 text-xs">
                        {scanProgress.tv ? `${formatFileCount(scanProgress.tv.filesScanned)} files` : scanningState.isScanning ? 'Waiting...' : ''}
                      </span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-1.5 overflow-hidden">
                      <div className={`h-1.5 ${scanProgress.tv?.currentPath ? 'bg-orange-500 animate-pulse' : 'bg-orange-600'}`} style={{ width: '100%' }}></div>
                    </div>
                  </div>
                )}
                {otherLibrary && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center">
                        <div className={`w-2.5 h-2.5 bg-purple-500 rounded-full mr-2 ${scanProgress.other?.currentPath ? 'animate-pulse' : ''}`}></div>
                        <span className="text-white text-sm font-medium">Other</span>
                        {scanProgress.other && !scanProgress.other.currentPath && (
                          <span className="ml-2 text-green-400 text-xs">Done</span>
                        )}
                      </div>
                      <span className="text-gray-400 text-xs">
                        {scanProgress.other ? `${formatFileCount(scanProgress.other.filesScanned)} files` : scanningState.isScanning ? 'Waiting...' : ''}
                      </span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-1.5 overflow-hidden">
                      <div className={`h-1.5 ${scanProgress.other?.currentPath ? 'bg-purple-500 animate-pulse' : 'bg-purple-600'}`} style={{ width: '100%' }}></div>
                    </div>
                  </div>
                )}
              </Card>
            )}

            {/* NAS Overview */}
            {overview && (
              <Card className="p-4">
                <div className="mb-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold text-white">Media Library NAS</h2>
                    <div className="flex items-center space-x-2">
                      {refreshing && (
                        <Button
                          onClick={handleCancel}
                          variant="secondary"
                          size="sm"
                          className="flex items-center space-x-1 border-red-600 text-red-400 hover:bg-red-900/20"
                        >
                          <span>Cancel</span>
                        </Button>
                      )}
                      <Button
                        onClick={handleRefresh}
                        disabled={refreshing}
                        variant="secondary"
                        size="sm"
                        className="flex items-center space-x-1"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        <span>{refreshing ? 'Scanning...' : 'Refresh'}</span>
                      </Button>
                    </div>
                  </div>
                  <p className="text-gray-400 text-xs mt-1">
                    /Volumes/MediaLibrary
                    {overview?.lastUpdated && (
                      <span className="text-gray-500"> · {formatLastUpdated(overview.lastUpdated)}</span>
                    )}
                  </p>
                </div>

                {/* Stats bar */}
                <div className="mb-4">
                  <div className="flex justify-between text-xs text-gray-300 mb-1.5">
                    <span>Media: {formatBytes(totalUsedGB)}</span>
                    <span>Free: {formatBytes(displayFreeGB)}</span>
                  </div>
                  <div className="w-full bg-gray-700 rounded-full h-5 flex overflow-hidden">
                    {(displayMoviesGB > 0 || (scanningState.isScanning && moviesLibrary)) && (
                      <div
                        className={`h-5 bg-blue-500 flex items-center justify-center ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}
                        style={{ width: displayMoviesGB > 0 ? `${(displayMoviesGB / overview.filesystem.totalGB) * 100}%` : '0.5%' }}
                        onMouseEnter={() => setHoveredSegment('movies')}
                        onMouseLeave={() => setHoveredSegment(null)}
                      >
                        {displayMoviesGB / overview.filesystem.totalGB > 0.12 && (
                          <span className="text-[10px] text-white font-semibold">Movies</span>
                        )}
                      </div>
                    )}
                    {(displayTvGB > 0 || (scanningState.isScanning && tvLibrary)) && (
                      <div
                        className={`h-5 bg-orange-500 flex items-center justify-center ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}
                        style={{ width: displayTvGB > 0 ? `${(displayTvGB / overview.filesystem.totalGB) * 100}%` : '0.5%' }}
                        onMouseEnter={() => setHoveredSegment('tv')}
                        onMouseLeave={() => setHoveredSegment(null)}
                      >
                        {displayTvGB / overview.filesystem.totalGB > 0.12 && (
                          <span className="text-[10px] text-white font-semibold">TV</span>
                        )}
                      </div>
                    )}
                    {(displayOtherGB > 0 || (scanningState.isScanning && otherLibrary)) && (
                      <div
                        className={`h-5 bg-purple-500 flex items-center justify-center ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}
                        style={{ width: displayOtherGB > 0 ? `${(displayOtherGB / overview.filesystem.totalGB) * 100}%` : '0.5%' }}
                        onMouseEnter={() => setHoveredSegment('other')}
                        onMouseLeave={() => setHoveredSegment(null)}
                      >
                        {displayOtherGB / overview.filesystem.totalGB > 0.12 && (
                          <span className="text-[10px] text-white font-semibold">Other</span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-center text-xs mt-2 h-5 flex items-center justify-center">
                    {hoveredSegment === 'movies' && <span className="text-blue-400 font-semibold">Movies: {formatBytes(displayMoviesGB)} ({formatFileCount(displayMoviesFiles)} files)</span>}
                    {hoveredSegment === 'tv' && <span className="text-orange-400 font-semibold">TV Shows: {formatBytes(displayTvGB)} ({formatFileCount(displayTvFiles)} files)</span>}
                    {hoveredSegment === 'other' && <span className="text-purple-400 font-semibold">Other: {formatBytes(displayOtherGB)} ({formatFileCount(displayOtherFiles)} files)</span>}
                    {!hoveredSegment && <span className="text-gray-400">{formatBytes(totalUsedGB)} of {formatBytes(overview.filesystem.totalGB)}</span>}
                  </div>
                </div>

                {/* Library cards - 2-column grid */}
                <div className="grid grid-cols-2 gap-3 mb-4">
                  {(displayMoviesGB > 0 || (scanningState.isScanning && moviesLibrary)) && (
                    <div className="bg-plex-gray p-3 rounded-lg">
                      <div className="flex items-center mb-1">
                        <div className="w-3 h-3 bg-blue-500 rounded mr-1.5"></div>
                        <h3 className="text-white text-sm font-semibold">Movies</h3>
                      </div>
                      <div className="text-lg font-bold text-white">{formatBytes(displayMoviesGB)}</div>
                      <div className="text-xs text-gray-400">{formatFileCount(displayMoviesFiles)} files</div>
                    </div>
                  )}
                  {(displayTvGB > 0 || (scanningState.isScanning && tvLibrary)) && (
                    <div className="bg-plex-gray p-3 rounded-lg">
                      <div className="flex items-center mb-1">
                        <div className="w-3 h-3 bg-orange-500 rounded mr-1.5"></div>
                        <h3 className="text-white text-sm font-semibold">TV Shows</h3>
                      </div>
                      <div className="text-lg font-bold text-white">{formatBytes(displayTvGB)}</div>
                      <div className="text-xs text-gray-400">{formatFileCount(displayTvFiles)} files</div>
                    </div>
                  )}
                  {(displayOtherGB > 0 || (scanningState.isScanning && otherLibrary)) && (
                    <div className="bg-plex-gray p-3 rounded-lg">
                      <div className="flex items-center mb-1">
                        <div className="w-3 h-3 bg-purple-500 rounded mr-1.5"></div>
                        <h3 className="text-white text-sm font-semibold">Other</h3>
                      </div>
                      <div className="text-lg font-bold text-white">{formatBytes(displayOtherGB)}</div>
                      <div className="text-xs text-gray-400">{formatFileCount(displayOtherFiles)} files</div>
                    </div>
                  )}
                  <div className="bg-plex-gray p-3 rounded-lg">
                    <div className="flex items-center mb-1">
                      <div className="w-3 h-3 bg-green-500 rounded mr-1.5"></div>
                      <h3 className="text-white text-sm font-semibold">Available</h3>
                    </div>
                    <div className="text-lg font-bold text-white">{formatBytes(displayFreeGB)}</div>
                    <div className="text-xs text-gray-400">{((displayFreeGB / overview.filesystem.totalGB) * 100).toFixed(1)}% free</div>
                  </div>
                </div>

                {/* Storage Health */}
                <div className="pt-3 border-t border-gray-700">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-400">
                        {overview.filesystem.usedPercentage > 90 ? (
                          <span className="text-red-400">Storage critically low</span>
                        ) : overview.filesystem.usedPercentage > 75 ? (
                          <span className="text-yellow-400">Storage running low</span>
                        ) : (
                          <span className="text-green-400">Storage healthy</span>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-bold text-white">{(displayMoviesFiles + displayTvFiles + displayOtherFiles).toLocaleString()}</div>
                      <div className="text-xs text-gray-400">Total files</div>
                    </div>
                  </div>

                  {/* Forecast */}
                  {forecast.daysUntilFull !== null && forecast.dateWhenFull && (
                    <div className="mt-3 pt-3 border-t border-gray-700">
                      <h4 className="text-white text-sm font-medium mb-2">Storage Forecast</h4>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-400 mb-0.5">Projected Full Date</p>
                          <p className={`text-sm font-semibold ${forecast.daysUntilFull < 30 ? 'text-red-400' : forecast.daysUntilFull < 90 ? 'text-yellow-400' : 'text-green-400'}`}>
                            {forecast.dateWhenFull.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </p>
                          <p className="text-[10px] text-gray-500">
                            {forecast.daysUntilFull < 1
                              ? 'Less than 1 day'
                              : forecast.daysUntilFull === 1
                                ? '1 day'
                                : `${Math.round(forecast.daysUntilFull)} days`
                            } remaining
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400 mb-0.5">Growth Rate</p>
                          <p className="text-sm font-semibold text-white">
                            {forecast.growthRateGBPerDay > 0 ? '+' : ''}{forecast.growthRateGBPerDay.toFixed(2)} GB/day
                          </p>
                          <p className="text-[10px] text-gray-500">
                            Confidence: <span className={
                              forecast.confidence === 'high'
                                ? 'text-green-400'
                                : forecast.confidence === 'medium'
                                  ? 'text-yellow-400'
                                  : 'text-gray-500'
                            }>
                              {forecast.confidence.charAt(0).toUpperCase() + forecast.confidence.slice(1)}
                            </span>
                          </p>
                        </div>
                      </div>
                      {forecast.confidence === 'low' && (
                        <p className="text-[10px] text-gray-500 mt-2">
                          Limited historical data. Forecast improves with more data points.
                        </p>
                      )}
                    </div>
                  )}
                  {forecast.daysUntilFull === null && timelineData.length >= 3 && (
                    <div className="mt-3 pt-3 border-t border-gray-700">
                      <h4 className="text-white text-sm font-medium mb-2">Storage Forecast</h4>
                      <p className="text-xs text-gray-400">
                        {forecast.isGrowing ? (
                          <span className="text-green-400">Free space is increasing</span>
                        ) : (
                          <span>Insufficient data to calculate forecast. Need at least 7 days of consistent data.</span>
                        )}
                      </p>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {!overview && !loading && (
              <Card className="p-6 text-center">
                <HardDrive className="h-10 w-10 text-gray-500 mx-auto mb-3" />
                <h3 className="text-lg font-semibold text-white mb-1">No Data</h3>
                <p className="text-gray-400 text-sm">Tap Refresh to collect metrics.</p>
              </Card>
            )}

            {/* Timeline Charts */}
            {overview && (
              <Card className="p-4 mt-4">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Timeline</h2>
                  <select
                    value={timelineDays}
                    onChange={(e) => handleTimelineDaysChange(Number(e.target.value))}
                    className="bg-plex-gray border border-gray-600 text-white rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-plex-orange"
                  >
                    <option value={7}>7 Days</option>
                    <option value={30}>30 Days</option>
                    <option value={60}>60 Days</option>
                    <option value={90}>90 Days</option>
                  </select>
                </div>

                {loadingTimeline && (
                  <div className="flex items-center justify-center h-48">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-plex-orange"></div>
                  </div>
                )}

                {timelineError && (
                  <div className="p-3 bg-red-900/20 border border-red-600 rounded-lg mb-3">
                    <p className="text-red-400 text-xs">{timelineError}</p>
                  </div>
                )}

                {!loadingTimeline && !timelineError && (
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold text-white mb-2">Used Storage</h3>
                      <StorageTimelineChart data={timelineData} metric="used" color="rgb(229, 160, 13)" isVisible={!loadingTimeline} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white mb-2">Free Storage</h3>
                      <StorageTimelineChart data={timelineData} metric="free" color="rgb(34, 197, 94)" isVisible={!loadingTimeline} />
                    </div>
                  </div>
                )}

                {!loadingTimeline && !timelineError && timelineData.length === 0 && (
                  <div className="flex items-center justify-center h-32 text-gray-400">
                    <div className="text-center">
                      <HardDrive className="h-8 w-8 mx-auto mb-2 text-gray-600" />
                      <p className="text-sm">No historical data yet</p>
                    </div>
                  </div>
                )}
              </Card>
            )}
          </>
        )}

        {/* Media Management Tab Content */}
        {activeTab === 'scores' && (
          <Card className="p-4">
            <MediaScoresTab
              onRecalculationStart={() => setRecalculating(true)}
              onRecalculationComplete={() => {
                setRecalculating(false);
                setRecalculationProgress(null);
              }}
              isRecalculating={recalculating}
              isMobile={isMobile}
              onOpenDetail={onOpenDetail}
            />
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-plex-black">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pt-24">
        {/* Header */}
        <div className="mb-4 sm:mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-white flex items-center">
                <HardDrive className="h-5 w-5 sm:h-8 sm:w-8 text-plex-orange mr-2 sm:mr-3 flex-shrink-0" />
                Storage
              </h1>
              <div className="flex items-center mt-1 sm:mt-2">
                <p className="text-gray-300 text-sm hidden sm:block">Library sizes, free space and what to delete first</p>
                {overview?.lastUpdated && (
                  <span className="text-xs sm:text-sm text-gray-500 sm:ml-3">
                    <span className="hidden sm:inline">• </span>Last updated: {formatLastUpdated(overview.lastUpdated)}
                  </span>
                )}
              </div>
            </div>
            {!isDrawer && (
              <Link
                to="/settings/system/storage"
                className="inline-flex items-center gap-2 self-start sm:self-auto px-3 py-2 rounded-lg text-sm font-medium bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 transition-colors"
              >
                <Settings className="h-4 w-4" />
                Storage settings
              </Link>
            )}
          </div>
        </div>

        {error && (
          <Card className="p-4 mb-6 bg-red-900/20 border-red-600">
            <p className="text-red-400">{error}</p>
          </Card>
        )}

        {/* Recalculation Progress - Show on all tabs */}
        {recalculationProgress && recalculationProgress.isCalculating && (
          <Card className="p-4 mb-6 bg-plex-dark border border-plex-orange/50 rounded-lg">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-2">
                <RefreshCw className="h-4 w-4 animate-spin text-plex-orange" />
                <span className="text-white font-medium">
                  Recalculating Scores
                  {recalculationProgress.phase === 'movies' && ' (Movies)'}
                  {recalculationProgress.phase === 'tv' && ' (TV Shows)'}
                </span>
              </div>
              <div className="flex items-center space-x-3">
                <span className="text-gray-400 text-sm">
                  {recalculationProgress.current} / {recalculationProgress.total}
                </span>
                <Button
                  onClick={handleCancelRecalculation}
                  variant="ghost"
                  className="flex items-center space-x-1 text-red-400 hover:text-red-300 hover:bg-red-900/20"
                  size="sm"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Cancel</span>
                </Button>
              </div>
            </div>
            <div className="w-full bg-gray-700 rounded-full h-2 mb-2">
              <div
                className="bg-plex-orange h-2 rounded-full transition-all duration-300"
                style={{
                  width: `${recalculationProgress.total > 0 ? (recalculationProgress.current / recalculationProgress.total) * 100 : 0}%`
                }}
              />
            </div>
            <div className="flex justify-between text-xs text-gray-400">
              <span>
                Movies: {recalculationProgress.moviesProcessed} / {recalculationProgress.moviesTotal}
              </span>
              <span>
                TV Shows: {recalculationProgress.tvShowsProcessed} / {recalculationProgress.tvShowsTotal}
              </span>
            </div>
          </Card>
        )}

        {/* Page-level Tabs */}
        <div className="border-b border-gray-700 mb-6">
          <nav className="flex space-x-8">
            <button
              onClick={() => setActiveTab('overview')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                activeTab === 'overview'
                  ? 'border-plex-orange text-plex-orange'
                  : 'border-transparent text-gray-400 hover:text-gray-300 hover:border-gray-600'
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveTab('scores')}
              className={`py-4 px-1 border-b-2 font-medium text-sm ${
                activeTab === 'scores'
                  ? 'border-plex-orange text-plex-orange'
                  : 'border-transparent text-gray-400 hover:text-gray-300 hover:border-gray-600'
              }`}
            >
              Media Management
            </button>
          </nav>
        </div>

        {/* Overview Tab Content */}
        {activeTab === 'overview' && (
          <>
            {/* Scan Progress Indicator - Show when scanning or has progress data */}
        {(scanningState.isScanning || Object.keys(scanProgress).length > 0) && overview && (
          <Card className="p-6 mb-6 bg-plex-dark border-plex-orange">
            <div className="mb-4">
              <h3 className="text-xl font-semibold text-white mb-2">
                {scanningState.isScanning ? 'Scanning Libraries...' : 'Scan Complete'}
              </h3>
              <p className="text-gray-400 text-sm">
                {scanningState.isScanning ? 'Analyzing filesystem and counting files' : 'Filesystem scan completed successfully'}
              </p>
            </div>

            {/* Movies Library Progress - Always show if movies library exists */}
            {moviesLibrary && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center">
                    <div className={`w-3 h-3 bg-blue-500 rounded-full mr-2 ${
                      scanProgress.movies?.currentPath ? 'animate-pulse' : scanningState.isScanning ? 'opacity-50' : ''
                    }`}></div>
                    <span className="text-white font-medium">Movies Library</span>
                    {scanProgress.movies && !scanProgress.movies.currentPath && (
                      <span className="ml-2 text-green-400 text-xs">✓ Complete</span>
                    )}
                  </div>
                  <span className="text-gray-400 text-sm">
                    {scanProgress.movies
                      ? `${formatFileCount(scanProgress.movies.filesScanned)} files • ${formatBytes(scanProgress.movies.sizeGB)}`
                      : scanningState.isScanning
                        ? 'Waiting...'
                        : '0 files • 0.00 GB'}
                  </span>
                </div>
                {/* Animated progress bar - only pulse when actively scanning this library */}
                <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
                  <div className={`h-2 ${scanProgress.movies?.currentPath ? 'bg-blue-500 animate-pulse' : 'bg-blue-600'}`} style={{ width: '100%' }}></div>
                </div>
                {scanProgress.movies?.currentPath && scanningState.isScanning && (
                  <p className="text-xs text-gray-500 mt-1 truncate">
                    Scanning: {scanProgress.movies.currentPath}
                  </p>
                )}
              </div>
            )}

            {/* TV Library Progress - Always show if TV library exists */}
            {tvLibrary && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center">
                    <div className={`w-3 h-3 bg-orange-500 rounded-full mr-2 ${
                      scanProgress.tv?.currentPath ? 'animate-pulse' : scanningState.isScanning ? 'opacity-50' : ''
                    }`}></div>
                    <span className="text-white font-medium">TV Shows Library</span>
                    {scanProgress.tv && !scanProgress.tv.currentPath && (
                      <span className="ml-2 text-green-400 text-xs">✓ Complete</span>
                    )}
                  </div>
                  <span className="text-gray-400 text-sm">
                    {scanProgress.tv
                      ? `${formatFileCount(scanProgress.tv.filesScanned)} files • ${formatBytes(scanProgress.tv.sizeGB)}`
                      : scanningState.isScanning
                        ? 'Waiting...'
                        : '0 files • 0.00 GB'}
                  </span>
                </div>
                {/* Animated progress bar - only pulse when actively scanning this library */}
                <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
                  <div className={`h-2 ${scanProgress.tv?.currentPath ? 'bg-orange-500 animate-pulse' : 'bg-orange-600'}`} style={{ width: '100%' }}></div>
                </div>
                {scanProgress.tv?.currentPath && scanningState.isScanning && (
                  <p className="text-xs text-gray-500 mt-1 truncate">
                    Scanning: {scanProgress.tv.currentPath}
                  </p>
                )}
              </div>
            )}

            {/* Other Library Progress - Always show if Other library exists */}
            {otherLibrary && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center">
                    <div className={`w-3 h-3 bg-purple-500 rounded-full mr-2 ${
                      scanProgress.other?.currentPath ? 'animate-pulse' : scanningState.isScanning ? 'opacity-50' : ''
                    }`}></div>
                    <span className="text-white font-medium">Other Files</span>
                    {scanProgress.other && !scanProgress.other.currentPath && (
                      <span className="ml-2 text-green-400 text-xs">✓ Complete</span>
                    )}
                  </div>
                  <span className="text-gray-400 text-sm">
                    {scanProgress.other
                      ? `${formatFileCount(scanProgress.other.filesScanned)} files • ${formatBytes(scanProgress.other.sizeGB)}`
                      : scanningState.isScanning
                        ? 'Waiting...'
                        : '0 files • 0.00 GB'}
                  </span>
                </div>
                {/* Animated progress bar - only pulse when actively scanning this library */}
                <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
                  <div className={`h-2 ${scanProgress.other?.currentPath ? 'bg-purple-500 animate-pulse' : 'bg-purple-600'}`} style={{ width: '100%' }}></div>
                </div>
                {scanProgress.other?.currentPath && scanningState.isScanning && (
                  <p className="text-xs text-gray-500 mt-1 truncate">
                    Scanning: {scanProgress.other.currentPath}
                  </p>
                )}
              </div>
            )}
          </Card>
        )}


        {/* Single NAS Overview Card */}
        {overview && (
          <Card className="p-6">
            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-2xl font-semibold text-white">Media Library NAS</h2>
                <div className="flex items-center space-x-3">
                  {refreshing && (
                    <Button
                      onClick={handleCancel}
                      variant="secondary"
                      className="flex items-center space-x-2 border-red-600 text-red-400 hover:bg-red-900/20"
                    >
                      <span>Cancel</span>
                    </Button>
                  )}
                  <Button
                    onClick={handleRefresh}
                    disabled={refreshing}
                    variant="secondary"
                    className="flex items-center space-x-2"
                  >
                    <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>{refreshing ? 'Scanning...' : 'Refresh'}</span>
                  </Button>
                </div>
              </div>
              <p className="text-gray-400 text-sm">/Volumes/MediaLibrary</p>
            </div>

            {/* Overall Filesystem Stats */}
            <div className="mb-6">
              <div className="flex justify-between text-sm text-gray-300 mb-2">
                <span>Media: {formatBytes(totalUsedGB)}</span>
                <span>Free: {formatBytes(displayFreeGB)}</span>
              </div>

              {/* Stacked Bar Chart */}
              <div className="w-full bg-gray-700 rounded-full h-6 flex overflow-hidden">
                {/* Movies segment - show during scanning even if 0 */}
                {(displayMoviesGB > 0 || (scanningState.isScanning && moviesLibrary)) && (
                  <div
                    className={`group h-6 bg-blue-500 hover:bg-blue-400 flex items-center justify-center cursor-pointer ${scanningState.isScanning ? 'transition-all duration-500' : 'transition-colors'}`}
                    style={{
                      width: displayMoviesGB > 0
                        ? `${(displayMoviesGB / overview.filesystem.totalGB) * 100}%`
                        : '0.5%',  // Minimum visible width during scanning
                      minWidth: scanningState.isScanning && displayMoviesGB === 0 ? '2px' : undefined
                    }}
                    onMouseEnter={() => setHoveredSegment('movies')}
                    onMouseLeave={() => setHoveredSegment(null)}
                  >
                    {displayMoviesGB / overview.filesystem.totalGB > 0.1 && (
                      <span className="text-xs text-white font-semibold px-2">Movies</span>
                    )}
                  </div>
                )}

                {/* TV segment - show during scanning even if 0 */}
                {(displayTvGB > 0 || (scanningState.isScanning && tvLibrary)) && (
                  <div
                    className={`group h-6 bg-orange-500 hover:bg-orange-400 flex items-center justify-center cursor-pointer ${scanningState.isScanning ? 'transition-all duration-500' : 'transition-colors'}`}
                    style={{
                      width: displayTvGB > 0
                        ? `${(displayTvGB / overview.filesystem.totalGB) * 100}%`
                        : '0.5%',  // Minimum visible width during scanning
                      minWidth: scanningState.isScanning && displayTvGB === 0 ? '2px' : undefined
                    }}
                    onMouseEnter={() => setHoveredSegment('tv')}
                    onMouseLeave={() => setHoveredSegment(null)}
                  >
                    {displayTvGB / overview.filesystem.totalGB > 0.1 && (
                      <span className="text-xs text-white font-semibold px-2">TV</span>
                    )}
                  </div>
                )}

                {/* Other segment - show during scanning even if 0 */}
                {(displayOtherGB > 0 || (scanningState.isScanning && otherLibrary)) && (
                  <div
                    className={`group h-6 bg-purple-500 hover:bg-purple-400 flex items-center justify-center cursor-pointer ${scanningState.isScanning ? 'transition-all duration-500' : 'transition-colors'}`}
                    style={{
                      width: displayOtherGB > 0
                        ? `${(displayOtherGB / overview.filesystem.totalGB) * 100}%`
                        : '0.5%',  // Minimum visible width during scanning
                      minWidth: scanningState.isScanning && displayOtherGB === 0 ? '2px' : undefined
                    }}
                    onMouseEnter={() => setHoveredSegment('other')}
                    onMouseLeave={() => setHoveredSegment(null)}
                  >
                    {displayOtherGB / overview.filesystem.totalGB > 0.1 && (
                      <span className="text-xs text-white font-semibold px-2">Other</span>
                    )}
                  </div>
                )}
              </div>

              {/* Hover details - shown below bar */}
              <div className="text-center text-sm mt-3 h-6 flex items-center justify-center">
                {hoveredSegment === 'movies' && (
                  <span className="text-blue-400 font-semibold">
                    Movies: {formatBytes(displayMoviesGB)} ({formatFileCount(displayMoviesFiles)} files)
                  </span>
                )}
                {hoveredSegment === 'tv' && (
                  <span className="text-orange-400 font-semibold">
                    TV Shows: {formatBytes(displayTvGB)} ({formatFileCount(displayTvFiles)} files)
                  </span>
                )}
                {hoveredSegment === 'other' && (
                  <span className="text-purple-400 font-semibold">
                    Other: {formatBytes(displayOtherGB)} ({formatFileCount(displayOtherFiles)} files)
                  </span>
                )}
                {!hoveredSegment && (
                  <span className="text-gray-400">
                    {formatBytes(totalUsedGB)} media of {formatBytes(overview.filesystem.totalGB)} total
                  </span>
                )}
              </div>
            </div>

            {/* Legend and Library Details */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
              {/* Movies */}
              {(displayMoviesGB > 0 || (scanningState.isScanning && moviesLibrary)) && (
                <div className={`bg-plex-gray p-4 rounded-lg ${scanProgress.movies?.currentPath ? 'border-2 border-blue-500/50' : ''}`}>
                  <div className="flex items-center mb-2">
                    <div className="w-4 h-4 bg-blue-500 rounded mr-2"></div>
                    <h3 className="text-white font-semibold">Movies</h3>
                    {scanProgress.movies?.currentPath && (
                      <div className="ml-auto w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
                    )}
                  </div>
                  <div className={`text-2xl font-bold text-white mb-1 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatBytes(displayMoviesGB)}
                  </div>
                  <div className={`text-sm text-gray-400 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatFileCount(displayMoviesFiles)} files
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    {overview?.filesystem.totalGB ? ((displayMoviesGB / overview.filesystem.totalGB) * 100).toFixed(1) : '0.0'}% of total
                  </div>
                </div>
              )}

              {/* TV Shows */}
              {(displayTvGB > 0 || (scanningState.isScanning && tvLibrary)) && (
                <div className={`bg-plex-gray p-4 rounded-lg ${scanProgress.tv?.currentPath ? 'border-2 border-orange-500/50' : ''}`}>
                  <div className="flex items-center mb-2">
                    <div className="w-4 h-4 bg-orange-500 rounded mr-2"></div>
                    <h3 className="text-white font-semibold">TV Shows</h3>
                    {scanProgress.tv?.currentPath && (
                      <div className="ml-auto w-2 h-2 bg-orange-500 rounded-full animate-pulse"></div>
                    )}
                  </div>
                  <div className={`text-2xl font-bold text-white mb-1 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatBytes(displayTvGB)}
                  </div>
                  <div className={`text-sm text-gray-400 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatFileCount(displayTvFiles)} files
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    {overview?.filesystem.totalGB ? ((displayTvGB / overview.filesystem.totalGB) * 100).toFixed(1) : '0.0'}% of total
                  </div>
                </div>
              )}

              {/* Other Files */}
              {(displayOtherGB > 0 || (scanningState.isScanning && otherLibrary)) && (
                <div className={`bg-plex-gray p-4 rounded-lg ${scanProgress.other?.currentPath ? 'border-2 border-purple-500/50' : ''}`}>
                  <div className="flex items-center mb-2">
                    <div className="w-4 h-4 bg-purple-500 rounded mr-2"></div>
                    <h3 className="text-white font-semibold">Other</h3>
                    {scanProgress.other?.currentPath && (
                      <div className="ml-auto w-2 h-2 bg-purple-500 rounded-full animate-pulse"></div>
                    )}
                  </div>
                  <div className={`text-2xl font-bold text-white mb-1 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatBytes(displayOtherGB)}
                  </div>
                  <div className={`text-sm text-gray-400 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {formatFileCount(displayOtherFiles)} files
                  </div>
                  <div className="text-xs text-gray-500 mt-1">
                    {overview?.filesystem.totalGB ? ((displayOtherGB / overview.filesystem.totalGB) * 100).toFixed(1) : '0.0'}% of total
                  </div>
                </div>
              )}

              {/* Free Space */}
              <div className="bg-plex-gray p-4 rounded-lg">
                <div className="flex items-center mb-2">
                  <div className="w-4 h-4 bg-green-500 rounded mr-2"></div>
                  <h3 className="text-white font-semibold">Available</h3>
                </div>
                <div className={`text-2xl font-bold text-white mb-1 ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                  {formatBytes(displayFreeGB)}
                </div>
                <div className="text-sm text-gray-400">
                  Free space
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {((displayFreeGB / overview.filesystem.totalGB) * 100).toFixed(1)}% available
                </div>
              </div>
            </div>

            {/* Storage Health Indicator */}
            <div className="pt-4 border-t border-gray-700">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-white font-medium">Storage Health</h3>
                  <p className="text-sm text-gray-400">
                    {overview.filesystem.usedPercentage > 90 ? (
                      <span className="text-red-400">⚠️ Storage critically low</span>
                    ) : overview.filesystem.usedPercentage > 75 ? (
                      <span className="text-yellow-400">⚠️ Storage running low</span>
                    ) : (
                      <span className="text-green-400">✓ Storage healthy</span>
                    )}
                  </p>
                </div>
                <div className="text-right">
                  <div className={`text-3xl font-bold text-white ${scanningState.isScanning ? 'transition-all duration-500' : ''}`}>
                    {(displayMoviesFiles + displayTvFiles + displayOtherFiles).toLocaleString()}
                  </div>
                  <div className="text-sm text-gray-400">Total files</div>
                </div>
              </div>

              {/* Storage Forecast */}
              {forecast.daysUntilFull !== null && forecast.dateWhenFull && (
                <div className="mt-4 pt-4 border-t border-gray-700">
                  <h4 className="text-white font-medium mb-2">Storage Forecast</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-gray-400 mb-1">Projected Full Date</p>
                      <p className={`text-lg font-semibold ${
                        forecast.daysUntilFull < 30 
                          ? 'text-red-400' 
                          : forecast.daysUntilFull < 90 
                            ? 'text-yellow-400' 
                            : 'text-green-400'
                      }`}>
                        {forecast.dateWhenFull.toLocaleDateString('en-US', { 
                          year: 'numeric', 
                          month: 'long', 
                          day: 'numeric' 
                        })}
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {forecast.daysUntilFull < 1 
                          ? 'Less than 1 day'
                          : forecast.daysUntilFull === 1
                            ? '1 day'
                            : `${Math.round(forecast.daysUntilFull)} days`
                        } remaining
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-400 mb-1">Growth Rate</p>
                      <p className="text-lg font-semibold text-white">
                        {forecast.growthRateGBPerDay > 0 
                          ? `+${forecast.growthRateGBPerDay.toFixed(2)} GB/day`
                          : `${forecast.growthRateGBPerDay.toFixed(2)} GB/day`
                        }
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        Confidence: <span className={
                          forecast.confidence === 'high' 
                            ? 'text-green-400' 
                            : forecast.confidence === 'medium'
                              ? 'text-yellow-400'
                              : 'text-gray-500'
                        }>
                          {forecast.confidence.charAt(0).toUpperCase() + forecast.confidence.slice(1)}
                        </span>
                      </p>
                    </div>
                  </div>
                  {forecast.confidence === 'low' && (
                    <p className="text-xs text-gray-500 mt-2">
                      Limited historical data available. Forecast accuracy improves with more data points.
                    </p>
                  )}
                </div>
              )}
              {forecast.daysUntilFull === null && timelineData.length >= 3 && (
                <div className="mt-4 pt-4 border-t border-gray-700">
                  <h4 className="text-white font-medium mb-2">Storage Forecast</h4>
                  <p className="text-sm text-gray-400">
                    {forecast.isGrowing ? (
                      <span className="text-green-400">✓ Free space is increasing</span>
                    ) : (
                      <span>Insufficient data to calculate forecast. Need at least 7 days of consistent data.</span>
                    )}
                  </p>
                </div>
              )}
            </div>
          </Card>
        )}

        {!overview && !loading && (
          <Card className="p-8 text-center">
            <HardDrive className="h-12 w-12 text-gray-500 mx-auto mb-4" />
            <h3 className="text-xl font-semibold text-white mb-2">No Storage Data Available</h3>
            <p className="text-gray-400 mb-4">
              Storage monitoring is enabled, but no data has been collected yet.
            </p>
            <p className="text-sm text-gray-500">
              Click the refresh button to collect current metrics.
            </p>
          </Card>
        )}

        {/* Timeline Charts */}
        {overview && (
          <Card className="p-6 mt-6">
            <div className="mb-6 flex items-center justify-between flex-wrap gap-4">
              <div>
                <h2 className="text-2xl font-semibold text-white mb-2">
                  Storage Timeline {timelineDays === 7 ? '(Last 7 Days)' : timelineDays === 30 ? '(Last 30 Days)' : timelineDays === 60 ? '(Last 60 Days)' : timelineDays === 90 ? '(Last 90 Days)' : `(Last ${timelineDays} Days)`}
                </h2>
                <p className="text-gray-400 text-sm">Historical storage usage trends</p>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="timeline-days" className="text-gray-300 text-sm whitespace-nowrap">
                  Time Range:
                </label>
                <select
                  id="timeline-days"
                  value={timelineDays}
                  onChange={(e) => handleTimelineDaysChange(Number(e.target.value))}
                  className="bg-plex-gray border border-gray-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plex-orange focus:border-transparent"
                >
                  <option value={7}>7 Days</option>
                  <option value={30}>30 Days</option>
                  <option value={60}>60 Days</option>
                  <option value={90}>90 Days</option>
                </select>
              </div>
            </div>

            {loadingTimeline && (
              <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto"></div>
              </div>
            )}

            {timelineError && (
              <div className="p-4 bg-red-900/20 border border-red-600 rounded-lg mb-4">
                <p className="text-red-400 text-sm">{timelineError}</p>
              </div>
            )}

            {!loadingTimeline && !timelineError && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Used Storage Chart */}
                <div>
                  <h3 className="text-lg font-semibold text-white mb-4">Used Storage</h3>
                  <StorageTimelineChart
                    data={timelineData}
                    metric="used"
                    color="rgb(229, 160, 13)"
                    isVisible={!loadingTimeline}
                  />
                </div>

                {/* Free Storage Chart */}
                <div>
                  <h3 className="text-lg font-semibold text-white mb-4">Free Storage</h3>
                  <StorageTimelineChart
                    data={timelineData}
                    metric="free"
                    color="rgb(34, 197, 94)"
                    isVisible={!loadingTimeline}
                  />
                </div>
              </div>
            )}

            {!loadingTimeline && !timelineError && timelineData.length === 0 && (
              <div className="flex items-center justify-center h-64 text-gray-400">
                <div className="text-center">
                  <HardDrive className="h-12 w-12 mx-auto mb-4 text-gray-600" />
                  <p>No historical data available yet</p>
                  <p className="text-sm text-gray-500 mt-2">
                    Historical data will appear after snapshots are collected
                  </p>
                </div>
              </div>
            )}
          </Card>
        )}
          </>
        )}

        {/* Media Management Tab Content */}
        {activeTab === 'scores' && (
          <Card className="p-6">
            <MediaScoresTab
              onRecalculationStart={() => setRecalculating(true)}
              onRecalculationComplete={() => {
                setRecalculating(false);
                setRecalculationProgress(null);
              }}
              isRecalculating={recalculating}
              isMobile={isMobile}
            />
          </Card>
        )}
      </div>
    </div>
  );
};
