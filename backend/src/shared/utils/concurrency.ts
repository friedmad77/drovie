/**
 * Utility functions for managing concurrent operations and preventing overwhelming external services
 */

import { createServiceLogger } from '../../utils/logger';

const logger = createServiceLogger('Concurrency');

/**
 * Process an array of items with limited concurrency and retry logic
 * @param items Array of items to process
 * @param processFn Function to process each item
 * @param options Configuration options
 * @returns Promise resolving to array of results
 */
export async function processWithConcurrencyLimit<T, R>(
  items: T[],
  processFn: (item: T) => Promise<R>,
  options: {
    concurrency?: number;
    delayBetweenBatches?: number;
    retries?: number;
    retryDelay?: number;
  } = {}
): Promise<R[]> {
  const {
    concurrency = 3,
    delayBetweenBatches = 100,
    retries = 2,
    retryDelay = 1000
  } = options;

  const results: R[] = [];

  // Process items in batches with limited concurrency
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);

    const batchPromises = batch.map(async (item) => {
      return retryWithBackoff(
        () => processFn(item),
        retries,
        retryDelay
      );
    });

    try {
      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);
    } catch (error) {
      logger.error('Batch processing failed:', error);
      // Continue with next batch instead of failing everything
      // Fill with default values or handle as needed
      const defaultResults = batch.map(() => null as unknown as R);
      results.push(...defaultResults);
    }

    // Add delay between batches to avoid overwhelming the service
    if (i + concurrency < items.length && delayBetweenBatches > 0) {
      await delay(delayBetweenBatches);
    }
  }

  return results;
}

/**
 * Retry a function with exponential backoff
 * @param fn Function to retry
 * @param maxRetries Maximum number of retries
 * @param baseDelay Base delay in milliseconds
 * @returns Promise resolving to function result
 */
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number,
  baseDelay: number
): Promise<T> {
  let lastError: Error;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      // Don't retry on the last attempt
      if (attempt === maxRetries) {
        break;
      }

      // Exponential backoff: baseDelay * 2^attempt
      const delay = baseDelay * Math.pow(2, attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw lastError!;
}

/**
 * Simple delay utility
 * @param ms Milliseconds to delay
 */
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Process items with a queue-based approach for even better control
 * @param items Array of items to process
 * @param processFn Function to process each item
 * @param concurrency Maximum concurrent operations
 * @returns Promise resolving to array of results
 */
export async function processWithQueue<T, R>(
  items: T[],
  processFn: (item: T) => Promise<R>,
  concurrency: number = 3
): Promise<R[]> {
  return new Promise((resolve) => {
    const results: R[] = new Array(items.length);
    const queue = [...items.map((item, index) => ({ item, index }))];

    let completed = 0;
    let activeWorkers = 0;  
    const failed = false;

    const processNext = async () => {
      if (failed || queue.length === 0) {
        return;
      }

      const work = queue.shift();
      if (!work) return;

      activeWorkers++;

      try {
        const result = await processFn(work.item);
        results[work.index] = result;
        completed++;

        if (completed === items.length) {
          resolve(results);
          return;
        }
      } catch (error) {
        logger.error('Queue processing error:', error);
        // Continue processing other items instead of failing everything
        results[work.index] = null as unknown as R;
        completed++;

        if (completed === items.length) {
          resolve(results);
          return;
        }
      } finally {
        activeWorkers--;
        // Process next item
        if (queue.length > 0) {
          setImmediate(processNext);
        }
      }
    };

    // Start initial workers
    const initialWorkers = Math.min(concurrency, items.length);
    for (let i = 0; i < initialWorkers; i++) {
      processNext();
    }
  });
}