import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App.tsx';
import './index.css';

// Initialize EventBus debug tools in development
import './shared/events/eventDebug';
import { configureLogger } from './shared/utils/logger';
import { appUrl } from './shared/utils/basePath';

// Sentry fallback DSN (used if settings not yet loaded or API unavailable)
const SENTRY_DSN_FALLBACK = 'https://f5c724049af1ab2a6974fc57eb8a44aa@o4510757555208192.ingest.us.sentry.io/4510757561171968';

// Initial Sentry initialization with defaults (will be updated from settings)
// Note: Initially enabled in production, will be updated from DB settings
Sentry.init({
  dsn: SENTRY_DSN_FALLBACK,
  environment: import.meta.env.MODE,
  enabled: import.meta.env.PROD,
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  tracesSampleRate: 0.1,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
});

// Interface for Sentry configuration from API
interface SentryFrontendConfig {
  enabled: boolean;
  dsn: string | null;
  environment: string;
  tracesSampleRate: number;
  logLevel: 'warning' | 'error';
  replaySampleRate: number;
  replayOnErrorRate: number;
}

// Fetch Sentry settings from API and reconfigure
async function initializeSentryFromSettings(): Promise<void> {
  try {
    const response = await fetch(appUrl('api/settings/sentry/frontend'));
    if (!response.ok) {
      console.warn('[Sentry] Could not fetch settings, using defaults');
      return;
    }

    const config: SentryFrontendConfig = await response.json();

    // Update logger configuration
    configureLogger({
      sentryEnabled: config.enabled,
      sentryLogLevel: config.logLevel,
    });

    // Re-initialize Sentry based on database settings
    if (config.enabled) {
      if (config.dsn) {
        // Use custom DSN from database
        Sentry.init({
          dsn: config.dsn,
          environment: config.environment,
          enabled: true,
          integrations: [
            Sentry.browserTracingIntegration(),
            Sentry.replayIntegration(),
          ],
          tracesSampleRate: config.tracesSampleRate,
          replaysSessionSampleRate: config.replaySampleRate,
          replaysOnErrorSampleRate: config.replayOnErrorRate,
        });
        console.log('[Sentry] Configured from database settings with custom DSN');
      } else {
        // Use fallback DSN (respecting database enabled setting)
        Sentry.init({
          dsn: SENTRY_DSN_FALLBACK,
          environment: config.environment,
          enabled: true,
          integrations: [
            Sentry.browserTracingIntegration(),
            Sentry.replayIntegration(),
          ],
          tracesSampleRate: config.tracesSampleRate,
          replaysSessionSampleRate: config.replaySampleRate,
          replaysOnErrorSampleRate: config.replayOnErrorRate,
        });
        console.log('[Sentry] Enabled with fallback DSN (no custom DSN configured)');
      }
    } else {
      // Disable Sentry if disabled in database settings
      Sentry.init({
        dsn: '',
        enabled: false,
      });
      console.log('[Sentry] Monitoring disabled in settings');
    }
  } catch (error) {
    console.warn('[Sentry] Failed to fetch settings, using defaults:', error);
  }
}

// Initialize Sentry from settings (non-blocking)
initializeSentryFromSettings();

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
