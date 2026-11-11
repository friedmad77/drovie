/**
 * Resend Queue Processor
 *
 * Processes the resend_email_queue table for failed emails that need retry.
 * This implements the hybrid queue strategy:
 * - Emails are sent immediately via ResendEmailProvider
 * - Only failed (retryable) emails are queued
 * - This processor handles retrying those queued emails
 *
 * Error types:
 * - rate_limit, network → retryable (up to max_attempts)
 * - auth, validation → not retryable (marked failed immediately)
 */

import { pool } from '../../../../shared/database/db';
import { createServiceLogger } from '../../../../utils/logger';
import resendEmailProvider from './resendEmailProvider';
import { isRetryableError } from './types';

interface QueuedEmail {
  id: number;
  to_email: string;
  to_name: string | null;
  template_id: string;
  template_data: Record<string, unknown>;
  subject: string | null;
  body_html: string | null;
  request_id: number | null;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  max_attempts: number;
  error_type: string | null;
  last_attempt_at: Date | null;
}

interface ProcessResult {
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  errors: string[];
}

class ResendQueueProcessor {
  private static instance: ResendQueueProcessor;
  private logger = createServiceLogger('ResendQueueProcessor');
  private isProcessing = false;
  private intervalId: NodeJS.Timeout | null = null;

  /** Maximum number of emails to process per batch */
  private readonly BATCH_SIZE = 10;

  private constructor() {}

  public static getInstance(): ResendQueueProcessor {
    if (!ResendQueueProcessor.instance) {
      ResendQueueProcessor.instance = new ResendQueueProcessor();
    }
    return ResendQueueProcessor.instance;
  }

  /**
   * Start automatic queue processing on an interval
   * @param intervalMs How often to check the queue (default: 5 minutes)
   */
  public start(intervalMs: number = 5 * 60 * 1000): void {
    if (this.intervalId) {
      this.logger.warn('Queue processor already running');
      return;
    }

    this.logger.info(`Starting Resend queue processor (interval: ${intervalMs / 1000}s)`);

    // Run immediately on start
    this.processQueue();

    // Then run on interval
    this.intervalId = setInterval(() => {
      this.processQueue();
    }, intervalMs);
  }

  /**
   * Stop automatic queue processing
   */
  public stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.logger.info('Resend queue processor stopped');
    }
  }

  /**
   * Check if the processor is currently running
   */
  public isRunning(): boolean {
    return this.intervalId !== null;
  }

  /**
   * Process pending emails in the queue
   * Can be called manually or via the interval
   */
  public async processQueue(): Promise<ProcessResult> {
    if (this.isProcessing) {
      this.logger.serviceDebug('resend', 'Queue processing already in progress, skipping');
      return { processed: 0, sent: 0, failed: 0, skipped: 0, errors: [] };
    }

    this.isProcessing = true;
    const result: ProcessResult = { processed: 0, sent: 0, failed: 0, skipped: 0, errors: [] };

    try {
      // Check if Resend is the active provider
      const isConfigured = await resendEmailProvider.isConfigured();
      if (!isConfigured) {
        this.logger.serviceDebug('resend', 'Resend not configured, skipping queue processing');
        return result;
      }

      // Fetch pending emails ready for retry
      const pendingEmails = await this.fetchPendingEmails();

      if (pendingEmails.length === 0) {
        this.logger.serviceDebug('resend', 'No pending emails in queue');
        return result;
      }

      this.logger.info(`Processing ${pendingEmails.length} queued email(s)`);

      for (const email of pendingEmails) {
        try {
          const emailResult = await this.processEmail(email);
          result.processed++;

          if (emailResult === 'sent') {
            result.sent++;
          } else if (emailResult === 'failed') {
            result.failed++;
          } else {
            result.skipped++;
          }
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          result.errors.push(`Email ${email.id}: ${errorMessage}`);
          this.logger.error(`Failed to process queued email ${email.id}:`, error);
        }
      }

      if (result.processed > 0) {
        this.logger.info(
          `Queue processing complete: ${result.sent} sent, ${result.failed} failed, ${result.skipped} skipped`
        );
      }

      return result;
    } catch (error) {
      this.logger.error('Error processing email queue:', error);
      result.errors.push(error instanceof Error ? error.message : String(error));
      return result;
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Fetch pending emails that are ready for retry
   * Uses exponential backoff: delays increase with attempt count
   */
  private async fetchPendingEmails(): Promise<QueuedEmail[]> {
    const query = `
      SELECT
        id, to_email, to_name, template_id, template_data,
        subject, body_html, request_id, status, attempts,
        max_attempts, error_type, last_attempt_at
      FROM resend_email_queue
      WHERE status = 'pending'
        AND attempts < max_attempts
        AND (
          last_attempt_at IS NULL
          OR last_attempt_at < NOW() - INTERVAL '1 second' * POWER(2, attempts) * 30
        )
      ORDER BY created_at ASC
      LIMIT $1
    `;

    const result = await pool.query(query, [this.BATCH_SIZE]);
    return result.rows;
  }

  /**
   * Process a single queued email
   */
  private async processEmail(email: QueuedEmail): Promise<'sent' | 'failed' | 'skipped'> {
    // Check if we should skip (non-retryable error from previous attempt)
    if (email.error_type && !this.isRetryableErrorType(email.error_type)) {
      await this.markEmailFailed(email.id, email.error_type, 'Non-retryable error type');
      return 'skipped';
    }

    // Attempt to send the email
    const sendResult = await resendEmailProvider.sendEmail({
      to: email.to_email,
      toName: email.to_name || undefined,
      subject: email.subject || 'Plex Request Notification',
      bodyHtml: email.body_html || undefined,
      templateId: email.template_id,
      templateData: email.template_data as Record<string, string | number | boolean | undefined>,
      requestId: email.request_id || undefined,
    });

    if (sendResult.success) {
      await this.markEmailSent(email.id, sendResult.messageId);
      return 'sent';
    }

    // Handle failure
    const errorType = sendResult.error?.type || 'unknown';
    const errorMessage = sendResult.error?.message || 'Unknown error';

    // Update attempt count
    const newAttempts = email.attempts + 1;

    if (!isRetryableError(sendResult.error) || newAttempts >= email.max_attempts) {
      // Non-retryable or max attempts reached → mark as failed
      await this.markEmailFailed(email.id, errorType, errorMessage);
      return 'failed';
    }

    // Still retryable → update for next attempt
    await this.updateAttempt(email.id, newAttempts, errorType, errorMessage);
    return 'skipped'; // Will retry later
  }

  /**
   * Mark an email as successfully sent
   */
  private async markEmailSent(emailId: number, messageId?: string): Promise<void> {
    const query = `
      UPDATE resend_email_queue
      SET status = 'sent',
          resend_message_id = $2,
          sent_at = NOW(),
          last_attempt_at = NOW(),
          attempts = attempts + 1
      WHERE id = $1
    `;
    await pool.query(query, [emailId, messageId || null]);
    this.logger.info(`Queued email ${emailId} sent successfully (ID: ${messageId})`);
  }

  /**
   * Mark an email as permanently failed
   */
  private async markEmailFailed(
    emailId: number,
    errorType: string,
    errorMessage: string
  ): Promise<void> {
    const query = `
      UPDATE resend_email_queue
      SET status = 'failed',
          error_type = $2,
          error_message = $3,
          last_attempt_at = NOW(),
          attempts = attempts + 1
      WHERE id = $1
    `;
    await pool.query(query, [emailId, errorType, errorMessage]);
    this.logger.warn(`Queued email ${emailId} marked as failed: ${errorMessage}`);
  }

  /**
   * Update attempt count for retry
   */
  private async updateAttempt(
    emailId: number,
    attempts: number,
    errorType: string,
    errorMessage: string
  ): Promise<void> {
    const query = `
      UPDATE resend_email_queue
      SET attempts = $2,
          error_type = $3,
          error_message = $4,
          last_attempt_at = NOW()
      WHERE id = $1
    `;
    await pool.query(query, [emailId, attempts, errorType, errorMessage]);
    this.logger.serviceDebug('resend', `Email ${emailId} will retry (attempt ${attempts})`);
  }

  /**
   * Check if an error type is retryable
   */
  private isRetryableErrorType(errorType: string): boolean {
    return errorType === 'rate_limit' || errorType === 'network' || errorType === 'unknown';
  }

  /**
   * Queue an email for later retry
   * Called by EmailService when immediate send fails with retryable error
   */
  public async queueEmail(options: {
    to: string;
    toName?: string;
    templateId: string;
    templateData: Record<string, unknown>;
    subject?: string;
    bodyHtml?: string;
    requestId?: number | string;
    errorType: string;
    errorMessage: string;
  }): Promise<number> {
    const query = `
      INSERT INTO resend_email_queue (
        to_email, to_name, template_id, template_data,
        subject, body_html, request_id, error_type, error_message,
        attempts, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, 'pending')
      RETURNING id
    `;

    const result = await pool.query(query, [
      options.to,
      options.toName || null,
      options.templateId,
      JSON.stringify(options.templateData),
      options.subject || null,
      options.bodyHtml || null,
      options.requestId || null,
      options.errorType,
      options.errorMessage,
    ]);

    const queuedId = result.rows[0].id;
    this.logger.info(`Email queued for retry (ID: ${queuedId}, to: ${options.to})`);

    return queuedId;
  }

  /**
   * Get queue statistics
   */
  public async getQueueStats(): Promise<{
    pending: number;
    sent: number;
    failed: number;
    total: number;
  }> {
    const query = `
      SELECT
        COUNT(*) FILTER (WHERE status = 'pending') as pending,
        COUNT(*) FILTER (WHERE status = 'sent') as sent,
        COUNT(*) FILTER (WHERE status = 'failed') as failed,
        COUNT(*) as total
      FROM resend_email_queue
    `;

    const result = await pool.query(query);
    const row = result.rows[0];

    return {
      pending: parseInt(row.pending, 10),
      sent: parseInt(row.sent, 10),
      failed: parseInt(row.failed, 10),
      total: parseInt(row.total, 10),
    };
  }

  /**
   * Clean up old sent/failed emails from the queue
   * @param daysToKeep How many days of history to keep (default: 7)
   */
  public async cleanupOldEmails(daysToKeep: number = 7): Promise<number> {
    const query = `
      DELETE FROM resend_email_queue
      WHERE (status = 'sent' OR status = 'failed')
        AND created_at < NOW() - INTERVAL '1 day' * $1
    `;

    const result = await pool.query(query, [daysToKeep]);
    const deletedCount = result.rowCount || 0;

    if (deletedCount > 0) {
      this.logger.info(`Cleaned up ${deletedCount} old email queue entries`);
    }

    return deletedCount;
  }
}

// Export singleton instance
const resendQueueProcessor = ResendQueueProcessor.getInstance();
export default resendQueueProcessor;
export { ResendQueueProcessor };
