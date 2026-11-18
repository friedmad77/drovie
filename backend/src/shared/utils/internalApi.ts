// Helpers for calling the server's own /api/* endpoints over loopback so
// internal callers reuse the existing TMDB caching, Plex enrichment, and
// content filtering instead of re-implementing them.

import axios, { AxiosError } from 'axios';
import { createServiceLogger } from '../../utils/logger';
import { INTERNAL_REQUEST_HEADER, internalRequestToken } from './internalRequestToken';

const logger = createServiceLogger('InternalAPI');

const TIMEOUT_MS = 12000;

function baseURL(): string {
  const port = process.env.PORT || 3001;
  return `http://127.0.0.1:${port}`;
}

/**
 * GET an internal /api/* endpoint with the caller's bearer token forwarded.
 * Returns the parsed body, or null on failure (logged but not thrown so a
 * single internal call doesn't take down the orchestrating endpoint).
 */
export async function internalGet<T = unknown>(
  path: string,
  params: Record<string, unknown>,
  authHeader: string | undefined,
): Promise<T | null> {
  try {
    const headers: Record<string, string> = { [INTERNAL_REQUEST_HEADER]: internalRequestToken() };
    if (authHeader) headers['Authorization'] = authHeader;
    const resp = await axios.get<T>(`${baseURL()}${path}`, {
      params,
      headers,
      timeout: TIMEOUT_MS,
    });
    return resp.data;
  } catch (err) {
    const status = (err as AxiosError).response?.status;
    logger.warn(`internalGet ${path} failed (status=${status ?? 'n/a'}):`, (err as Error).message);
    return null;
  }
}

/**
 * Normalize the various response shapes our /api/* endpoints return:
 *   - bare array
 *   - { results: [...] }
 *   - { items: [...] }
 */
export function normalizeItems(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.results)) return obj.results;
    if (Array.isArray(obj.items)) return obj.items;
  }
  return [];
}

/**
 * Drop items whose tmdbId is in the exclude set. Used by personalized shelves
 * to avoid recommending titles the user has already engaged with.
 */
export function dedupe(items: unknown[], excludeTmdbIds: Set<number>): unknown[] {
  const out: unknown[] = [];
  for (const item of items) {
    const id = (item as { id?: number; tmdb_id?: number }).id ?? (item as { tmdb_id?: number }).tmdb_id;
    if (typeof id !== 'number' || excludeTmdbIds.has(id)) continue;
    out.push(item);
  }
  return out;
}
