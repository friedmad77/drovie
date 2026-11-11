/**
 * Hierarchical Cache Service
 *
 * Implements a multi-layer caching strategy with automatic fallback:
 * 1. Memory cache (fastest, limited size)
 * 2. Session storage (browser-based, persists during session)
 * 3. Local storage (browser-based, persists across sessions)
 *
 * Each layer has different capacity and TTL characteristics.
 */
export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  expiresAt: number;
}

export interface CacheOptions {
  memoryTTL?: number;      // Default: 5 minutes
  sessionTTL?: number;     // Default: 30 minutes
  localTTL?: number;       // Default: 24 hours
  maxMemoryItems?: number; // Default: 100
}

export class HierarchicalCacheService<T> {
  private memoryCache = new Map<string, CacheEntry<T>>();
  private metrics = {
    hits: { memory: 0, session: 0, local: 0, total: 0 },
    misses: 0,
    sets: 0,
    invalidations: 0
  };

  private readonly options: Required<CacheOptions>;

  constructor(options: CacheOptions = {}) {
    this.options = {
      memoryTTL: options.memoryTTL ?? 5 * 60 * 1000,        // 5 minutes
      sessionTTL: options.sessionTTL ?? 30 * 60 * 1000,     // 30 minutes
      localTTL: options.localTTL ?? 24 * 60 * 60 * 1000,    // 24 hours
      maxMemoryItems: options.maxMemoryItems ?? 100
    };

    // Clean up expired entries periodically
    this.startCleanupInterval();
  }

  /**
   * Get data from cache, checking each layer in order.
   */
  async get(key: string): Promise<T | null> {
    // Layer 1: Memory cache
    const memoryCached = this.getFromMemory(key);
    if (memoryCached !== null) {
      this.metrics.hits.memory++;
      this.metrics.hits.total++;
      console.debug(`[HierarchicalCache] Memory hit for key: ${key}`);
      return memoryCached;
    }

    // Layer 2: Session storage
    const sessionCached = this.getFromSession(key);
    if (sessionCached !== null) {
      this.metrics.hits.session++;
      this.metrics.hits.total++;
      console.debug(`[HierarchicalCache] Session hit for key: ${key}`);
      // Promote to memory cache
      this.setInMemory(key, sessionCached, this.options.memoryTTL);
      return sessionCached;
    }

    // Layer 3: Local storage
    const localCached = this.getFromLocal(key);
    if (localCached !== null) {
      this.metrics.hits.local++;
      this.metrics.hits.total++;
      console.debug(`[HierarchicalCache] Local storage hit for key: ${key}`);
      // Promote to higher layers
      this.setInMemory(key, localCached, this.options.memoryTTL);
      this.setInSession(key, localCached, this.options.sessionTTL);
      return localCached;
    }

    this.metrics.misses++;
    console.debug(`[HierarchicalCache] Cache miss for key: ${key}`);
    return null;
  }

  /**
   * Set data in all cache layers with appropriate TTLs.
   */
  async set(key: string, data: T): Promise<void> {
    this.metrics.sets++;

    // Set in all layers with their respective TTLs
    this.setInMemory(key, data, this.options.memoryTTL);
    this.setInSession(key, data, this.options.sessionTTL);
    this.setInLocal(key, data, this.options.localTTL);

    console.debug(`[HierarchicalCache] Cached data for key: ${key}`);
  }

  /**
   * Invalidate cache entries matching a pattern.
   */
  async invalidate(pattern: string | RegExp): Promise<void> {
    this.metrics.invalidations++;

    const regex = typeof pattern === 'string'
      ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      : pattern;

    // Invalidate memory cache
    for (const key of this.memoryCache.keys()) {
      if (regex.test(key)) {
        this.memoryCache.delete(key);
      }
    }

    // Invalidate session storage
    this.invalidateStorage(sessionStorage, regex);

    // Invalidate local storage
    this.invalidateStorage(localStorage, regex);

    console.debug(`[HierarchicalCache] Invalidated entries matching: ${pattern}`);
  }

  /**
   * Clear all cached data.
   */
  clear(): void {
    this.memoryCache.clear();

    // Clear storage entries with our prefix
    this.clearStorage(sessionStorage);
    this.clearStorage(localStorage);

    console.debug('[HierarchicalCache] Cleared all cache layers');
  }

  /**
   * Get cache metrics for monitoring.
   */
  getMetrics() {
    const totalRequests = this.metrics.hits.total + this.metrics.misses;
    return {
      ...this.metrics,
      hitRate: totalRequests > 0
        ? (this.metrics.hits.total / totalRequests) * 100
        : 0,
      memorySize: this.memoryCache.size
    };
  }

  // Private helper methods

  private getFromMemory(key: string): T | null {
    const entry = this.memoryCache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }

    return entry.data;
  }

  private setInMemory(key: string, data: T, ttl: number): void {
    // Implement LRU eviction if at capacity
    if (this.memoryCache.size >= this.options.maxMemoryItems) {
      const firstKey = this.memoryCache.keys().next().value;
      if (firstKey) {
        this.memoryCache.delete(firstKey);
      }
    }

    this.memoryCache.set(key, {
      data,
      timestamp: Date.now(),
      expiresAt: Date.now() + ttl
    });
  }

  private getFromSession(key: string): T | null {
    return this.getFromStorage(sessionStorage, key);
  }

  private setInSession(key: string, data: T, ttl: number): void {
    this.setInStorage(sessionStorage, key, data, ttl);
  }

  private getFromLocal(key: string): T | null {
    return this.getFromStorage(localStorage, key);
  }

  private setInLocal(key: string, data: T, ttl: number): void {
    this.setInStorage(localStorage, key, data, ttl);
  }

  private getFromStorage(storage: Storage, key: string): T | null {
    try {
      const stored = storage.getItem(`cache:${key}`);
      if (!stored) return null;

      const entry: CacheEntry<T> = JSON.parse(stored);
      if (Date.now() > entry.expiresAt) {
        storage.removeItem(`cache:${key}`);
        return null;
      }

      return entry.data;
    } catch (error) {
      console.error(`[HierarchicalCache] Error reading from storage:`, error);
      return null;
    }
  }

  private setInStorage(storage: Storage, key: string, data: T, ttl: number): void {
    try {
      const entry: CacheEntry<T> = {
        data,
        timestamp: Date.now(),
        expiresAt: Date.now() + ttl
      };
      storage.setItem(`cache:${key}`, JSON.stringify(entry));
    } catch (error) {
      console.error(`[HierarchicalCache] Error writing to storage:`, error);
      // If quota exceeded, try to clean up old entries
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        this.cleanupStorage(storage);
      }
    }
  }

  private invalidateStorage(storage: Storage, regex: RegExp): void {
    const keysToRemove: string[] = [];

    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith('cache:') && regex.test(key.substring(6))) {
        keysToRemove.push(key);
      }
    }

    keysToRemove.forEach(key => storage.removeItem(key));
  }

  private clearStorage(storage: Storage): void {
    const keysToRemove: string[] = [];

    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith('cache:')) {
        keysToRemove.push(key);
      }
    }

    keysToRemove.forEach(key => storage.removeItem(key));
  }

  private cleanupStorage(storage: Storage): void {
    const entries: Array<{ key: string; timestamp: number }> = [];

    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith('cache:')) {
        try {
          const entry = JSON.parse(storage.getItem(key) || '{}');
          entries.push({ key, timestamp: entry.timestamp || 0 });
        } catch {
          // Invalid entry, remove it
          storage.removeItem(key);
        }
      }
    }

    // Sort by timestamp and remove oldest 25%
    entries.sort((a, b) => a.timestamp - b.timestamp);
    const removeCount = Math.floor(entries.length * 0.25);

    for (let i = 0; i < removeCount; i++) {
      storage.removeItem(entries[i].key);
    }
  }

  private startCleanupInterval(): void {
    // Clean up expired memory cache entries every minute
    setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.memoryCache.entries()) {
        if (now > entry.expiresAt) {
          this.memoryCache.delete(key);
        }
      }
    }, 60000);
  }
}

// Create singleton instances for different data types
export const movieCache = new HierarchicalCacheService<unknown>();
export const tvShowCache = new HierarchicalCacheService<unknown>();
export const searchCache = new HierarchicalCacheService<unknown>({
  memoryTTL: 2 * 60 * 1000,     // 2 minutes for search results
  sessionTTL: 10 * 60 * 1000,   // 10 minutes
  localTTL: 60 * 60 * 1000      // 1 hour
});

// Export a function to get metrics from all caches
export function getAllCacheMetrics() {
  return {
    movie: movieCache.getMetrics(),
    tvShow: tvShowCache.getMetrics(),
    search: searchCache.getMetrics()
  };
}