import { Router } from 'express';
import tvDiscoveryRoutes from './tvDiscovery';
import tvWatchStatusRoutes from './tvWatchStatus';
import tvDetailsRoutes from './tvDetails';
import tvSeasonsRoutes from './tvSeasons';

const router = Router();

// Mount order matters: specific prefixes BEFORE parameterized /:id routes
router.use('/', tvDiscoveryRoutes);    // /trending, /streaming, /plex/*
router.use('/', tvWatchStatusRoutes);  // /watch-status/*
router.use('/', tvDetailsRoutes);      // /search, /enrich/*, /debug/*, /:id/* (videos, extras, recommendations)
router.use('/', tvSeasonsRoutes);      // /:id/season/*

export default router;
