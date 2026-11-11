/**
 * DataLoader Infrastructure
 *
 * DataLoaders batch and cache database queries within a single request,
 * preventing the N+1 query problem common in GraphQL resolvers.
 *
 * Each GraphQL request gets fresh DataLoader instances (loaders should
 * not be shared across requests to prevent stale data).
 *
 * Usage in resolvers:
 *   const user = await context.loaders.userById.load(userId);
 *   const users = await context.loaders.userById.loadMany([id1, id2, id3]);
 */

import DataLoader from 'dataloader';
import { Pool } from 'pg';

// ============================================
// Types
// ============================================

/**
 * User type matching database schema
 */
export interface UserRecord {
  id: number;
  plex_id: number;
  username: string;
  email: string | null;
  is_admin: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Movie request type matching database schema
 */
export interface RequestRecord {
  id: string;
  tmdb_id: number;
  title: string;
  year: number | null;
  poster_path: string | null;
  status: string;
  requested_by: number;
  requested_at: Date;
  notes: string | null;
  rejection_reason: string | null;
}

/**
 * Settings record from database
 */
export interface SettingRecord {
  key: string;
  value: string | null;
  created_at: Date;
  updated_at: Date;
}

// ============================================
// DataLoader Collection
// ============================================

/**
 * All DataLoaders available in context
 */
export interface DataLoaders {
  /** Load user by ID */
  userById: DataLoader<number, UserRecord | null>;

  /** Load request by ID */
  requestById: DataLoader<string, RequestRecord | null>;

  /** Load setting by key */
  settingByKey: DataLoader<string, SettingRecord | null>;
}

// ============================================
// Batch Functions
// ============================================

/**
 * Batch load users by IDs
 * Maintains order of results to match input IDs
 */
function createUserByIdLoader(pool: Pool): DataLoader<number, UserRecord | null> {
  return new DataLoader(async (ids: readonly number[]) => {
    const result = await pool.query<UserRecord>(
      `SELECT id, plex_id, username, email, is_admin, created_at, updated_at
       FROM users
       WHERE id = ANY($1)`,
      [ids as number[]]
    );

    // Create map for O(1) lookup
    const userMap = new Map<number, UserRecord>();
    for (const user of result.rows) {
      userMap.set(user.id, user);
    }

    // Return in same order as input IDs
    return ids.map((id) => userMap.get(id) ?? null);
  });
}

/**
 * Batch load requests by IDs
 */
function createRequestByIdLoader(pool: Pool): DataLoader<string, RequestRecord | null> {
  return new DataLoader(async (ids: readonly string[]) => {
    const result = await pool.query<RequestRecord>(
      `SELECT id, tmdb_id, title, year, poster_path, status, requested_by, requested_at, notes, rejection_reason
       FROM requests
       WHERE id = ANY($1)`,
      [ids as string[]]
    );

    const requestMap = new Map<string, RequestRecord>();
    for (const request of result.rows) {
      requestMap.set(request.id, request);
    }

    return ids.map((id) => requestMap.get(id) ?? null);
  });
}

/**
 * Batch load settings by keys
 */
function createSettingByKeyLoader(pool: Pool): DataLoader<string, SettingRecord | null> {
  return new DataLoader(async (keys: readonly string[]) => {
    const result = await pool.query<SettingRecord>(
      `SELECT key, value, created_at, updated_at
       FROM settings
       WHERE key = ANY($1)`,
      [keys as string[]]
    );

    const settingMap = new Map<string, SettingRecord>();
    for (const setting of result.rows) {
      settingMap.set(setting.key, setting);
    }

    return keys.map((key) => settingMap.get(key) ?? null);
  });
}

// ============================================
// Factory
// ============================================

/**
 * Create fresh DataLoaders for a GraphQL request.
 * Call this once per request in the context factory.
 */
export function createDataLoaders(pool: Pool): DataLoaders {
  return {
    userById: createUserByIdLoader(pool),
    requestById: createRequestByIdLoader(pool),
    settingByKey: createSettingByKeyLoader(pool),
  };
}
