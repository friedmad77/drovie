import * as Sentry from '@sentry/node';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import http from 'http';
import dotenv from 'dotenv';
import { installTmdbAcceptEncodingFix } from './shared/utils/axiosGzipFix';

// Load environment variables early for Sentry
dotenv.config();

// Work around corrupt TMDB CloudFront cache entries: requesting any TMDB URL
// with the default Accept-Encoding triggers a truncated-gzip response for
// some shows (anything cached with ?language=en-US). Forcing identity makes
// CloudFront serve a working cache entry. Must run before any TMDB axios.get
// is invoked.
installTmdbAcceptEncodingFix();

// Initial Sentry initialization with environment variables
// This ensures startup errors are captured; config is updated after DB init
// Note: Initially enabled based on environment variable, will be updated from DB settings
// SECURITY: Sentry DSN must be explicitly configured - no hardcoded fallback
const SENTRY_DSN = process.env.SENTRY_DSN;
const SENTRY_ENABLED_INITIAL = SENTRY_DSN && (process.env.SENTRY_ENABLED === 'true' || process.env.NODE_ENV === 'production');

Sentry.init({
  dsn: SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
  enabled: !!SENTRY_ENABLED_INITIAL,
  // Performance monitoring (will be updated from settings after DB init)
  tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1'),
  integrations: [
    // Enable HTTP calls tracing
    Sentry.httpIntegration(),
    // Enable Express instrumentation
    Sentry.expressIntegration(),
  ],
});
import requestRoutes from './features/requests/routes/requests';
import followRoutes from './features/requests/routes/follows';
import movieRoutes from './features/movies/routes/index';
import settingsRoutes from './features/admin/routes/settings';
import torrentRoutes from './features/external-services/routes/torrents';
import bulkSearchRoutes from './features/torrents/routes/bulkSearch';
import putioRoutes from './features/external-services/routes/putio';
import arrRoutes from './features/acquisition/routes/arr';
import processorRoutes from './features/external-services/routes/processor';
import healthCheckRoutes from './features/admin/routes/health-checks';
import { healthCheckService } from './features/admin/services/healthCheckService';
import { plexMismatchSweep } from './features/external-services/services/plexMismatchSweep';
import tvRequestRoutes from './features/tv-shows/routes/tv-show-requests';
import tvShowRoutes from './features/tv-shows/routes/index';
import availabilityRoutes from './features/admin/routes/availability';
import plexRoutes from './features/plex/routes/plex';
import plexAvailabilityRoutes from './features/plex/routes/plex-availability';
import plexSyncRoutes from './features/plex/routes/plex-sync';
import plexStreamingRoutes from './features/plex/routes/streaming';
import pushRoutes from './features/external-services/routes/push';
import notificationsRoutes from './features/notifications/routes/notifications';
import userPreferencesRoutes from './features/authentication/routes/user-preferences';
import personalizationRoutes from './features/personalization/routes';
import plexWatchHistoryRefreshJob from './features/personalization/services/plexWatchHistoryRefreshJob';
import listsRoutes from './features/external-services/routes/lists';
import auditRoutes from './features/admin/routes/audit';
import webhookRoutes from './features/webhooks/routes/webhook';
import sseRoutes from './features/admin/routes/sse';
import nasStorageRoutes from './features/admin/routes/nas-storage';
import { newsletterRouter } from './features/admin/routes/newsletter';
import deletionCandidatesRoutes from './features/storage/routes/deletionCandidates';
import loginRoutes from './features/login/routes/login';
import setupRoutes from './features/setup/routes/setup';
import capabilitiesRoutes from './features/setup/routes/capabilities';
import versionRoutes from './features/setup/routes/version';
import updatesRoutes from './features/setup/routes/updates';
import * as updateService from './features/setup/services/updateService';
import discoverBatchRoutes from './features/movies/routes/discoverBatch';
import federatedSearchRoutes from './features/search/routes/search';
import { authRouter } from './features/authentication/routes/auth';
import { usersRouter } from './features/authentication/routes/users';
import { requireSignedIn } from './shared/middleware/auth';
import { resolveTrustProxy } from './shared/utils/trustProxy';
import { announceSetupCode } from './features/setup/services/ownerService';
import { kidContentFilter } from './features/parental';
import { pool, initializeDatabase } from './shared/database/db';
import { SchedulerService } from './features/admin/services/schedulerService';
import { radarrQueueMonitor } from './features/acquisition/radarrQueueMonitor';
import { sonarrQueueMonitor } from './features/acquisition/sonarrQueueMonitor';
import { initializeAvailabilityService, getAvailabilityService } from './features/requests/services/availabilityService';
import { initLoginPosterService } from './features/login/services/loginPosterService';
import { initializePlexAvailabilityService } from './features/plex/services/plexAvailabilityService';
import { createPlexSyncService } from './features/plex/services/plexSyncService';
import pushNotificationService from './features/external-services/services/pushNotificationService';
import { getServerName } from './features/admin/services/serverNameService';
import { getAppBaseUrl } from './features/admin/services/appBaseUrlService';
import { seedSettingsFromEnv } from './features/setup/services/envSeedService';
import apnsService from './features/external-services/services/apnsService';
import { processorStatusService } from './features/external-services/services/processorStatusService';
import { sseManager } from './shared/services/sseManager';
import { logger } from './utils/logger';
import { setSentryConfig } from './utils/sentryLogger';
import scoringJobService from './features/storage/services/scoringJobService';
import { setupGraphQL } from './shared/graphql';
import { basePathApiRewrite, createFrontendRouter, resolveFrontendDir } from './shared/http/frontendStatic';
import settingsService from './features/admin/services/settingsService';
import { resolveCorsOrigin, isUsingDefaultAllowlist } from './shared/utils/corsOrigin';

const startupLogger = logger;

// Validate required environment variables
if (!process.env.JWT_SECRET) {
  startupLogger.error('JWT_SECRET environment variable is required');
  startupLogger.info('Generate a secure secret with: openssl rand -base64 32');
  process.exit(1);
}

if (process.env.JWT_SECRET.length < 32) {
  startupLogger.error('JWT_SECRET must be at least 32 characters long for security');
  startupLogger.info('Generate a secure secret with: openssl rand -base64 32');
  process.exit(1);
}

startupLogger.success('JWT_SECRET validation passed');

const app = express();
const port = process.env.PORT || 3001;

// Which proxies may set X-Forwarded-For (PLX-397). Off by default: with no
// proxy in front, trusting one hop lets any client pick its own IP and so its
// own rate-limit bucket. Behind a reverse proxy set TRUST_PROXY=1 (one hop),
// or a value Express accepts (`loopback`, a CIDR list). See resolveTrustProxy.
app.set('trust proxy', resolveTrustProxy(process.env.TRUST_PROXY));

// `/plex/api/...` → `/api/...` when BASE_PATH is a sub-path, so a proxy that
// forwards only the base path still reaches the API. No-op at the root.
app.use(basePathApiRewrite());

// Security middleware
//
// In production these responses pass through nginx, which sets X-Frame-Options,
// X-Content-Type-Options, X-XSS-Protection, Referrer-Policy and Content-Security-Policy
// at the server level for every response (frontend + proxied API). Having helmet ALSO
// set them produced duplicated/conflicting headers (e.g. two CSPs, X-XSS-Protection
// "0" vs "1; mode=block"). To keep a single source of truth, helmet no longer emits
// those five — nginx owns them — while helmet still provides HSTS, COOP, CORP,
// Origin-Agent-Cluster, X-DNS-Prefetch-Control, X-Download-Options and
// X-Permitted-Cross-Domain-Policies. (CSP only ever applied to JSON API responses here,
// since the nginx-served frontend already runs under nginx's policy.)
app.use(helmet({
  contentSecurityPolicy: false,
  xFrameOptions: false,
  xContentTypeOptions: false,
  xXssProtection: false,
  referrerPolicy: false,
  crossOriginEmbedderPolicy: false, // Disable for external movie images
}));

// CORS configuration
// For most routes, use credentials. For image proxy, don't use credentials (images don't send them)
// Production CORS origins can be set via CORS_ORIGINS env var (comma-separated list)
// Development accepts any localhost port — Vite picks the next free one when 3000 is taken.
const corsOrigins = resolveCorsOrigin();

if (isUsingDefaultAllowlist()) {
  // CI writes `CORS_ORIGINS=$CORS_ORIGINS` unconditionally, so a missing secret
  // lands here silently. Say so once at startup rather than letting it surface
  // as an unexplained cross-origin failure much later.
  startupLogger.warn(
    'CORS_ORIGINS is unset or empty; falling back to the built-in default. ' +
    'Cross-origin browser requests from the deployed site origin will be rejected.'
  );
}

app.use(cors((req, callback) => {
  // Check if this is the image proxy route - it's mounted at /api/plex/proxy-image
  const isImageProxy = req.path?.includes('/proxy-image') || req.originalUrl?.includes('/proxy-image');
  callback(null, {
    origin: corsOrigins,
    credentials: !isImageProxy // Don't use credentials for image proxy
  });
}));

// Body parsing middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting middleware
// Development: 1000 requests/min (React strict mode doubles requests + frequent refreshes)
// Production: 500 requests/min (increased from 200 - normal browsing generates many parallel requests)
const isDev = process.env.NODE_ENV !== 'production';
const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: isDev ? 1000 : 500,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip rate limiting for health checks and SSE connections
    return req.path === '/health' || req.path.startsWith('/api/sse');
  },
});

// Stricter rate limit for auth endpoints: 10 requests per minute per IP
const authLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  message: { error: 'Too many authentication attempts, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Apply general rate limiting to all API routes
app.use('/api', generalLimiter);

// Apply stricter rate limiting to auth routes (applied before general limiter)
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Optional request logging middleware (disabled by default to reduce log noise)
// Uncomment the following block to enable detailed request logging for debugging:
/*
app.use((req, res, next) => {
  const sanitizedBody = { ...req.body };

  // Remove sensitive fields from logs
  if (sanitizedBody.password) {
    sanitizedBody.password = '[REDACTED]';
  }
  if (sanitizedBody.token) {
    sanitizedBody.token = '[REDACTED]';
  }
  if (sanitizedBody.refreshToken) {
    sanitizedBody.refreshToken = '[REDACTED]';
  }

  // Remove push notification sensitive fields
  if (sanitizedBody.endpoint) {
    sanitizedBody.endpoint = '[REDACTED]';
  }
  if (sanitizedBody.keys) {
    sanitizedBody.keys = {
      p256dh: '[REDACTED]',
      auth: '[REDACTED]'
    };
  }

  logger.debug(`${req.method} ${req.path}`, sanitizedBody);
  next();
});
*/

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
// Kid accounts (PLX-291): drop titles above a capped person's age rating from
// Drovie's browse surfaces. Mounted ahead of the routers it covers. Plex
// library routes are left to Plex's own managed-user restrictions.
// Browse routes require sign-in (PLX-398): unauthenticated, they disclosed the
// Plex library and served as an open TMDB proxy. Public pages (login posters,
// setup status, legal) live under other prefixes. `/api/tv` is matched exactly
// so `/api/tv-requests` keeps its own per-route auth.
app.use(['/api/movies', '/api/tv', '/api/discover', '/api/search', '/api/lists', '/api/taste'], requireSignedIn);
app.use(['/api/movies', '/api/tv', '/api/discover', '/api/search', '/api/lists', '/api/taste'], kidContentFilter());
app.use('/api/auth', authRouter);
app.use('/api/movie-requests', requestRoutes);
app.use('/api/follows', followRoutes);
app.use('/api/tv-requests', tvRequestRoutes);
app.use('/api/tv', tvShowRoutes);
app.use('/api/movies', movieRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/torrents', torrentRoutes);
app.use('/api/torrents/bulk', bulkSearchRoutes);
app.use('/api/putio', putioRoutes);
app.use('/api/arr', arrRoutes);
app.use('/api/processor', processorRoutes);
app.use('/api/health-checks', healthCheckRoutes);
app.use('/api/users', usersRouter);
app.use('/api/user', userPreferencesRoutes);
app.use('/api/taste', personalizationRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/plex', plexRoutes);
app.use('/api/plex/stream', plexStreamingRoutes);
app.use('/api/plex-availability', plexAvailabilityRoutes);
app.use('/api/plex-sync', plexSyncRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/discover', discoverBatchRoutes);
app.use('/api/search', federatedSearchRoutes);
app.use('/api/lists', listsRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/sse', sseRoutes);
app.use('/api/nas-storage', nasStorageRoutes);
app.use('/api/storage', deletionCandidatesRoutes);
app.use('/api/newsletter', newsletterRouter);
app.use('/api/login', loginRoutes);
app.use('/api/setup', setupRoutes);
app.use('/api/capabilities', capabilitiesRoutes);
app.use('/api/version', versionRoutes);
app.use('/api/updates', updatesRoutes);

// Single app image (PLX-213): serve the built web app when it ships beside the
// backend. Production's backend image has no frontend build, so this is skipped.
const frontendDir = resolveFrontendDir();
if (frontendDir) {
  app.use(createFrontendRouter(frontendDir));
  startupLogger.info(`Serving the web app from ${frontendDir}`);
}

// Sentry error handler - must be before other error handlers
Sentry.setupExpressErrorHandler(app);

// Error handling middleware
 
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // Log full error details for debugging
  logger.error('Server error:', err);

  // Handle multer errors specifically
  if (err.name === 'MulterError') {
    return res.status(400).json({ error: `File upload error: ${err.message}` });
  }

  // Generic error response
  res.status(500).json({ error: 'Internal server error' });
});

// Create HTTP server for proper Apollo Server integration
const httpServer = http.createServer(app);

// Only start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  // Start server
  httpServer.listen(port, async () => {
    logger.status(`Server running on port ${port}`);

    // Initialize database
    try {
      await initializeDatabase();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Database initialization failed';
      logger.error('Failed to initialize database:', errorMessage);
      process.exit(1);
    }

    // Fresh install: print the one-time code that claims it (PLX-396).
    try {
      await announceSetupCode();
    } catch (error) {
      logger.warn('Could not prepare the setup code:', error instanceof Error ? error.message : error);
    }

    // Update Sentry configuration from database settings
    try {
      const sentryConfig = await settingsService.getSentryConfig();
      setSentryConfig({
        enabled: sentryConfig.enabled,
        logLevel: sentryConfig.logLevel
      });

      // Update Sentry client options based on database settings
      if (sentryConfig.enabled) {
        if (sentryConfig.backendDsn) {
          // Re-init Sentry with custom DSN from database
          Sentry.init({
            dsn: sentryConfig.backendDsn,
            environment: sentryConfig.environment,
            enabled: true,
            tracesSampleRate: sentryConfig.tracesSampleRate,
            integrations: [
              Sentry.httpIntegration(),
              Sentry.expressIntegration(),
            ],
          });
          logger.info('Sentry configured from database settings with custom DSN');
        } else if (SENTRY_DSN) {
          // Re-init Sentry with environment DSN (respecting database enabled setting)
          Sentry.init({
            dsn: SENTRY_DSN,
            environment: sentryConfig.environment,
            enabled: true,
            tracesSampleRate: sentryConfig.tracesSampleRate,
            integrations: [
              Sentry.httpIntegration(),
              Sentry.expressIntegration(),
            ],
          });
          logger.info('Sentry enabled with environment DSN (no custom DSN in settings)');
        } else {
          // No DSN configured - disable Sentry
          Sentry.init({ dsn: '', enabled: false });
          logger.info('Sentry disabled - no DSN configured in settings or environment');
        }
      } else {
        // Disable Sentry if disabled in database settings
        Sentry.init({
          dsn: '',
          enabled: false,
        });
        logger.info('Sentry monitoring disabled in settings');
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Sentry config fetch failed';
      logger.warn('Could not load Sentry config from settings, using defaults:', errorMessage);
    }

    // Initialize GraphQL endpoint
    try {
      await setupGraphQL(app, httpServer, pool);
      logger.info('GraphQL endpoint initialized at /api/graphql');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'GraphQL initialization failed';
      logger.error('Failed to initialize GraphQL:', errorMessage);
      // Non-fatal: REST API still works
    }

    // Initialize login poster service
    try {
      initLoginPosterService(pool);
      logger.info('Login poster service initialized');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Login poster service initialization failed';
      logger.error('Failed to initialize login poster service:', errorMessage);
    }

  // ---------------------------------------------------------------------------
  // Notification transports come FIRST — before anything that can emit.
  //
  // These used to sit at the end of boot. The Plex availability service below
  // runs a check the moment it starts, and `scoringJobService.start()` sat
  // between them doing a full-library walk (4m44s in production), so for nearly
  // five minutes after every restart the scheduler was flipping requests to
  // available and sending their emails while both push channels were still
  // uninitialized — web push logged "Push service not initialized" and APNs was
  // skipped silently because `isReady()` was false. Deploys restart the backend,
  // so this fired on every deploy.
  //
  // Both are fast and depend on nothing else here. Keep them above every
  // emitter. Regression test: `src/__tests__/startupNotificationTransportOrder.test.ts`.
  // ---------------------------------------------------------------------------

  // First boot only: copy env values (TMDB_API_KEY, APP_URL, ...) into empty
  // settings rows. After setup, a value saved in Settings always wins.
  await seedSettingsFromEnv();

  // Resolve the admin-configured server name before anything can send an
  // email, so templates built synchronously don't fall back to the default.
  await getServerName();
  await getAppBaseUrl();

  // Initialize push notification service
  try {
    await pushNotificationService.initialize();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Push notification service initialization failed';
    logger.error('Failed to initialize push notification service:', errorMessage);
  }

  // Initialize APNs (iOS native push) — no-op if env vars missing.
  try {
    await apnsService.initialize();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'APNs service initialization failed';
    logger.error('Failed to initialize APNs service:', errorMessage);
  }

  // Start polling putio-statusd for the admin status endpoint. Read-only,
  // best-effort cache — deliberately not awaited (see the boot-ordering
  // comment above: nothing in this sequence may block on a poller).
  processorStatusService.start();

  // Timed health checks for the admin Home card and Status page (PLX-295).
  // First run is 30s after boot, so it never delays startup.
  healthCheckService.start();

  // Tell admins when Plex indexes a download as a different movie. Every five
  // minutes, first run a minute after boot. Never awaited.
  plexMismatchSweep.start();

  // "Update available" (PLX-367): asks GitHub a minute after boot, then every
  // six hours, unless update_check_enabled is off. Never awaited.
  updateService.start();

  // Nightly re-scan of each user's Plex watch history into taste signals
  // (PLX-342). First pass 15 minutes after boot, then daily.
  plexWatchHistoryRefreshJob.start();

  // Initialize and start the Plex availability service (before scheduler, which depends on it)
  try {
    const plexAvailabilityService = initializePlexAvailabilityService(pool);
    await plexAvailabilityService.start();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Plex availability service startup failed';
    logger.error('Failed to start Plex availability service:', errorMessage);
  }

  // Initialize and start the scheduler
  try {
    const schedulerService = SchedulerService.getInstance();
    await schedulerService.start();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Scheduler startup failed';
    logger.error('Failed to start scheduler:', errorMessage);
  }

  // Follow Radarr and Sonarr downloads (idle when no request is handled by them)
  radarrQueueMonitor.start();
  sonarrQueueMonitor.start();

  // Initialize and start the scoring job service
  try {
    await scoringJobService.start();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Scoring job service startup failed';
    logger.error('Failed to start scoring job service:', errorMessage);
  }

  // Initialize and start the availability checker
  try {
    const availabilityService = initializeAvailabilityService(pool);
    await availabilityService.start();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Availability service startup failed';
    logger.error('Failed to start availability service:', errorMessage);
  }

  // Initialize and start the Plex sync service
  try {
    const plexSyncService = createPlexSyncService(pool);
    await plexSyncService.start();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Plex sync service startup failed';
    logger.error('Failed to start Plex sync service:', errorMessage);
  }

  // Check webhook configuration and log status
  try {
    const { WebhookAuth } = await import('./features/webhooks/utils/webhookAuth');
    const isEnabled = await WebhookAuth.isWebhookEnabled();
    if (isEnabled) {
      logger.status('Webhook endpoint enabled: POST /api/webhooks/plex-check');
    } else {
      logger.info('Webhook endpoint available but disabled (enable in settings)');
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Webhook status check failed';
    logger.error('Failed to check webhook status:', errorMessage);
  }
  });
}

// Only set up graceful shutdown if not in test environment
if (process.env.NODE_ENV !== 'test') {
  // Graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Shutting down gracefully...');

  // Stop the scheduler
  try {
    const schedulerService = SchedulerService.getInstance();
    schedulerService.stop();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Scheduler shutdown failed';
    logger.error('Error stopping scheduler:', errorMessage);
  }

  radarrQueueMonitor.stop();
  sonarrQueueMonitor.stop();

  // Stop the scoring job service
  try {
    scoringJobService.stop();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Scoring job service shutdown failed';
    logger.error('Error stopping scoring job service:', errorMessage);
  }

  // Stop the availability checker
  try {
    const availabilityService = getAvailabilityService();
    if (availabilityService) {
      await availabilityService.stop();
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Availability service shutdown failed';
    logger.error('Error stopping availability service:', errorMessage);
  }

  // Disconnect all SSE clients
  try {
    sseManager.disconnectAll();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'SSE cleanup failed';
    logger.error('Error disconnecting SSE clients:', errorMessage);
  }

  // Close HTTP server (also drains Apollo Server via plugin)
  httpServer.close(() => {
    pool.end();
    process.exit(0);
  });
  });
}

// Export app and httpServer for testing
export default app;
export { httpServer };