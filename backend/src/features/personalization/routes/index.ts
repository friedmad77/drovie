// Personalization routes (PlexDrop Phase 3).
// Mounted at /api/taste in src/index.ts.

import { Router } from 'express';
import signalsRoutes from './signals';
import preferencesRoutes from './preferences';
import surveyRoutes from './survey';
import profileRoutes from './profile';
import directorsRoutes from './directors';
import rateQueueRoutes from './rateQueue';

const router = Router();

router.use('/', signalsRoutes);
router.use('/', preferencesRoutes);
router.use('/', surveyRoutes);
router.use('/', profileRoutes);
router.use('/', directorsRoutes);
router.use('/', rateQueueRoutes);

export default router;
