import emailService from '../../features/admin/services/emailService';
import settingsService from '../../features/admin/services/settingsService';
import plexSearchService from '../../features/plex/services/plexSearchService';
import auditLogService from '../../features/admin/services/auditLogService';
import { pool } from '../../shared/database/db';
import nodemailer from 'nodemailer';
import { smtpEmailProvider } from '../../features/admin/services/emailProviders';

jest.mock('../../features/admin/services/settingsService');
jest.mock('../../features/plex/services/plexSearchService');
jest.mock('../../features/admin/services/auditLogService');
jest.mock('nodemailer');

describe('EmailService', () => {
  let mockTransporter: jest.Mocked<any>;
  let mockQuery: jest.MockedFunction<any>;

  beforeEach(() => {
    // Clear SmtpEmailProvider's cached transporter so each test gets a fresh mock
    smtpEmailProvider.clearCache();

    // Setup mock transporter
    mockTransporter = {
      sendMail: jest.fn().mockResolvedValue({ messageId: 'test-message' }),
      verify: jest.fn().mockResolvedValue(true),
      close: jest.fn(), // Required for clearCache
    };

    (nodemailer.createTransport as jest.Mock).mockReturnValue(mockTransporter);

    // Mock the getTransporter method directly on the service (for legacy code paths)
    jest.spyOn(emailService as any, 'getTransporter').mockResolvedValue(mockTransporter);

    // Setup database mock
    mockQuery = pool.query as jest.MockedFunction<any>;
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

    // Setup settings service mock
    (settingsService.getEmailConfig as jest.Mock).mockResolvedValue({
      enabled: true,
      smtpHost: 'smtp.example.com',
      smtpPort: 587,
      smtpSecure: false,
      smtpUsername: 'test@example.com',
      smtpPassword: 'password',
      fromName: 'Test App',
      fromAddress: 'noreply@example.com',
    });

    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      const settings: { [key: string]: any } = {
        'email_notifications_enabled': { value: 'true' },
        'email_from_address': { value: 'noreply@example.com' },
      };
      return settings[key] || null;
    });

    // Setup plex service mock
    (plexSearchService.getMovieDirectUrl as jest.Mock).mockResolvedValue('http://plex.example.com/movie/123');
    
    // Setup audit service mock
    (auditLogService.logEvent as jest.Mock).mockResolvedValue(undefined);

    jest.clearAllMocks();
    (console.error as jest.Mock).mockClear();
    (console.log as jest.Mock).mockClear();
  });

  describe('isConfigured', () => {
    test('should return true when email is properly configured', async () => {
      const result = await emailService.isConfigured();
      expect(result).toBe(true);
      expect(settingsService.getEmailConfig).toHaveBeenCalled();
    });

    test('should return false when email is not enabled', async () => {
      (settingsService.getEmailConfig as jest.Mock).mockResolvedValue({
        enabled: false,
        smtpHost: 'smtp.example.com',
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'test@example.com',
        smtpPassword: 'password',
        fromName: 'Test App',
        fromAddress: 'noreply@example.com',
      });

      const result = await emailService.isConfigured();
      expect(result).toBe(false);
    });

    test('should return false when SMTP host is missing', async () => {
      (settingsService.getEmailConfig as jest.Mock).mockResolvedValue({
        enabled: true,
        smtpHost: null,
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'test@example.com',
        smtpPassword: 'password',
        fromName: 'Test App',
        fromAddress: 'noreply@example.com',
      });

      const result = await emailService.isConfigured();
      expect(result).toBe(false);
    });

    test('should handle errors gracefully', async () => {
      const configError = new Error('Config error');
      (settingsService.getEmailConfig as jest.Mock).mockRejectedValue(configError);

      const result = await emailService.isConfigured();
      expect(result).toBe(false);
      // With provider pattern, error is now logged by SmtpEmailProvider (sanitized for security)
      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[SmtpEmailProvider\] Error checking SMTP configuration:/),
        expect.objectContaining({ name: 'Error', message: 'Config error' })
      );
    });
  });

  describe('testConnection', () => {
    test('should return true when connection test passes', async () => {
      const result = await emailService.testConnection();
      expect(result).toBe(true);
      expect(mockTransporter.verify).toHaveBeenCalled();
    });

    test('should return false when email is not configured', async () => {
      // With provider pattern, need to mock settings to make isConfigured return false
      (settingsService.getEmailConfig as jest.Mock).mockResolvedValue({
        enabled: false,  // This makes isConfigured return false
        smtpHost: 'smtp.example.com',
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'test@example.com',
        smtpPassword: 'password',
        fromName: 'Test App',
        fromAddress: 'noreply@example.com',
      });

      const result = await emailService.testConnection();
      expect(result).toBe(false);
    });

    test('should return false when connection verification fails', async () => {
      const verifyError = new Error('Connection failed');
      mockTransporter.verify.mockRejectedValue(verifyError);

      const result = await emailService.testConnection();
      expect(result).toBe(false);
      // With provider pattern, error is now logged by EmailService after provider returns failure
      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[Email\] Email connection test failed:/),
        expect.any(String)  // Provider returns message, not error object
      );
    });
  });

  describe('queueMovieAvailableEmail', () => {
    test('should queue movie available email successfully', async () => {
      const emailData = {
        toEmail: 'user@example.com',
        toName: 'Test User',
        requestId: 123,
        movieTitle: 'Test Movie',
        movieYear: '2023',
      };

      await emailService.queueMovieAvailableEmail(emailData);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO email_queue'),
        expect.arrayContaining([
          'user@example.com',
          'Test User',
          expect.stringContaining('Test Movie'),
          expect.any(String),
          expect.any(String),
          123,
        ])
      );

      // Note: Queuing messages are debug-level and only appear when DEBUG_EMAIL=true
    });

    test('should handle database errors when queueing', async () => {
      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      const dbError = new Error('Database error');
      mockQuery.mockRejectedValue(dbError);

      await expect(emailService.queueMovieAvailableEmail(emailData)).rejects.toThrow(dbError);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[Email\] Error queueing movie available email:/),
        expect.objectContaining({ name: 'Error', message: 'Database error' })
      );
    });
  });

  describe('queueRequestAcknowledgmentEmail', () => {
    test('should queue acknowledgment email when enabled', async () => {
      const emailData = {
        toEmail: 'user@example.com',
        toName: 'Test User',
        requestId: 123,
        movieTitle: 'Test Movie',
      };

      await emailService.queueRequestAcknowledgmentEmail(emailData);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO email_queue'),
        expect.arrayContaining([
          'user@example.com',
          'Test User',
          expect.any(String),
          expect.any(String),
          expect.any(String),
          123,
        ])
      );
    });

    test('should skip queueing when emails globally disabled', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'email_notifications_enabled') {
          return { value: 'false' };
        }
        return null;
      });

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.queueRequestAcknowledgmentEmail(emailData);

      expect(mockQuery).not.toHaveBeenCalled();
      // Note: "Email globally disabled" messages are debug-level and only appear when DEBUG_EMAIL=true
    });
  });

  describe('processPendingEmails', () => {
    test('should process pending emails successfully', async () => {
      const pendingEmails = [
        {
          id: 1,
          to_email: 'user1@example.com',
          to_name: 'User 1',
          subject: 'Test Subject 1',
          body_text: 'Test Body 1',
          body_html: '<p>Test Body 1</p>',
          request_id: 101,
          attempts: 0,
        }
      ];

      // Mock isConfigured to return true
      jest.spyOn(emailService, 'isConfigured').mockResolvedValue(true);
      
      mockQuery
        .mockResolvedValueOnce({ rows: pendingEmails, rowCount: 1 })
        .mockResolvedValue({ rows: [], rowCount: 0 });

      await emailService.processPendingEmails();

      expect(mockTransporter.sendMail).toHaveBeenCalledTimes(1);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[INFO\] \[Email\] Email queue processing completed:/)
      );
    });

    test('should skip processing when email not configured', async () => {
      jest.spyOn(emailService, 'isConfigured').mockResolvedValue(false);

      await emailService.processPendingEmails();

      // Note: "Email not configured" messages are debug-level and only appear when DEBUG_EMAIL=true
      expect(mockQuery).not.toHaveBeenCalled();
    });

    test('should handle email sending failures', async () => {
      const pendingEmails = [
        {
          id: 1,
          to_email: 'user@example.com',
          to_name: 'User',
          subject: 'Test Subject',
          body_text: 'Test Body',
          body_html: '<p>Test Body</p>',
          request_id: 101,
          attempts: 0,
        }
      ];

      const sendError = new Error('SMTP error');
      mockQuery.mockResolvedValueOnce({ rows: pendingEmails, rowCount: 1 });
      mockTransporter.sendMail.mockRejectedValue(sendError);

      await emailService.processPendingEmails();

      // Note: "Failed to send email" messages are debug-level and only appear when DEBUG_EMAIL=true
      // The test verifies that the service handles the error gracefully without crashing
    });
  });

  describe('getQueueStats', () => {
    test('should return queue statistics', async () => {
      const statsRow = {
        pending: 5,
        sent: 25,
        failed: 2,
      };

      mockQuery.mockResolvedValue({ rows: [statsRow], rowCount: 1 });

      const result = await emailService.getQueueStats();

      expect(result).toEqual(statsRow);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('COUNT(CASE WHEN status = \'pending\' THEN 1 END) as pending')
      );
    });

    test('should return zero stats on database error', async () => {
      const dbError = new Error('Database error');
      mockQuery.mockRejectedValue(dbError);

      const result = await emailService.getQueueStats();

      expect(result).toEqual({ pending: 0, sent: 0, failed: 0 });
      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[Email\] Error getting email queue stats:/),
        expect.objectContaining({ name: 'Error', message: 'Database error' })
      );
    });
  });

  describe('cleanupOldEmails', () => {
    test('should cleanup old emails successfully', async () => {
      mockQuery.mockResolvedValue({ rowCount: 15 });

      const result = await emailService.cleanupOldEmails(30);

      expect(result).toBe(15);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM email_queue')
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[INFO\] \[Email\] Cleaned up 15 old email records$/)
      );
    });

    test('should use default days when not specified', async () => {
      mockQuery.mockResolvedValue({ rowCount: 8 });

      const result = await emailService.cleanupOldEmails();

      expect(result).toBe(8);
    });

    test('should handle database errors during cleanup', async () => {
      const dbError = new Error('Database error');
      mockQuery.mockRejectedValue(dbError);

      const result = await emailService.cleanupOldEmails();

      expect(result).toBe(0);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[Email\] Error cleaning up old emails:/),
        expect.objectContaining({ name: 'Error', message: 'Database error' })
      );
    });
  });

  describe('sendTestEmail', () => {
    test('should send test emails successfully', async () => {
      // With provider pattern, just use the default mocks - they make isConfigured and testConnection work
      const result = await emailService.sendTestEmail('test@example.com', 'Test User');

      expect(result.success).toBe(true);
      expect(result.message).toContain('Successfully sent');
      expect(result.message).toContain('test@example.com');
    });

    test('should fail when email not configured', async () => {
      // Mock settings to make isConfigured return false
      (settingsService.getEmailConfig as jest.Mock).mockResolvedValue({
        enabled: false,  // This makes isConfigured return false
        smtpHost: 'smtp.example.com',
        smtpPort: 587,
        smtpSecure: false,
        smtpUsername: 'test@example.com',
        smtpPassword: 'password',
        fromName: 'Test App',
        fromAddress: 'noreply@example.com',
      });

      const result = await emailService.sendTestEmail('test@example.com');

      expect(result.success).toBe(false);
      expect(result.message).toContain('not properly configured');
    });

    test('should fail when connection test fails', async () => {
      // Mock transporter verify to fail
      mockTransporter.verify.mockRejectedValue(new Error('Connection failed'));

      const result = await emailService.sendTestEmail('test@example.com');

      expect(result.success).toBe(false);
      expect(result.message).toContain('connection test failed');
    });
  });

  describe('sendRequestAcknowledgmentEmailImmediate', () => {
    test('should send immediate acknowledgment email successfully', async () => {
      const emailData = {
        toEmail: 'user@example.com',
        toName: 'Test User',
        toUserId: 1,
        requestId: 123,
        movieTitle: 'Test Movie',
        movieYear: '2023',
      };

      // Mock isConfigured to return true
      jest.spyOn(emailService, 'isConfigured').mockResolvedValue(true);
      
      await emailService.sendRequestAcknowledgmentEmailImmediate(emailData);

      expect(mockTransporter.sendMail).toHaveBeenCalledWith({
        from: '"Test App" <noreply@example.com>',
        to: '"Test User" <user@example.com>',
        subject: expect.stringContaining('Test Movie'),
        text: expect.any(String),
        html: expect.any(String),
      });

      expect(console.log).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[INFO\] \[Email\] Sent immediate request acknowledgment email to.*Test Movie/)
      );
    });

    test('should skip when email globally disabled', async () => {
      (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
        if (key === 'email_notifications_enabled') {
          return { value: 'false' };
        }
        return null;
      });

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.sendRequestAcknowledgmentEmailImmediate(emailData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
      // Note: "Email globally disabled" messages are debug-level and only appear when DEBUG_EMAIL=true
    });

    test('should skip when email not configured', async () => {
      jest.spyOn(emailService, 'isConfigured').mockResolvedValue(false);

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.sendRequestAcknowledgmentEmailImmediate(emailData);

      expect(mockTransporter.sendMail).not.toHaveBeenCalled();
      // Note: "Email not configured" messages are debug-level and only appear when DEBUG_EMAIL=true
    });

    test('should fall back to queueing on send failure', async () => {
      const sendError = new Error('SMTP error');
      mockTransporter.sendMail.mockRejectedValue(sendError);
      jest.spyOn(emailService, 'queueRequestAcknowledgmentEmail').mockResolvedValue();

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.sendRequestAcknowledgmentEmailImmediate(emailData);

      expect(console.error).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[Email\] Error sending immediate request acknowledgment email:/),
        expect.objectContaining({ name: 'Error', message: 'SMTP error' })
      );
      expect(emailService.queueRequestAcknowledgmentEmail).toHaveBeenCalledWith(emailData);
    });
  });

  describe('sendMovieAvailableEmailImmediate', () => {
    test('should send immediate movie available email with Plex URL', async () => {
      const emailData = {
        toEmail: 'user@example.com',
        toName: 'Test User',
        toUserId: 1,
        requestId: 123,
        movieTitle: 'Test Movie',
        movieYear: '2023',
      };

      await emailService.sendMovieAvailableEmailImmediate(emailData);

      expect(plexSearchService.getMovieDirectUrl).toHaveBeenCalledWith('Test Movie', '2023');
      expect(mockTransporter.sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: '"Test App" <noreply@example.com>',
          to: '"Test User" <user@example.com>',
        })
      );

      expect(console.log).toHaveBeenCalledWith(
        expect.stringMatching(/^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[INFO\] \[Email\] Sent immediate movie available email to.*Test Movie/)
      );
    });

    test('should handle Plex URL generation failure', async () => {
      const plexError = new Error('Plex error');
      (plexSearchService.getMovieDirectUrl as jest.Mock).mockRejectedValue(plexError);

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.sendMovieAvailableEmailImmediate(emailData);

      // Note: Plex URL error is handled internally, test focuses on email still being sent
      expect(mockTransporter.sendMail).toHaveBeenCalled();
    });

    test('should fall back to queueing on send failure', async () => {
      const sendError = new Error('SMTP error');
      mockTransporter.sendMail.mockRejectedValue(sendError);
      jest.spyOn(emailService, 'queueMovieAvailableWithLinkEmail').mockResolvedValue();

      const emailData = {
        toEmail: 'user@example.com',
        movieTitle: 'Test Movie',
      };

      await emailService.sendMovieAvailableEmailImmediate(emailData);

      expect(emailService.queueMovieAvailableWithLinkEmail).toHaveBeenCalledWith(emailData);
    });
  });

  describe('Template Generation', () => {
    test('should generate templates with movie data', () => {
      const emailData = {
        toEmail: 'user@example.com',
        toName: 'Test User',
        requestId: 123,
        movieTitle: 'The Matrix',
        movieYear: '1999',
        movieRating: 8.7,
        movieGenres: ['Action', 'Sci-Fi'],
      };

      // Access private method for testing template generation
      const getRequestAcknowledgmentTemplate = (emailService as jest.Mocked<any>).getRequestAcknowledgmentTemplate;
      if (getRequestAcknowledgmentTemplate) {
        const template = getRequestAcknowledgmentTemplate.call(emailService, emailData);
        
        expect(template.subject).toContain('The Matrix');
        expect(template.bodyText).toContain('Test User');
        expect(template.bodyHtml).toContain('<html>');
      }
    });
  });
});