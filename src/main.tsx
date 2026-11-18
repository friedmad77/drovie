import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App.tsx';
import './index.css';

// Initialize EventBus debug tools in development
import './shared/events/eventDebug';
import { configureLogger } from './shared/utils/logger';
import { appUrl } from './shared/utils/basePath';
import { installApiAuthFetch } from './shared/utils/apiAuthFetch';

installApiAuthFetch();

// Sentry starts only when the server's admin has entered their own web app DSN in
// Settings › Monitoring. There is deliberately no built-in DSN: a self-hosted server
// must never report to anyone else's Sentry project (PLX-246, privacy policy).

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
      console.warn('[Sentry] Could not fetch settings; not reporting');
      return;
    }

    const config: SentryFrontendConfig = await response.json();

    const active = config.enabled && Boolean(config.dsn);

    // Update logger configuration
    configureLogger({
      sentryEnabled: active,
      sentryLogLevel: config.logLevel,
    });

    if (active && config.dsn) {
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
      console.log('[Sentry] Configured from database settings');
    } else if (config.enabled) {
      console.log('[Sentry] Enabled in settings but no web app DSN is set; not reporting');
    }
  } catch (error) {
    console.warn('[Sentry] Failed to fetch settings; not reporting:', error);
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
