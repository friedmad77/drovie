/**
 * Email Provider Types
 *
 * This module defines the interfaces for email providers (SMTP, Resend, etc.)
 * allowing the EmailService to delegate to different providers transparently.
 */

/**
 * Options for sending an email
 */
export interface EmailSendOptions {
  /** Recipient email address */
  to: string;
  /** Recipient display name (optional) */
  toName?: string;
  /** Email subject line */
  subject: string;
  /** Plain text body (optional for template-based sending) */
  bodyText?: string;
  /** HTML body (optional for template-based sending) */
  bodyHtml?: string;
  /** Template ID for template-based providers (e.g., Resend) */
  templateId?: string;
  /** Template variables for substitution */
  templateData?: Record<string, string | number | boolean | undefined>;
  /** Associated request ID for tracking */
  requestId?: number | string;
  /** From email address override */
  fromEmail?: string;
  /** From name override */
  fromName?: string;
}

/**
 * Error types for email sending failures
 * - rate_limit: Provider rate limit hit (retryable)
 * - network: Network/connection error (retryable)
 * - auth: Authentication failed (not retryable)
 * - validation: Invalid request data (not retryable)
 * - unknown: Unclassified error (may be retryable)
 */
export type EmailErrorType = 'rate_limit' | 'network' | 'auth' | 'validation' | 'unknown';

/**
 * Structured error information from email sending
 */
export interface EmailSendError {
  /** Classification of the error */
  type: EmailErrorType;
  /** Human-readable error message */
  message: string;
  /** Whether this error is safe to retry */
  retryable: boolean;
  /** Original error code from provider (if available) */
  code?: string;
  /** Raw error object for debugging */
  raw?: unknown;
}

/**
 * Result of attempting to send an email
 */
export interface EmailSendResult {
  /** Whether the email was sent successfully */
  success: boolean;
  /** Provider's message ID (if successful) */
  messageId?: string;
  /** Error details (if failed) */
  error?: EmailSendError;
}

/**
 * Result of testing provider connection/configuration
 */
export interface ConnectionTestResult {
  /** Whether the connection/configuration is valid */
  success: boolean;
  /** Human-readable message about the result */
  message: string;
  /** Additional details (provider-specific) */
  details?: Record<string, unknown>;
}

/**
 * Email Provider Interface
 *
 * All email providers must implement this interface to be usable
 * by the EmailService for sending notifications.
 */
export interface EmailProvider {
  /** Provider name identifier (e.g., 'smtp', 'resend') */
  readonly name: string;

  /**
   * Check if the provider is properly configured
   * @returns True if all required settings are present
   */
  isConfigured(): Promise<boolean>;

  /**
   * Test the provider connection and configuration
   * @returns Test result with success status and message
   */
  testConnection(): Promise<ConnectionTestResult>;

  /**
   * Send an email using this provider
   * @param options Email sending options
   * @returns Result indicating success or failure with details
   */
  sendEmail(options: EmailSendOptions): Promise<EmailSendResult>;

  /**
   * Get list of verified sending domains (optional)
   * Only implemented by providers that support domain verification
   * @returns Array of verified domain names
   */
  getVerifiedDomains?(): Promise<string[]>;

  /**
   * Clear any cached resources (transporter, client, etc.)
   * Called when settings change
   */
  clearCache?(): void;
}

/**
 * Type guard to check if an error is retryable
 */
export function isRetryableError(error: EmailSendError | undefined): boolean {
  if (!error) return false;
  return error.retryable;
}

/**
 * Create a retryable error result
 */
export function createRetryableError(
  type: 'rate_limit' | 'network',
  message: string,
  code?: string,
  raw?: unknown
): EmailSendResult {
  return {
    success: false,
    error: {
      type,
      message,
      retryable: true,
      code,
      raw,
    },
  };
}

/**
 * Create a non-retryable error result
 */
export function createNonRetryableError(
  type: 'auth' | 'validation',
  message: string,
  code?: string,
  raw?: unknown
): EmailSendResult {
  return {
    success: false,
    error: {
      type,
      message,
      retryable: false,
      code,
      raw,
    },
  };
}

/**
 * Create an unknown error result (may be retryable)
 */
export function createUnknownError(
  message: string,
  retryable: boolean = true,
  raw?: unknown
): EmailSendResult {
  return {
    success: false,
    error: {
      type: 'unknown',
      message,
      retryable,
      raw,
    },
  };
}

/**
 * Create a success result
 */
export function createSuccessResult(messageId?: string): EmailSendResult {
  return {
    success: true,
    messageId,
  };
}
