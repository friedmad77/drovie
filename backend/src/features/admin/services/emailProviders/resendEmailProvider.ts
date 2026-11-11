/**
 * Resend Email Provider
 *
 * Implements the EmailProvider interface using Resend's API for email sending.
 * Supports React Email components for server-side rendering.
 */

import { Resend } from 'resend';
import * as React from 'react';
import { render } from '@react-email/render';
import settingsService from '../settingsService';
import { createServiceLogger } from '../../../../utils/logger';
import {
  EmailProvider,
  EmailSendOptions,
  EmailSendResult,
  ConnectionTestResult,
  createSuccessResult,
  createRetryableError,
  createNonRetryableError,
  createUnknownError,
} from './types';

// Import React Email templates
import { RequestAckEmail, MediaAvailableEmail, AdminRequestEmail, RequestRejectedEmail, TorrentAvailableAdminEmail } from '../../emails';
import type { RequestAckEmailProps, MediaAvailableEmailProps, AdminRequestEmailProps, RequestRejectedEmailProps, TorrentAvailableAdminEmailProps } from '../../emails';

class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';
  private client: Resend | null = null;
  private logger = createServiceLogger('ResendEmailProvider');

  // Rate limiting: Resend free tier allows 2 emails/second
  // Use 600ms minimum between sends to stay safely under limit
  private lastSendTime = 0;
  private readonly MIN_SEND_INTERVAL_MS = 600;

  /**
   * Throttle sends to respect Resend rate limits
   * Waits if necessary to ensure minimum interval between sends
   */
  private async throttle(): Promise<void> {
    const now = Date.now();
    const timeSinceLastSend = now - this.lastSendTime;

    if (timeSinceLastSend < this.MIN_SEND_INTERVAL_MS) {
      const waitTime = this.MIN_SEND_INTERVAL_MS - timeSinceLastSend;
      this.logger.serviceDebug('resend', `Rate limiting: waiting ${waitTime}ms before next send`);
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }

    this.lastSendTime = Date.now();
  }

  /**
   * Get or create the Resend client
   * Uses lazy initialization with caching
   */
  private async getClient(): Promise<Resend> {
    if (this.client) {
      return this.client;
    }

    const apiKey = await settingsService.getSetting('resend_api_key');
    if (!apiKey?.value) {
      throw new Error('Resend API key is not configured');
    }

    this.client = new Resend(apiKey.value);
    return this.client;
  }

  /**
   * Check if Resend is properly configured
   */
  async isConfigured(): Promise<boolean> {
    try {
      const [apiKey, provider, fromEmail] = await Promise.all([
        settingsService.getSetting('resend_api_key'),
        settingsService.getSetting('email_provider'),
        settingsService.getSetting('resend_from_email'),
      ]);

      // Must have API key, from email, and provider must be 'resend'
      return !!(provider?.value === 'resend' && apiKey?.value && fromEmail?.value);
    } catch (error) {
      this.logger.error('Error checking Resend configuration:', error);
      return false;
    }
  }

  /**
   * Test Resend connection by fetching domains
   */
  async testConnection(): Promise<ConnectionTestResult> {
    try {
      if (!(await this.isConfigured())) {
        return {
          success: false,
          message: 'Resend is not configured. Please set API key and from email address.',
        };
      }

      const client = await this.getClient();

      // Try to list domains to verify the API key works
      const { data: domains, error } = await client.domains.list();

      if (error) {
        return {
          success: false,
          message: `Resend API error: ${error.message}`,
          details: { error },
        };
      }

      const verifiedDomains = domains?.data?.filter((d) => d.status === 'verified') || [];

      return {
        success: true,
        message: `Resend connection successful. Found ${verifiedDomains.length} verified domain(s).`,
        details: {
          domainCount: verifiedDomains.length,
          domains: verifiedDomains.map((d) => d.name),
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error('Resend connection test failed:', error);

      return {
        success: false,
        message: `Resend connection failed: ${errorMessage}`,
        details: {
          error: errorMessage,
        },
      };
    }
  }

  /**
   * Send an email via Resend
   */
  async sendEmail(options: EmailSendOptions): Promise<EmailSendResult> {
    try {
      // Throttle to respect Resend rate limits
      await this.throttle();

      const client = await this.getClient();

      // Get from address from settings
      const [fromEmailSetting, fromNameSetting] = await Promise.all([
        settingsService.getSetting('resend_from_email'),
        settingsService.getSetting('resend_from_name'),
      ]);

      const fromName = options.fromName || fromNameSetting?.value || 'Plex Request App';
      const fromEmail = options.fromEmail || fromEmailSetting?.value;

      if (!fromEmail) {
        return createNonRetryableError('validation', 'Resend from email is not configured');
      }

      const from = `${fromName} <${fromEmail}>`;
      const to = options.toName ? `${options.toName} <${options.to}>` : options.to;

      // Build email options - html is required, text is optional
      const emailOptions: {
        from: string;
        to: string[];
        subject: string;
        html: string;
        text?: string;
      } = {
        from,
        to: [to],
        subject: options.subject,
        html: options.bodyHtml || '<p>No content</p>',
      };

      if (options.bodyText) {
        emailOptions.text = options.bodyText;
      }

      // Send the email
      const { data, error } = await client.emails.send(emailOptions);

      if (error) {
        return this.classifyResendError(error as { statusCode?: number | null; message: string; name: string });
      }

      this.logger.info(`Resend email sent to ${options.to}: "${options.subject}" (ID: ${data?.id})`);

      return createSuccessResult(data?.id);
    } catch (error) {
      return this.classifyError(error);
    }
  }

  /**
   * Send an email using Resend's hosted template system
   * Uses template ID and passes variables for server-side rendering
   *
   * @param options - Email options with templateId and templateData
   */
  async sendTemplateEmail(options: EmailSendOptions): Promise<EmailSendResult> {
    if (!options.templateId) {
      return createNonRetryableError('validation', 'Template ID is required for template-based sending');
    }

    try {
      // Throttle to respect Resend rate limits
      await this.throttle();

      const client = await this.getClient();

      // Get from address from settings
      const [fromEmailSetting, fromNameSetting] = await Promise.all([
        settingsService.getSetting('resend_from_email'),
        settingsService.getSetting('resend_from_name'),
      ]);

      const fromName = options.fromName || fromNameSetting?.value || 'Plex Request App';
      const fromEmail = options.fromEmail || fromEmailSetting?.value;

      if (!fromEmail) {
        return createNonRetryableError('validation', 'Resend from email is not configured');
      }

      const from = `${fromName} <${fromEmail}>`;
      const to = options.toName ? `${options.toName} <${options.to}>` : options.to;

      // Convert template variables to Resend format (UPPER_SNAKE_CASE)
      // Filter out boolean values as Resend only supports string/number
      const resendTemplateService = (await import('./resendTemplateService')).default;
      const filteredData: Record<string, string | number | undefined> = {};
      if (options.templateData) {
        for (const [key, value] of Object.entries(options.templateData)) {
          if (typeof value !== 'boolean') {
            filteredData[key] = value;
          }
        }
      }
      const variables = resendTemplateService.mapVariablesToResendFormat(filteredData);

      // Send using Resend's template system
      // When using template, we pass template.id and template.variables instead of html
      const { data, error } = await client.emails.send({
        from,
        to: [to],
        template: {
          id: options.templateId,
          variables,
        },
      } as Parameters<typeof client.emails.send>[0]);

      if (error) {
        return this.classifyResendError(error as { statusCode?: number | null; message: string; name: string });
      }

      this.logger.info(`Resend template email sent to ${options.to} using template ${options.templateId} (ID: ${data?.id})`);

      return createSuccessResult(data?.id);
    } catch (error) {
      return this.classifyError(error);
    }
  }

  /**
   * Send an email with fallback logic:
   * - If template ID is available, use hosted template
   * - Otherwise, fall back to pre-rendered HTML
   */
  async sendWithTemplateFallback(options: EmailSendOptions): Promise<EmailSendResult> {
    // If template ID is provided and we have template data, use hosted template
    if (options.templateId && options.templateData) {
      this.logger.serviceDebug('resend', `Sending via hosted template: ${options.templateId}`);
      return this.sendTemplateEmail(options);
    }

    // Fall back to sending pre-rendered HTML
    this.logger.serviceDebug('resend', 'No template ID, sending pre-rendered HTML');
    return this.sendEmail(options);
  }

  // ============================================================
  // React Email Component Methods
  // ============================================================

  /**
   * Send a Request Acknowledgment email using React Email
   */
  async sendRequestAckEmail(
    to: string,
    toName: string,
    subject: string,
    props: RequestAckEmailProps
  ): Promise<EmailSendResult> {
    return this.sendReactEmail(to, toName, subject, React.createElement(RequestAckEmail, props));
  }

  /**
   * Send a Media Available email using React Email
   */
  async sendMediaAvailableEmail(
    to: string,
    toName: string,
    subject: string,
    props: MediaAvailableEmailProps
  ): Promise<EmailSendResult> {
    return this.sendReactEmail(to, toName, subject, React.createElement(MediaAvailableEmail, props));
  }

  /**
   * Send an Admin Request notification email using React Email
   */
  async sendAdminRequestEmail(
    to: string,
    toName: string,
    subject: string,
    props: AdminRequestEmailProps
  ): Promise<EmailSendResult> {
    return this.sendReactEmail(to, toName, subject, React.createElement(AdminRequestEmail, props));
  }

  /**
   * Send a Request Rejected notification email using React Email
   */
  async sendRequestRejectedEmail(
    to: string,
    toName: string,
    subject: string,
    props: RequestRejectedEmailProps
  ): Promise<EmailSendResult> {
    return this.sendReactEmail(to, toName, subject, React.createElement(RequestRejectedEmail, props));
  }

  /**
   * Send a Torrent Available Admin notification email using React Email
   */
  async sendTorrentAvailableAdminEmail(
    to: string,
    toName: string,
    subject: string,
    props: TorrentAvailableAdminEmailProps
  ): Promise<EmailSendResult> {
    return this.sendReactEmail(to, toName, subject, React.createElement(TorrentAvailableAdminEmail, props));
  }

  /**
   * Send an email using a React Email component
   * Pre-renders the React component to HTML locally for better reliability
   */
  private async sendReactEmail(
    to: string,
    toName: string,
    subject: string,
    reactElement: React.ReactElement
  ): Promise<EmailSendResult> {
    try {
      // Throttle to respect Resend rate limits
      await this.throttle();

      const client = await this.getClient();

      // Get from address from settings
      const [fromEmailSetting, fromNameSetting] = await Promise.all([
        settingsService.getSetting('resend_from_email'),
        settingsService.getSetting('resend_from_name'),
      ]);

      const fromName = fromNameSetting?.value || 'Plex Request App';
      const fromEmail = fromEmailSetting?.value;

      if (!fromEmail) {
        return createNonRetryableError('validation', 'Resend from email is not configured');
      }

      const from = `${fromName} <${fromEmail}>`;
      const toAddress = toName ? `${toName} <${to}>` : to;

      // Pre-render the React Email component to HTML locally
      // This gives us better error visibility and more reliable delivery
      let html: string;
      try {
        html = await render(reactElement);
        this.logger.serviceDebug('resend', `Pre-rendered email HTML (${html.length} bytes)`);
      } catch (renderError) {
        this.logger.error('Failed to render React Email component:', renderError);
        return createNonRetryableError(
          'validation',
          `Email template rendering failed: ${renderError instanceof Error ? renderError.message : 'Unknown error'}`
        );
      }

      // Send the pre-rendered HTML via Resend
      const { data, error } = await client.emails.send({
        from,
        to: [toAddress],
        subject,
        html,
      });

      if (error) {
        return this.classifyResendError(error as { statusCode?: number | null; message: string; name: string });
      }

      this.logger.info(`React Email sent to ${to}: "${subject}" (ID: ${data?.id})`);

      return createSuccessResult(data?.id);
    } catch (error) {
      return this.classifyError(error);
    }
  }

  /**
   * Get list of verified domains from Resend
   */
  async getVerifiedDomains(): Promise<string[]> {
    try {
      const client = await this.getClient();
      const { data, error } = await client.domains.list();

      if (error) {
        this.logger.error('Failed to fetch Resend domains:', error);
        return [];
      }

      const verifiedDomains =
        data?.data?.filter((d) => d.status === 'verified').map((d) => d.name) || [];

      this.logger.serviceDebug('resend', `Fetched ${verifiedDomains.length} verified domains`);

      return verifiedDomains;
    } catch (error) {
      this.logger.error('Error fetching Resend domains:', error);
      return [];
    }
  }

  /**
   * Clear cached client (call when API key changes)
   */
  clearCache(): void {
    this.client = null;
    this.logger.serviceDebug('resend', 'Resend client cache cleared');
  }

  /**
   * Classify Resend API errors
   */
  private classifyResendError(error: { statusCode?: number | null; message: string; name: string }): EmailSendResult {
    const { statusCode, message, name } = error;
    const code = statusCode ?? undefined;

    this.logger.error('Resend API error:', { statusCode, message, name });

    // Rate limiting - retryable
    if (code === 429 || message.toLowerCase().includes('rate limit')) {
      return createRetryableError('rate_limit', `Rate limited: ${message}`, code ? String(code) : undefined, error);
    }

    // Server errors - retryable
    if (code && code >= 500) {
      return createRetryableError('network', `Server error: ${message}`, String(code), error);
    }

    // Authentication errors - not retryable
    if (code === 401 || code === 403 || message.toLowerCase().includes('api key')) {
      return createNonRetryableError('auth', `Authentication failed: ${message}`, code ? String(code) : undefined, error);
    }

    // Validation errors - not retryable
    if (code === 400 || code === 422) {
      return createNonRetryableError('validation', `Validation error: ${message}`, code ? String(code) : undefined, error);
    }

    // Unknown client error
    if (code && code >= 400 && code < 500) {
      return createNonRetryableError('validation', `Client error: ${message}`, String(code), error);
    }

    return createUnknownError(`Resend error: ${message}`, true, error);
  }

  /**
   * Classify general errors
   */
  private classifyError(error: unknown): EmailSendResult {
    const errorMessage = error instanceof Error ? error.message : String(error);

    this.logger.error('Resend send error:', error);

    // Network errors - retryable
    if (
      errorMessage.includes('fetch') ||
      errorMessage.includes('network') ||
      errorMessage.includes('ECONNREFUSED') ||
      errorMessage.includes('ETIMEDOUT')
    ) {
      return createRetryableError('network', `Network error: ${errorMessage}`, undefined, error);
    }

    // API key errors - not retryable
    if (errorMessage.includes('API key') || errorMessage.includes('not configured')) {
      return createNonRetryableError('auth', errorMessage, undefined, error);
    }

    return createUnknownError(`Resend error: ${errorMessage}`, true, error);
  }
}

// Export singleton instance
const resendEmailProvider = new ResendEmailProvider();
export default resendEmailProvider;
export { ResendEmailProvider };
