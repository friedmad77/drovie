import React, { useState, useEffect } from 'react';
import { apiClient } from '../utils/apiClient';

interface PerformanceMetrics {
  apiClient: {
    apiCalls: number;
    cacheHits: number;
    cacheMisses: number;
    coalescedRequests: number;
    cacheHitRate: number;
    coalescingRate: number;
  };
  coalescers: {
    [key: string]: {
      totalRequests: number;
      coalescedRequests: number;
      uniqueRequests: number;
      coalescingRate: number;
      pendingRequests: number;
    };
  };
  caches: {
    [key: string]: {
      hits: {
        memory: number;
        session: number;
        local: number;
        total: number;
      };
      misses: number;
      sets: number;
      invalidations: number;
      hitRate: number;
      memorySize: number;
    };
  };
}

export const PerformanceMonitor: React.FC = () => {
  const [metrics, setMetrics] = useState<PerformanceMetrics | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isMinimized, setIsMinimized] = useState(true);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    // Only show in development mode
    if (import.meta.env.DEV) {
      setIsVisible(true);
    }

    const interval = setInterval(() => {
      if (isVisible && !isMinimized) {
        const currentMetrics = apiClient.getAllPerformanceMetrics();
        setMetrics(currentMetrics as PerformanceMetrics);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [isVisible, isMinimized]);

  const handleReset = () => {
    apiClient.resetPerformanceMetrics();
    setMetrics(apiClient.getAllPerformanceMetrics() as PerformanceMetrics);
  };

  const handleLogSummary = () => {
    apiClient.logPerformanceSummary();
  };

  // Helper function to get color based on metric value
  const getMetricColor = (value: number, type: 'rate' | 'count' = 'rate') => {
    if (type === 'rate') {
      if (value >= 80) return 'text-green-400';
      if (value >= 50) return 'text-yellow-400';
      return 'text-red-400';
    }
    // For counts (like API calls), lower is better
    if (value <= 10) return 'text-green-400';
    if (value <= 50) return 'text-yellow-400';
    return 'text-orange-400';
  };

  // Helper function to get performance indicator
  const getPerformanceIndicator = (value: number) => {
    if (value >= 80) return '🟢';
    if (value >= 50) return '🟡';
    return '🔴';
  };

  if (!isVisible || !metrics) return null;

  if (isMinimized) {
    return (
      <div className="fixed bottom-4 right-4 bg-gray-900 text-white p-2 rounded-lg shadow-lg cursor-pointer z-50"
           onClick={() => setIsMinimized(false)}>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
          <span className="text-xs">Performance Monitor</span>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="fixed bottom-4 right-4 bg-gray-900 text-white p-4 rounded-lg shadow-lg max-w-md z-50">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-semibold text-sm">Performance Monitor</h3>
          <div className="flex gap-2">
            <button
              onClick={() => setShowHelp(!showHelp)}
              className="text-xs px-2 py-1 bg-blue-600 hover:bg-blue-500 rounded"
              title="Help"
            >
              ?
            </button>
            <button
              onClick={handleReset}
              className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Reset Metrics"
            >
              Reset
            </button>
            <button
              onClick={handleLogSummary}
              className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Log to Console"
            >
              Log
            </button>
            <button
              onClick={() => setIsMinimized(true)}
              className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Minimize"
            >
              _
            </button>
            <button
              onClick={() => setIsVisible(false)}
              className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded"
              title="Close"
            >
              ×
            </button>
          </div>
        </div>

      <div className="space-y-3 text-xs">
        {/* API Client Metrics */}
        <div>
          <div className="font-semibold mb-1">API Client</div>
          <div className="grid grid-cols-2 gap-2 text-gray-300">
            <div>
              API Calls: <span className={getMetricColor(metrics.apiClient.apiCalls, 'count')}>{metrics.apiClient.apiCalls}</span>
            </div>
            <div>
              Cache Hits: <span className="text-green-400">{metrics.apiClient.cacheHits}</span>
            </div>
            <div>
              Cache Hit Rate: <span className={getMetricColor(metrics.apiClient.cacheHitRate)}>
                {metrics.apiClient.cacheHitRate.toFixed(1)}%
              </span> {getPerformanceIndicator(metrics.apiClient.cacheHitRate)}
            </div>
            <div>
              Coalescing: <span className={getMetricColor(metrics.apiClient.coalescingRate)}>
                {metrics.apiClient.coalescingRate.toFixed(1)}%
              </span> {getPerformanceIndicator(metrics.apiClient.coalescingRate)}
            </div>
          </div>
        </div>

        {/* Coalescer Metrics */}
        <div>
          <div className="font-semibold mb-1">Request Coalescing</div>
          <div className="space-y-1 text-gray-300">
            {Object.entries(metrics.coalescers).map(([name, data]) => (
              <div key={name} className="flex justify-between">
                <span className="capitalize">{name}:</span>
                <span>
                  <span className={getMetricColor(data.coalescingRate)}>
                    {data.coalescingRate.toFixed(1)}%
                  </span>
                  <span className="text-gray-400 ml-1">
                    ({data.coalescedRequests}/{data.totalRequests})
                  </span>
                  {data.pendingRequests > 0 && (
                    <span className="ml-2 text-yellow-400">⏳ {data.pendingRequests}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Cache Metrics */}
        <div>
          <div className="font-semibold mb-1">Hierarchical Cache</div>
          <div className="space-y-1 text-gray-300">
            {Object.entries(metrics.caches).map(([name, data]) => (
              <div key={name}>
                <div className="flex justify-between">
                  <span className="capitalize">{name}:</span>
                  <span>
                    <span className={getMetricColor(data.hitRate)}>
                      {data.hitRate.toFixed(1)}%
                    </span>
                    <span className="text-gray-400"> hit rate</span>
                  </span>
                </div>
                <div className="text-xs text-gray-400 ml-2">
                  M:{data.hits.memory} S:{data.hits.session} L:{data.hits.local} | Miss:{data.misses}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Summary Stats */}
        <div className="pt-2 border-t border-gray-700">
          <div className="flex justify-between">
            <span>Overall Efficiency:</span>
            <span className={getMetricColor(
              (metrics.apiClient.cacheHitRate * 0.5 +
               metrics.apiClient.coalescingRate * 0.3 +
               Object.values(metrics.caches).reduce((acc, c) => acc + c.hitRate, 0) / Object.keys(metrics.caches).length * 0.2)
            )}>
              {(
                (metrics.apiClient.cacheHitRate * 0.5 +
                 metrics.apiClient.coalescingRate * 0.3 +
                 Object.values(metrics.caches).reduce((acc, c) => acc + c.hitRate, 0) / Object.keys(metrics.caches).length * 0.2)
              ).toFixed(1)}%
            </span>
            {getPerformanceIndicator(
              (metrics.apiClient.cacheHitRate * 0.5 +
               metrics.apiClient.coalescingRate * 0.3 +
               Object.values(metrics.caches).reduce((acc, c) => acc + c.hitRate, 0) / Object.keys(metrics.caches).length * 0.2)
            )}
          </div>
        </div>
      </div>
    </div>

    {/* Help Modal */}
    {showHelp && (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={() => setShowHelp(false)}>
        <div className="bg-gray-900 text-white p-6 rounded-lg max-w-2xl max-h-[80vh] overflow-y-auto m-4" onClick={e => e.stopPropagation()}>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-bold">Performance Monitor Guide</h2>
            <button onClick={() => setShowHelp(false)} className="text-2xl hover:text-gray-300">×</button>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <h3 className="font-semibold text-lg mb-2">Understanding the Metrics</h3>

              <div className="bg-gray-800 p-3 rounded mb-3">
                <h4 className="font-semibold text-green-400">🟢 Green (Excellent)</h4>
                <ul className="mt-1 space-y-1 text-gray-300">
                  <li>• Cache Hit Rate: ≥80% - Most data served from cache</li>
                  <li>• Coalescing Rate: ≥80% - Duplicate requests prevented</li>
                  <li>• API Calls: ≤10 - Minimal external API usage</li>
                </ul>
              </div>

              <div className="bg-gray-800 p-3 rounded mb-3">
                <h4 className="font-semibold text-yellow-400">🟡 Yellow (Good)</h4>
                <ul className="mt-1 space-y-1 text-gray-300">
                  <li>• Cache Hit Rate: 50-79% - Moderate cache effectiveness</li>
                  <li>• Coalescing Rate: 50-79% - Some duplicate prevention</li>
                  <li>• API Calls: 11-50 - Normal API usage</li>
                </ul>
              </div>

              <div className="bg-gray-800 p-3 rounded mb-3">
                <h4 className="font-semibold text-red-400">🔴 Red (Needs Improvement)</h4>
                <ul className="mt-1 space-y-1 text-gray-300">
                  <li>• Cache Hit Rate: &lt;50% - Cache not effective (cold start)</li>
                  <li>• Coalescing Rate: &lt;50% - Many duplicate requests</li>
                  <li>• API Calls: &gt;50 - High API usage</li>
                </ul>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-lg mb-2">Key Metrics Explained</h3>

              <div className="space-y-2">
                <div className="bg-gray-800 p-2 rounded">
                  <strong>Cache Hit Rate:</strong> Percentage of requests served from cache without API calls.
                  <br/><span className="text-gray-400">Higher is better - saves API calls and improves speed.</span>
                </div>

                <div className="bg-gray-800 p-2 rounded">
                  <strong>Coalescing Rate:</strong> Percentage of duplicate requests that were combined.
                  <br/><span className="text-gray-400">Higher means fewer redundant API calls when multiple components need same data.</span>
                </div>

                <div className="bg-gray-800 p-2 rounded">
                  <strong>Hierarchical Cache (M/S/L):</strong>
                  <br/>• <strong>M</strong>emory: Fastest, 5-min TTL
                  <br/>• <strong>S</strong>ession: Browser session, 30-min TTL
                  <br/>• <strong>L</strong>ocal: Persistent, 24-hour TTL
                  <br/><span className="text-gray-400">Data moves up layers when found in lower layers.</span>
                </div>

                <div className="bg-gray-800 p-2 rounded">
                  <strong>Overall Efficiency:</strong> Weighted score of all performance metrics.
                  <br/><span className="text-gray-400">Target: 70%+ for optimal performance.</span>
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-lg mb-2">Tips for Better Performance</h3>
              <ul className="space-y-1 text-gray-300">
                <li>• Let caches warm up - performance improves after initial browsing</li>
                <li>• Revisiting pages should show high cache hits</li>
                <li>• Rapid navigation tests coalescing effectiveness</li>
                <li>• Reset metrics after major changes to see fresh data</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

// Export a hook to programmatically access metrics
// eslint-disable-next-line react-refresh/only-export-components
export const usePerformanceMetrics = () => {
  const [metrics, setMetrics] = useState<PerformanceMetrics | null>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setMetrics(apiClient.getAllPerformanceMetrics() as PerformanceMetrics);
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  return metrics;
};