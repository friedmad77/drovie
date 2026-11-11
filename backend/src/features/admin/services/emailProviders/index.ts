/**
 * Email Providers Module
 *
 * This module exports all email providers and provides a factory function
 * to get the currently active provider based on settings.
 */

import settingsService from '../settingsService';
import { createServiceLogger } from '../../../../utils/logger';
import smtpEmailProvider from './smtpEmailProvider';
import resendEmailProvider from './resendEmailProvider';
import resendQueueProcessor from './resendQueueProcessor';
import resendTemplateService from './resendTemplateService';
import { EmailProvider } from './types';

const logger = createServiceLogger('EmailProviders');

// Re-export types
export * from './types';

// Export provider instances and services
export { smtpEmailProvider, resendEmailProvider, resendQueueProcessor, resendTemplateService };

// Provider registry
const providers: Record<string, EmailProvider> = {
  smtp: smtpEmailProvider,
  resend: resendEmailProvider,
};

/**
 * Get the currently active email provider based on settings
 *
 * @returns The active EmailProvider instance
 */
export async function getActiveProvider(): Promise<EmailProvider> {
  try {
    const providerSetting = await settingsService.getSetting('email_provider');
    const providerName = providerSetting?.value || 'smtp';

    const provider = providers[providerName];
    if (!provider) {
      logger.warn(`Unknown email provider "${providerName}", falling back to SMTP`);
      return smtpEmailProvider;
    }

    logger.serviceDebug('email', `Using email provider: ${providerName}`);
    return provider;
  } catch (error) {
    logger.error('Error getting active email provider, falling back to SMTP:', error);
    return smtpEmailProvider;
  }
}

/**
 * Get a specific provider by name
 *
 * @param name - Provider name ('smtp' or 'resend')
 * @returns The provider instance or null if not found
 */
export function getProvider(name: string): EmailProvider | null {
  return providers[name] || null;
}

/**
 * Get list of available provider names
 */
export function getAvailableProviders(): string[] {
  return Object.keys(providers);
}

/**
 * Clear all provider caches
 * Call this when email settings change
 */
export function clearAllProviderCaches(): void {
  for (const provider of Object.values(providers)) {
    provider.clearCache?.();
  }
  logger.serviceDebug('email', 'All email provider caches cleared');
}
