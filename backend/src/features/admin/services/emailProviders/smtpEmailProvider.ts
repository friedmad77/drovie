/**
 * SMTP Email Provider
 *
 * Implements the EmailProvider interface using Nodemailer for SMTP-based email sending.
 * This is extracted from the original EmailService to enable provider abstraction.
 */

import nodemailer, { type Transporter, type TransportOptions } from 'nodemailer';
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

class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  private transporter: Transporter | null = null;
  private logger = createServiceLogger('SmtpEmailProvider');

  /**
   * Get or create the nodemailer transporter
   * Uses lazy initialization with caching
   */
  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) {
      return this.transporter;
    }

    const config = await settingsService.getEmailConfig();

    if (!config.smtpHost) {
      throw new Error('SMTP host is not configured');
    }

    // Gmail SMTP requires special handling for port 587
    const isGmail = config.smtpHost?.trim().toLowerCase() === 'smtp.gmail.com';
    const port = config.smtpPort;

    this.transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: port,
      secure: port === 465, // true for 465, false for other ports like 587
      requireTLS: port === 587, // Force STARTTLS for port 587
      auth:
        config.smtpUsername && config.smtpPassword
          ? {
              user: config.smtpUsername,
              pass: config.smtpPassword,
            }
          : undefined,
      tls: {
        // Don't fail on invalid certs for Gmail
        rejectUnauthorized: !isGmail,
      },
    } as TransportOptions);

    return this.transporter;
  }

  /**
   * Check if SMTP is properly configured
   */
  async isConfigured(): Promise<boolean> {
    try {
      const config = await settingsService.getEmailConfig();
      const providerSetting = await settingsService.getSetting('email_provider');

      // Must be enabled, have SMTP host and from address, and provider must be 'smtp'
      const isSmtpProvider = !providerSetting?.value || providerSetting.value === 'smtp';
      return !!(config.enabled && config.smtpHost && config.fromAddress && isSmtpProvider);
    } catch (error) {
      this.logger.error('Error checking SMTP configuration:', error);
      return false;
    }
  }

  /**
   * Test SMTP connection by verifying the transporter
   */
  async testConnection(): Promise<ConnectionTestResult> {
    try {
      if (!(await this.isConfigured())) {
        return {
          success: false,
          message: 'SMTP is not configured. Please set SMTP host and from address.',
        };
      }

      const transporter = await this.getTransporter();
      await transporter.verify();

      return {
        success: true,
        message: 'SMTP connection successful. Server is ready to send emails.',
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error('SMTP connection test failed:', error);

      return {
        success: false,
        message: `SMTP connection failed: ${errorMessage}`,
        details: {
          error: errorMessage,
        },
      };
    }
  }

  /**
   * Send an email via SMTP
   */
  async sendEmail(options: EmailSendOptions): Promise<EmailSendResult> {
    try {
      const transporter = await this.getTransporter();
      const config = await settingsService.getEmailConfig();

      // Prepare addresses
      const fromName = options.fromName || config.fromName;
      const fromAddress = options.fromEmail || config.fromAddress;
      const from = `"${fromName}" <${fromAddress}>`;
      const to = options.toName ? `"${options.toName}" <${options.to}>` : options.to;

      // Send the email
      const result = await transporter.sendMail({
        from,
        to,
        subject: options.subject,
        text: options.bodyText,
        html: options.bodyHtml,
      });

      this.logger.info(`SMTP email sent to ${options.to}: "${options.subject}"`);

      return createSuccessResult(result.messageId);
    } catch (error) {
      return this.classifyError(error);
    }
  }

  /**
   * Clear cached transporter (call when settings change)
   */
  clearCache(): void {
    if (this.transporter) {
      this.transporter.close();
      this.transporter = null;
      this.logger.serviceDebug('smtp', 'SMTP transporter cache cleared');
    }
  }

  /**
   * Classify SMTP errors into retryable vs non-retryable
   */
  private classifyError(error: unknown): EmailSendResult {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorCode = (error as { code?: string })?.code;

    this.logger.error('SMTP send error:', error);

    // Connection/network errors - retryable
    if (
      errorCode === 'ECONNREFUSED' ||
      errorCode === 'ECONNRESET' ||
      errorCode === 'ETIMEDOUT' ||
      errorCode === 'ESOCKET' ||
      errorMessage.includes('connection') ||
      errorMessage.includes('timeout') ||
      errorMessage.includes('ENOTFOUND')
    ) {
      return createRetryableError('network', `Network error: ${errorMessage}`, errorCode, error);
    }

    // Rate limiting - retryable
    if (
      errorMessage.includes('rate limit') ||
      errorMessage.includes('too many') ||
      errorMessage.includes('throttl') ||
      errorCode === '421' ||
      errorCode === '450' ||
      errorCode === '451'
    ) {
      return createRetryableError('rate_limit', `Rate limited: ${errorMessage}`, errorCode, error);
    }

    // Authentication errors - not retryable
    if (
      errorCode === 'EAUTH' ||
      errorMessage.includes('auth') ||
      errorMessage.includes('credential') ||
      errorMessage.includes('login') ||
      errorCode === '535' ||
      errorCode === '534'
    ) {
      return createNonRetryableError('auth', `Authentication failed: ${errorMessage}`, errorCode, error);
    }

    // Validation errors (bad addresses, etc.) - not retryable
    if (
      errorMessage.includes('invalid') ||
      errorMessage.includes('rejected') ||
      errorMessage.includes('not allowed') ||
      errorCode === '550' ||
      errorCode === '553' ||
      errorCode === '554'
    ) {
      return createNonRetryableError('validation', `Validation error: ${errorMessage}`, errorCode, error);
    }

    // Unknown error - assume retryable by default
    return createUnknownError(`SMTP error: ${errorMessage}`, true, error);
  }
}

// Export singleton instance
const smtpEmailProvider = new SmtpEmailProvider();
export default smtpEmailProvider;
export { SmtpEmailProvider };
