import { Router } from 'express';
import searchRoutes from './search';
import detailsRoutes from './details';
import discoveryRoutes from './discovery';
import plexRoutes from './plex';
import blockingRoutes from './blocking';
import watchStatusRoutes from './watchStatus';
import ratingsRoutes from './ratings';
import movieCacheService from '../services/movieCacheService';

const router = Router();

// Mount route modules in specific order
// CRITICAL: Order matters! Specific routes MUST come before parameterized routes
// /:id routes are greedy and will match anything, so they must be mounted LAST

// 1. Search routes - /search/*, /person/* (most specific)
router.use('/', searchRoutes);

// 2. Discovery routes - /discover, /streaming, /trending/*, /now-playing
router.use('/', discoveryRoutes);

// 3. Plex routes - /plex/*, /update-plex-status, /debug-plex/*
router.use('/', plexRoutes);

// 4. Blocking routes - /blocked/list, /:id/block, /:id/blocked
router.use('/', blockingRoutes);

// 5. Watch status routes - /watch-status/*
router.use('/', watchStatusRoutes);

// 6. Ratings routes - /ratings/batch (batch ratings lookup)
router.use('/', ratingsRoutes);

// 7. Details routes - /enrich/:movieId, /:id, /:id/credits, /:id/videos, /:id/extras
// MUST BE LAST because /:id is greedy and will match any path segment
router.use('/', detailsRoutes);

// Re-export cache management functions for settings.ts compatibility
export const clearAllCaches = () => movieCacheService.clearAllCaches();
export const getCacheStats = () => movieCacheService.getCacheStats();
export const clearMovieCache = (movieId: string) => movieCacheService.clearMovieCache(movieId);

export default router;
