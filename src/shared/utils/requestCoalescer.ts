/**
 * Request Coalescer
 *
 * Prevents duplicate API calls by coalescing concurrent requests for the same resource.
 * When multiple components request the same data simultaneously, only one actual API call
 * is made, and all requesters receive the same promise.
 *
 * @example
 * const movieCoalescer = new RequestCoalescer<Movie>();
 * const movie = await movieCoalescer.coalesce(
 *   `movie-${movieId}`,
 *   () => apiClient.getMovie(movieId)
 * );
 */
export class RequestCoalescer<T> {
  private pending = new Map<string, Promise<T>>();
  private metrics = {
    totalRequests: 0,
    coalescedRequests: 0,
    uniqueRequests: 0
  };

  /**
   * Coalesce a request with any existing in-flight requests for the same key.
   *
   * @param key - Unique identifier for the request
   * @param fetcher - Function that performs the actual API call
   * @returns Promise that resolves to the fetched data
   */
  async coalesce(key: string, fetcher: () => Promise<T>): Promise<T> {
    this.metrics.totalRequests++;

    // If request already in flight, return existing promise
    if (this.pending.has(key)) {
      this.metrics.coalescedRequests++;
      console.debug(`[RequestCoalescer] Coalesced request for key: ${key}`);
      return this.pending.get(key)!;
    }

    // Start new request
    this.metrics.uniqueRequests++;
    const promise = fetcher()
      .then(result => {
        console.debug(`[RequestCoalescer] Completed request for key: ${key}`);
        return result;
      })
      .catch(error => {
        console.error(`[RequestCoalescer] Failed request for key: ${key}`, error);
        throw error;
      })
      .finally(() => {
        this.pending.delete(key);
      });

    this.pending.set(key, promise);
    return promise;
  }

  /**
   * Clear all pending requests.
   * Use with caution - this will not cancel the actual requests.
   */
  clear(): void {
    this.pending.clear();
  }

  /**
   * Get the number of currently pending requests.
   */
  getPendingCount(): number {
    return this.pending.size;
  }

  /**
   * Get performance metrics for monitoring.
   */
  getMetrics() {
    return {
      ...this.metrics,
      coalescingRate: this.metrics.totalRequests > 0
        ? (this.metrics.coalescedRequests / this.metrics.totalRequests) * 100
        : 0,
      pendingRequests: this.pending.size
    };
  }

  /**
   * Reset metrics counters.
   */
  resetMetrics(): void {
    this.metrics = {
      totalRequests: 0,
      coalescedRequests: 0,
      uniqueRequests: 0
    };
  }
}

// Create singleton instances for common resource types
export const movieCoalescer = new RequestCoalescer<unknown>();
export const tvShowCoalescer = new RequestCoalescer<unknown>();
export const seasonCoalescer = new RequestCoalescer<unknown>();
export const searchCoalescer = new RequestCoalescer<unknown>();

// Export a function to get metrics from all coalescers
export function getAllCoalescerMetrics() {
  return {
    movie: movieCoalescer.getMetrics(),
    tvShow: tvShowCoalescer.getMetrics(),
    season: seasonCoalescer.getMetrics(),
    search: searchCoalescer.getMetrics()
  };
}