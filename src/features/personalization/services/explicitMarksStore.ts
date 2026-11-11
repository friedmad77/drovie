// Session-scoped cache of explicit like/dislike marks.
//
// Primed once per login via GET /api/taste/explicit-marks and then updated
// optimistically as the user taps like/dislike. Subscribers re-render when
// their TMDB id changes state so every card + detail view stays in sync
// without a refetch.

import type { ExplicitMark, ExplicitMarksResponse, MediaType } from '../types';
import { getExplicitMarks as fetchExplicitMarks } from './tasteApi';

type Key = `${MediaType}:${number}`;

const liked = new Set<Key>();
const disliked = new Set<Key>();
const listeners = new Map<Key, Set<() => void>>();
let primed: Partial<Record<MediaType, boolean>> = {};
let primingPromise: Partial<Record<MediaType, Promise<void> | undefined>> = {};

function keyOf(tmdbId: number, mediaType: MediaType): Key {
  return `${mediaType}:${tmdbId}`;
}

function notify(key: Key): void {
  const set = listeners.get(key);
  if (!set) return;
  for (const fn of set) fn();
}

export function subscribe(tmdbId: number, mediaType: MediaType, fn: () => void): () => void {
  const key = keyOf(tmdbId, mediaType);
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) listeners.delete(key);
  };
}

export function getMark(tmdbId: number, mediaType: MediaType): ExplicitMark {
  const key = keyOf(tmdbId, mediaType);
  if (liked.has(key)) return 'liked';
  if (disliked.has(key)) return 'disliked';
  return 'none';
}

export function setMark(tmdbId: number, mediaType: MediaType, mark: ExplicitMark): void {
  const key = keyOf(tmdbId, mediaType);
  const before = getMark(tmdbId, mediaType);
  if (before === mark) return;
  liked.delete(key);
  disliked.delete(key);
  if (mark === 'liked') liked.add(key);
  else if (mark === 'disliked') disliked.add(key);
  notify(key);
}

export function reset(): void {
  const changed = new Set<Key>([...liked, ...disliked]);
  liked.clear();
  disliked.clear();
  primed = {};
  primingPromise = {};
  for (const key of changed) notify(key);
}

function applyResponse(mediaType: MediaType, response: ExplicitMarksResponse): void {
  const changed = new Set<Key>();
  for (const id of response.likedTmdbIds) {
    const key = keyOf(id, mediaType);
    if (!liked.has(key)) {
      liked.add(key);
      disliked.delete(key);
      changed.add(key);
    }
  }
  for (const id of response.dislikedTmdbIds) {
    const key = keyOf(id, mediaType);
    if (!disliked.has(key)) {
      disliked.add(key);
      liked.delete(key);
      changed.add(key);
    }
  }
  for (const key of changed) notify(key);
}

// Call once per login (per mediaType) to hydrate the session cache.
export async function prime(mediaType: MediaType = 'movie'): Promise<void> {
  if (primed[mediaType]) return;
  const existing = primingPromise[mediaType];
  if (existing) return existing;
  const p = (async () => {
    try {
      const response = await fetchExplicitMarks(mediaType);
      applyResponse(mediaType, response);
      primed[mediaType] = true;
    } finally {
      primingPromise[mediaType] = undefined;
    }
  })();
  primingPromise[mediaType] = p;
  return p;
}
