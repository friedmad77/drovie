import { useState, useCallback } from 'react';
import { api } from '../utils/api';
import { TorrentCheckResult, TorrentAvailabilityStats } from '../components/modals/TorrentAvailabilityModal';

export interface UseTorrentAvailabilityCheckReturn {
  isModalOpen: boolean;
  isRunning: boolean;
  stats: TorrentAvailabilityStats;
  results: TorrentCheckResult[];
  isComplete: boolean;
  error: string | null;
  startCheck: () => Promise<void>;
  closeModal: () => void;
}

export const useTorrentAvailabilityCheck = (): UseTorrentAvailabilityCheckReturn => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<TorrentAvailabilityStats>({
    total: 0,
    checked: 0,
    found: 0,
    updated: 0,
    errors: 0
  });
  const [results, setResults] = useState<TorrentCheckResult[]>([]);

  const resetState = useCallback(() => {
    setStats({ total: 0, checked: 0, found: 0, updated: 0, errors: 0 });
    setResults([]);
    setIsComplete(false);
    setError(null);
  }, []);

  const startCheck = useCallback(async () => {
    try {
      setIsModalOpen(true);
      setIsRunning(true);
      resetState();

      // First, get the actual requests that will be checked
      console.log('🔍 Fetching requests to be checked for torrent availability...');
      const previewData = await api.getTorrentAvailabilityCheckPreview();
      const actualRequests = previewData.requests;

      console.log(`📋 Found ${actualRequests.length} actual requests to check:`, actualRequests.map(r => `"${r.title}"`));

      // If no requests to check, show empty state
      if (actualRequests.length === 0) {
        setStats({ total: 0, checked: 0, found: 0, updated: 0, errors: 0 });
        setResults([]);
        setIsComplete(true);
        setIsRunning(false);
        return;
      }

      // Initialize results with actual requests
      const initialResults: TorrentCheckResult[] = actualRequests.map(req => ({
        id: req.id,
        title: req.title,
        year: req.year,
        posterPath: req.posterPath,
        status: 'pending' as const
      }));

      setResults(initialResults);
      setStats(prev => ({ ...prev, total: actualRequests.length }));

      // Give user a moment to see the initial state, then start progress animation
      await new Promise(resolve => setTimeout(resolve, 500));
      
      console.log('🚀 Starting torrent availability check API call...');
      
      // Show slower, more visible progress animation
      let progressIndex = 0;
      const progressInterval = setInterval(() => {
        if (progressIndex < actualRequests.length) {
          // Show the current movie as "checking"
          setResults(prev => prev.map((r, index) => {
            if (index === progressIndex) {
              return { ...r, status: 'checking' as const };
            } else if (index < progressIndex) {
              return { ...r, status: 'checking' as const }; // Keep previous ones as checking until we get real results
            }
            return r;
          }));
          
          // Update progress counter
          setStats(prev => ({
            ...prev,
            checked: progressIndex + 1
          }));
          
          progressIndex++;
        }
      }, 1500); // 1.5 seconds between each movie to match backend rate limiting
      
      try {
        // Start API call and ensure minimum animation duration
        const [apiResponse] = await Promise.all([
          api.triggerTorrentAvailabilityCheck(),
          // Ensure at least 3 seconds of animation for good UX (longer than Plex since torrents take more time)
          new Promise(resolve => setTimeout(resolve, 3000))
        ]);
        
        // Clear the progress interval
        clearInterval(progressInterval);
        
        console.log('✅ Torrent availability check completed with individual results:', apiResponse);
        
        // Update with real results from the API
        if (apiResponse && apiResponse.results && Array.isArray(apiResponse.results)) {
          
          // Map API results to our frontend format
          const realResults: TorrentCheckResult[] = apiResponse.results.map(apiResult => ({
            id: apiResult.id,
            title: apiResult.title,
            year: apiResult.year,
            posterPath: apiResult.posterPath,
            status: apiResult.status === 'found' ? 'found' : 
                   apiResult.status === 'error' ? 'error' : 'not_found',
            errorMessage: apiResult.errorMessage,
            torrentCount: apiResult.torrentCount,
            bestQuality: apiResult.bestQuality || undefined,
            bestSeeders: apiResult.bestSeeders,
            healthScore: apiResult.healthScore
          }));
          
          setResults(realResults);
          
          // Update stats with real numbers
          const foundCount = realResults.filter(r => r.status === 'found').length;
          const errorCount = realResults.filter(r => r.status === 'error').length;
          
          // Use the max of preview count and actual checked count to prevent progress bar issues
          const actualTotal = Math.max(actualRequests.length, apiResponse.checkedCount);

          setStats({
            total: actualTotal,
            checked: apiResponse.checkedCount,
            found: foundCount,
            updated: apiResponse.updatedCount,
            errors: errorCount
          });
          
          console.log(`📊 Real torrent search results received: ${apiResponse.checkedCount} checked, ${foundCount} found, ${apiResponse.updatedCount} updated`);
        } else {
          console.warn('⚠️ API response missing individual results, falling back to summary');
          // Fallback to summary data if individual results are missing
          setStats(prev => ({
            ...prev,
            checked: apiResponse.checkedCount,
            found: apiResponse.updatedCount,
            updated: apiResponse.updatedCount,
            errors: Math.max(0, apiResponse.checkedCount - apiResponse.updatedCount)
          }));
          
          // Mark all as completed with generic status
          setResults(prev => prev.map(r => ({
            ...r,
            status: 'not_found' as const
          })));
        }
        
      } catch (apiError) {
        clearInterval(progressInterval);
        console.error('❌ API call failed:', apiError);
        setError(apiError instanceof Error ? apiError.message : 'API call failed');
        
        // Mark all as error state
        setResults(prev => prev.map(r => ({
          ...r,
          status: 'error' as const,
          errorMessage: 'API call failed'
        })));
      }

      setIsComplete(true);
      setIsRunning(false);

    } catch (err) {
      console.error('Failed to perform torrent availability check:', err);
      setError(err instanceof Error ? err.message : 'Unknown error occurred');
      setIsRunning(false);
      setIsComplete(true);
    }
  }, [resetState]);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    // Reset state after modal closes
    setTimeout(resetState, 300);
  }, [resetState]);

  return {
    isModalOpen,
    isRunning,
    stats,
    results,
    isComplete,
    error,
    startCheck,
    closeModal
  };
};