interface ImageLoadResult {
  success: boolean;
  url: string;
  finalSizeIndex: number;
  error?: string;
}

interface LoadingState {
  promise: Promise<ImageLoadResult>;
  subscribers: Set<(result: ImageLoadResult) => void>;
}

class ImageLoaderService {
  private loadingCache = new Map<string, LoadingState>();
  private successCache = new Map<string, ImageLoadResult>();
  private readonly TMDB_IMAGE_SIZES = ['w500', 'w342', 'w185']; // Optimized: skip w300

  /**
   * Load an image with deduplication - multiple requests for the same poster
   * will share a single HTTP request and coordinate retries
   */
  async loadImage(posterPath: string | null): Promise<ImageLoadResult> {
    if (!posterPath) {
      return { success: false, url: '', finalSizeIndex: 0, error: 'No poster path' };
    }

    const cacheKey = posterPath;
    
    // Return cached success immediately
    if (this.successCache.has(cacheKey)) {
      return this.successCache.get(cacheKey)!;
    }

    // Join existing loading request if in progress
    if (this.loadingCache.has(cacheKey)) {
      const loadingState = this.loadingCache.get(cacheKey)!;
      return loadingState.promise;
    }

    // Start new coordinated load
    const loadingState: LoadingState = {
      promise: this.performLoad(posterPath),
      subscribers: new Set()
    };

    this.loadingCache.set(cacheKey, loadingState);

    try {
      const result = await loadingState.promise;
      
      // Cache successful loads
      if (result.success) {
        this.successCache.set(cacheKey, result);
      }
      
      return result;
    } finally {
      // Clean up loading state
      this.loadingCache.delete(cacheKey);
    }
  }

  private async performLoad(posterPath: string): Promise<ImageLoadResult> {
    // Already-final URLs (full http/https or backend-rooted /api/...) come
    // from the Plex-thumb override in /movies/plex/recently-added etc. when
    // an admin has selected a Plex coverPoster via the iOS picker. They have
    // no size variants — just verify the load and return as-is.
    const isFinal = posterPath.startsWith('http://') ||
                    posterPath.startsWith('https://') ||
                    posterPath.startsWith('/api/');
    if (isFinal) {
      const success = await this.testImageLoad(posterPath, 3000);
      return success
        ? { success: true, url: posterPath, finalSizeIndex: 0 }
        : { success: false, url: posterPath, finalSizeIndex: 0, error: 'Image load failed' };
    }

    const baseUrl = 'https://image.tmdb.org/t/p/';

    // Normalize poster path - ensure it starts with /
    const normalizedPath = posterPath.startsWith('/') ? posterPath : `/${posterPath}`;

    // Try all sizes in parallel and return the first successful one
    const loadPromises = this.TMDB_IMAGE_SIZES.map(async (size, sizeIndex) => {
      const url = `${baseUrl}${size}${normalizedPath}`;
      try {
        const success = await this.testImageLoad(url, 3000); // Reduced to 3 second timeout
        if (success) {
          return { success: true, url, finalSizeIndex: sizeIndex };
        }
      } catch {
        // Silently fail - Promise.race will handle this
      }
      return null;
    });

    // Race all promises - return the first successful load
    try {
      const results = await Promise.all(loadPromises);
      const successfulLoad = results.find(r => r && r.success);

      if (successfulLoad) {
        return successfulLoad;
      }
    } catch {
      // All failed
    }

    return {
      success: false,
      url: '',
      finalSizeIndex: this.TMDB_IMAGE_SIZES.length - 1,
      error: 'All sizes failed'
    };
  }

  private testImageLoad(url: string, timeout: number): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const timeoutId = setTimeout(() => {
        img.src = ''; // Cancel the request
        reject(new Error('Timeout'));
      }, timeout);

      img.onload = () => {
        clearTimeout(timeoutId);
        resolve(true);
      };

      img.onerror = () => {
        clearTimeout(timeoutId);
        reject(new Error('Load failed'));
      };

      img.src = url;
    });
  }

  /**
   * Clear caches - useful for testing or memory management
   */
  clearCache() {
    this.successCache.clear();
    this.loadingCache.clear();
  }

  /**
   * Get cache stats for debugging
   */
  getCacheStats() {
    return {
      successCacheSize: this.successCache.size,
      loadingCacheSize: this.loadingCache.size
    };
  }
}

// Export singleton instance
export const imageLoader = new ImageLoaderService();