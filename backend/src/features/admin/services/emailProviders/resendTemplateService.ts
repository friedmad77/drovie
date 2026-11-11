/**
 * Resend Template Service
 *
 * Manages email templates in Resend's hosted template system.
 * Provides programmatic creation, updating, and syncing of templates.
 *
 * Template variable syntax: {{{VARIABLE_NAME}}} (triple braces)
 */

import { Resend } from 'resend';
import settingsService from '../settingsService';
import { createServiceLogger } from '../../../../utils/logger';
import { DEFAULT_SERVER_NAME } from '../serverNameService';

const logger = createServiceLogger('ResendTemplateService');

// Template variable definitions for Resend
// Must match Resend SDK's TemplateVariableCreationOptions discriminated union
type TemplateVariableString = {
  key: string;
  type: 'string';
  fallbackValue?: string | null;
};

type TemplateVariableNumber = {
  key: string;
  type: 'number';
  fallbackValue?: number | null;
};

type TemplateVariable = TemplateVariableString | TemplateVariableNumber;

// Template definition
interface TemplateDefinition {
  name: string;
  alias: string; // Human-readable identifier used for sending emails
  subject: string;
  html: string;
  variables: TemplateVariable[];
}

// Result from template operations
interface TemplateResult {
  success: boolean;
  alias?: string; // The alias used to reference this template when sending
  templateId?: string; // The Resend-generated ID (kept for reference)
  error?: string;
}

// Sync result for all templates
interface SyncResult {
  success: boolean;
  templates: {
    mediaAvailable: TemplateResult;
    requestAck: TemplateResult;
    adminRequest: TemplateResult;
  };
  errors: string[];
}

class ResendTemplateService {
  private static instance: ResendTemplateService;
  private client: Resend | null = null;

  private constructor() {}

  public static getInstance(): ResendTemplateService {
    if (!ResendTemplateService.instance) {
      ResendTemplateService.instance = new ResendTemplateService();
    }
    return ResendTemplateService.instance;
  }

  /**
   * Get or create the Resend client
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
   * Clear cached client (call when API key changes)
   */
  public clearCache(): void {
    this.client = null;
  }

  /**
   * Common template variables used across all email types
   */
  private getCommonVariables(): TemplateVariable[] {
    return [
      { key: 'MEDIA_TITLE', type: 'string', fallbackValue: 'Unknown Title' },
      { key: 'MEDIA_TYPE', type: 'string', fallbackValue: 'Movie' },
      { key: 'MEDIA_TYPE_LOWER', type: 'string', fallbackValue: 'movie' },
      { key: 'MEDIA_YEAR', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_EMOJI', type: 'string', fallbackValue: '🎬' },
      { key: 'MEDIA_DETAILS', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_POSTER', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_OVERVIEW', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_GENRES', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_RATING', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_BACKGROUND', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_CLEAR_LOGO', type: 'string', fallbackValue: '' },
      { key: 'MEDIA_RUNTIME', type: 'string', fallbackValue: '' },
      { key: 'TO_NAME', type: 'string', fallbackValue: 'there' },
      { key: 'REQUESTER_NAME', type: 'string', fallbackValue: 'Someone' },
      { key: 'REQUESTER_EMAIL', type: 'string', fallbackValue: '' },
      { key: 'ADMIN_NAME', type: 'string', fallbackValue: 'Admin' },
      { key: 'PLEX_URL', type: 'string', fallbackValue: '' },
      { key: 'APP_URL', type: 'string', fallbackValue: '' },
      { key: 'REQUEST_ID', type: 'string', fallbackValue: '' },
      { key: 'SERVER_NAME', type: 'string', fallbackValue: DEFAULT_SERVER_NAME },
    ];
  }

  /**
   * Get the Media Available template definition
   */
  private getMediaAvailableTemplate(): TemplateDefinition {
    return {
      name: 'plex-request-media-available',
      alias: 'plex-request-media-available',
      subject: '{{{MEDIA_EMOJI}}} {{{MEDIA_TITLE}}}{{{MEDIA_YEAR}}} is now available!',
      html: this.buildMediaAvailableHtml(),
      variables: this.getCommonVariables(),
    };
  }

  /**
   * Get the Request Acknowledgment template definition
   */
  private getRequestAckTemplate(): TemplateDefinition {
    return {
      name: 'plex-request-acknowledgment',
      alias: 'plex-request-acknowledgment',
      subject: '{{{MEDIA_EMOJI}}} Your request for {{{MEDIA_TITLE}}} has been received',
      html: this.buildRequestAckHtml(),
      variables: this.getCommonVariables(),
    };
  }

  /**
   * Get the Admin New Request template definition
   */
  private getAdminRequestTemplate(): TemplateDefinition {
    return {
      name: 'plex-request-admin-notification',
      alias: 'plex-request-admin-notification',
      subject: '{{{MEDIA_EMOJI}}} New {{{MEDIA_TYPE}}} Request: {{{MEDIA_TITLE}}}',
      html: this.buildAdminRequestHtml(),
      variables: this.getCommonVariables(),
    };
  }

  /**
   * Build HTML for Media Available email
   */
  private buildMediaAvailableHtml(): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;" bgcolor="#f3f4f6">
    <tr>
      <td align="center" style="padding: 24px 12px;">
        <div style="max-width: 600px; margin: 0 auto;">
          <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);">

      <!-- Header -->
      <div style="background: linear-gradient(135deg, #e5a00d 0%, #cc8400 100%); padding: 24px; text-align: center;">
        <h1 style="color: #000; margin: 0; font-size: 24px; font-weight: 600;">
          {{{MEDIA_EMOJI}}} Now Available on Plex!
        </h1>
      </div>

      <!-- Content -->
      <div style="padding: 32px;">
        <p style="color: #111827; font-size: 18px; margin: 0 0 16px 0;">
          Hi {{{TO_NAME}}},
        </p>

        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 24px 0;">
          Great news! Your requested {{{MEDIA_TYPE_LOWER}}} is now available to watch.
        </p>

        <!-- Media Card -->
        <div style="background-color: #f8fafc; border-radius: 8px; padding: 20px; margin-bottom: 24px; border: 1px solid #e5e7eb;">
          <h2 style="color: #e5a00d; margin: 0 0 8px 0; font-size: 22px;">
            {{{MEDIA_TITLE}}}{{{MEDIA_YEAR}}}
          </h2>
          <p style="color: #6b7280; margin: 0 0 12px 0; font-size: 14px;">
            {{{MEDIA_TYPE}}} • {{{MEDIA_GENRES}}}
          </p>
          <p style="color: #374151; font-size: 14px; line-height: 1.5; margin: 0;">
            {{{MEDIA_OVERVIEW}}}
          </p>
          <p style="color: #6b7280; font-size: 14px; margin: 16px 0 0 0;">
            {{{MEDIA_DETAILS}}}
          </p>
        </div>

        <!-- CTA Button -->
        <div style="text-align: center; margin-bottom: 24px;">
          <a href="{{{PLEX_URL}}}" style="display: inline-block; background: linear-gradient(135deg, #e5a00d 0%, #cc8400 100%); color: #000; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 16px;">
            Watch Now on Plex
          </a>
        </div>

        <p style="color: #6b7280; font-size: 14px; text-align: center; margin: 0;">
          Enjoy your viewing! 🍿
        </p>
      </div>

      <!-- Footer -->
      <div style="padding: 20px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #6b7280; font-size: 12px; margin: 0;">
          Sent from <a href="{{{APP_URL}}}" style="color: #e5a00d; text-decoration: none;">Plex Request App</a>
        </p>
      </div>

          </div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
  }

  /**
   * Build HTML for Request Acknowledgment email
   * Cinematic design with hero header and dramatic gradients
   * Note: ClearLogo removed since email clients don't support JS fallbacks for broken images
   */
  private buildRequestAckHtml(): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
</head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;" bgcolor="#f3f4f6">
    <tr>
      <td align="center" style="padding: 24px 12px;">
        <div style="max-width: 600px; margin: 0 auto;">
          <div style="background-color: #ffffff; overflow: hidden;">

      <!-- Hero Header with Background Image -->
      <!--[if mso]>
      <v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:600px;height:220px;">
        <v:fill type="frame" src="{{{MEDIA_BACKGROUND}}}" color="#ffffff" />
        <v:textbox inset="0,0,0,0">
      <![endif]-->
      <div style="background-image: url('{{{MEDIA_BACKGROUND}}}'); background-size: cover; background-position: center top; background-color: #ffffff; min-height: 220px; position: relative;">
        <!-- Gradient Overlay for text readability -->
        <div style="background: linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.22) 30%, rgba(0,0,0,0.45) 70%, rgba(255,255,255,1) 100%); min-height: 220px; padding: 40px 20px; display: flex; align-items: center; justify-content: center;">

          <!-- Title centered in hero -->
          <div style="text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 32px; font-weight: 700; text-shadow: 0 2px 4px rgba(0,0,0,0.9), 0 4px 12px rgba(0,0,0,0.7); line-height: 1.3;">
              {{{MEDIA_TITLE}}}
            </h1>
          </div>

        </div>
      </div>
      <!--[if mso]>
        </v:textbox>
      </v:rect>
      <![endif]-->

      <!-- Content Section -->
      <div style="padding: 32px 24px; background-color: #ffffff;">

        <!-- Greeting -->
        <p style="color: #111827; font-size: 18px; margin: 0 0 16px 0; font-weight: 500;">
          Hi {{{TO_NAME}}},
        </p>

        <p style="color: #374151; font-size: 15px; line-height: 1.6; margin: 0 0 24px 0;">
          We've received your request and will process it soon. You'll be notified when this {{{MEDIA_TYPE_LOWER}}} becomes available on Plex.
        </p>

        <!-- Overview Card -->
        <div style="background: linear-gradient(135deg, #ffffff 0%, #f8fafc 100%); border-radius: 12px; padding: 24px; margin-bottom: 24px; border: 1px solid #e5e7eb; border-left: 4px solid #e5a00d;">
          <h3 style="color: #e5a00d; margin: 0 0 12px 0; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px;">
            About this {{{MEDIA_TYPE}}}
          </h3>
          <p style="color: #374151; font-size: 14px; line-height: 1.7; margin: 0 0 16px 0;">
            {{{MEDIA_OVERVIEW}}}
          </p>
          <p style="color: #6b7280; font-size: 13px; margin: 0 0 8px 0;">
            <span style="color: #e5a00d; font-weight: 600;">Year:</span> {{{MEDIA_YEAR}}} &nbsp;&bull;&nbsp; <span style="color: #e5a00d; font-weight: 600;">Runtime:</span> {{{MEDIA_RUNTIME}}}
          </p>
          <p style="color: #6b7280; font-size: 13px; margin: 0;">
            <span style="color: #e5a00d; font-weight: 600;">Genres:</span> {{{MEDIA_GENRES}}}
          </p>
        </div>

        <!-- What's Next Section -->
        <div style="background-color: #f8fafc; border-radius: 12px; padding: 20px; margin-bottom: 24px; text-align: center; border: 1px solid #e5e7eb;">
          <p style="color: #6b7280; font-size: 13px; margin: 0 0 8px 0; text-transform: uppercase; letter-spacing: 1px;">
            What happens next?
          </p>
          <p style="color: #374151; font-size: 14px; margin: 0; line-height: 1.6;">
            We'll search for this title and add it to Plex.<br>You'll receive an email when it's ready to watch.
          </p>
        </div>

        <!-- CTA Button -->
        <div style="text-align: center; margin-bottom: 16px;">
          <a href="{{{APP_URL}}}" style="display: inline-block; background: linear-gradient(135deg, #e5a00d 0%, #cc8400 100%); color: #000000; padding: 14px 32px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">
            View Your Requests
          </a>
        </div>

      </div>

      <!-- Footer -->
      <div style="padding: 24px; text-align: center; background: linear-gradient(180deg, #ffffff 0%, #f3f4f6 100%); border-top: 1px solid #e5e7eb;">
        <p style="color: #6b7280; font-size: 12px; margin: 0 0 8px 0;">
          Request ID: {{{REQUEST_ID}}}
        </p>
        <p style="color: #9ca3af; font-size: 11px; margin: 0;">
          Sent from <a href="{{{APP_URL}}}" style="color: #e5a00d; text-decoration: none;">{{{SERVER_NAME}}}</a>
        </p>
      </div>

          </div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
  }

  /**
   * Build HTML for Admin New Request email
   */
  private buildAdminRequestHtml(): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;" bgcolor="#f3f4f6">
    <tr>
      <td align="center" style="padding: 24px 12px;">
        <div style="max-width: 600px; margin: 0 auto;">
          <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);">

      <!-- Header -->
      <div style="background: linear-gradient(135deg, #9b59b6 0%, #8e44ad 100%); padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 600;">
          {{{MEDIA_EMOJI}}} New {{{MEDIA_TYPE}}} Request
        </h1>
      </div>

      <!-- Content -->
      <div style="padding: 32px;">
        <p style="color: #111827; font-size: 18px; margin: 0 0 16px 0;">
          Hi {{{ADMIN_NAME}}},
        </p>

        <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 24px 0;">
          A new request has been submitted and needs your attention.
        </p>

        <!-- Requester Info -->
        <div style="background-color: #f8fafc; border-radius: 8px; padding: 16px; margin-bottom: 16px; border: 1px solid #e5e7eb;">
          <p style="color: #6b7280; margin: 0 0 4px 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">
            Requested by
          </p>
          <p style="color: #111827; margin: 0; font-size: 16px;">
            {{{REQUESTER_NAME}}} ({{{REQUESTER_EMAIL}}})
          </p>
        </div>

        <!-- Media Card -->
        <div style="background-color: #f8fafc; border-radius: 8px; padding: 20px; margin-bottom: 24px; border: 1px solid #e5e7eb;">
          <h2 style="color: #9b59b6; margin: 0 0 8px 0; font-size: 22px;">
            {{{MEDIA_TITLE}}}{{{MEDIA_YEAR}}}
          </h2>
          <p style="color: #6b7280; margin: 0 0 12px 0; font-size: 14px;">
            {{{MEDIA_TYPE}}} • {{{MEDIA_GENRES}}}
          </p>
          <p style="color: #374151; font-size: 14px; line-height: 1.5; margin: 0;">
            {{{MEDIA_OVERVIEW}}}
          </p>
          <p style="color: #6b7280; font-size: 14px; margin: 16px 0 0 0;">
            {{{MEDIA_DETAILS}}}
          </p>
        </div>

        <!-- CTA Button -->
        <div style="text-align: center;">
          <a href="{{{APP_URL}}}" style="display: inline-block; background: linear-gradient(135deg, #9b59b6 0%, #8e44ad 100%); color: #ffffff; padding: 14px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 16px;">
            Review Request
          </a>
        </div>
      </div>

      <!-- Footer -->
      <div style="padding: 20px; text-align: center; border-top: 1px solid #e5e7eb;">
        <p style="color: #6b7280; font-size: 12px; margin: 0;">
          Request ID: {{{REQUEST_ID}}}
        </p>
      </div>

          </div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
  }

  /**
   * Create or update a template in Resend
   * Always deletes and recreates to ensure clean state (Resend update can cause content duplication)
   */
  private async createOrUpdateTemplate(definition: TemplateDefinition): Promise<TemplateResult> {
    try {
      const client = await this.getClient();

      // First, try to find existing template by name
      const existingId = await this.findTemplateByName(definition.name);

      if (existingId) {
        // Always delete and recreate - Resend's update API can cause content duplication
        logger.info(`Deleting existing template for clean recreation: ${definition.name} (${existingId})`);

        // Wait to respect rate limit (2 req/sec) before delete
        await this.delay(1000);

        // Delete the existing template
        const deleted = await this.deleteTemplate(existingId);
        if (!deleted) {
          return { success: false, error: `Failed to delete existing template for recreation` };
        }

        // Wait for Resend to process deletion and respect rate limit before create
        await this.delay(1000);

        // Fall through to create new template
      }

      // Create new template with explicit alias
      logger.info(`Creating new template: ${definition.name} (alias: ${definition.alias})`);

      // Must explicitly define variables when creating templates
      // Variables use {{{VARIABLE}}} syntax in HTML and must be declared here
      const { data, error } = await client.templates.create({
        name: definition.name,
        alias: definition.alias,
        subject: definition.subject,
        html: definition.html,
        variables: definition.variables,
      });

      if (error) {
        return { success: false, error: `Create failed: ${error.message}` };
      }

      const templateId = data?.id;
      if (!templateId) {
        return { success: false, error: 'No template ID returned' };
      }

      // Publish the template so it can be used
      logger.info(`Publishing template: ${definition.name} (${templateId})`);
      const publishResult = await client.templates.update(templateId, {
        // Updating with no changes publishes the template
      });

      if (publishResult.error) {
        logger.warn(`Template created but publish may have failed: ${publishResult.error.message}`);
      }

      return { success: true, alias: definition.alias, templateId };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error(`Template operation failed for ${definition.name}:`, error);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Find a template by name
   */
  private async findTemplateByName(name: string): Promise<string | null> {
    try {
      const client = await this.getClient();
      const { data, error } = await client.templates.list();

      if (error || !data?.data) {
        return null;
      }

      const template = data.data.find((t) => t.name === name);
      return template?.id || null;
    } catch (error) {
      logger.error(`Error finding template ${name}:`, error);
      return null;
    }
  }

  /**
   * Delete a template by ID
   */
  private async deleteTemplate(templateId: string): Promise<boolean> {
    try {
      const client = await this.getClient();
      const { error } = await client.templates.remove(templateId);

      if (error) {
        logger.error(`Failed to delete template ${templateId}:`, error);
        return false;
      }

      logger.info(`Deleted template: ${templateId}`);
      return true;
    } catch (error) {
      logger.error(`Error deleting template ${templateId}:`, error);
      return false;
    }
  }

  /**
   * Helper to add delay between API calls
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Sync all templates to Resend
   * Creates or updates all three template types
   * Sequential with delays to respect Resend's rate limit (2 req/sec)
   */
  public async syncAllTemplates(): Promise<SyncResult> {
    const errors: string[] = [];

    logger.info('Starting template sync to Resend...');

    // Create/update templates SEQUENTIALLY to respect rate limit (2 req/sec)
    // Each createOrUpdateTemplate makes 1-3 API calls, so we add 1 second delay between them
    const mediaAvailable = await this.createOrUpdateTemplate(this.getMediaAvailableTemplate());
    await this.delay(1000); // Wait 1 second

    const requestAck = await this.createOrUpdateTemplate(this.getRequestAckTemplate());
    await this.delay(1000); // Wait 1 second

    const adminRequest = await this.createOrUpdateTemplate(this.getAdminRequestTemplate());

    // Save template aliases to settings (aliases are used when sending emails)
    if (mediaAvailable.success && mediaAvailable.alias) {
      await settingsService.updateSetting('resend_template_media_available', mediaAvailable.alias);
      logger.info(`Saved media available template alias: ${mediaAvailable.alias}`);
    } else if (mediaAvailable.error) {
      errors.push(`Media Available: ${mediaAvailable.error}`);
    }

    if (requestAck.success && requestAck.alias) {
      await settingsService.updateSetting('resend_template_request_acknowledgment', requestAck.alias);
      logger.info(`Saved request ack template alias: ${requestAck.alias}`);
    } else if (requestAck.error) {
      errors.push(`Request Acknowledgment: ${requestAck.error}`);
    }

    if (adminRequest.success && adminRequest.alias) {
      await settingsService.updateSetting('resend_template_admin_new_request', adminRequest.alias);
      logger.info(`Saved admin request template alias: ${adminRequest.alias}`);
    } else if (adminRequest.error) {
      errors.push(`Admin Request: ${adminRequest.error}`);
    }

    const allSuccess = mediaAvailable.success && requestAck.success && adminRequest.success;

    logger.info(`Template sync complete. Success: ${allSuccess}, Errors: ${errors.length}`);

    return {
      success: allSuccess,
      templates: {
        mediaAvailable,
        requestAck,
        adminRequest,
      },
      errors,
    };
  }

  /**
   * Get current template aliases from settings
   * These aliases are used when sending emails via Resend's template API
   */
  public async getTemplateAliases(): Promise<{
    mediaAvailable: string | null;
    requestAck: string | null;
    adminRequest: string | null;
  }> {
    const [mediaAvailable, requestAck, adminRequest] = await Promise.all([
      settingsService.getSetting('resend_template_media_available'),
      settingsService.getSetting('resend_template_request_acknowledgment'),
      settingsService.getSetting('resend_template_admin_new_request'),
    ]);

    return {
      mediaAvailable: mediaAvailable?.value || null,
      requestAck: requestAck?.value || null,
      adminRequest: adminRequest?.value || null,
    };
  }

  /**
   * Check if all templates are configured
   */
  public async areTemplatesConfigured(): Promise<boolean> {
    const aliases = await this.getTemplateAliases();
    return !!(aliases.mediaAvailable && aliases.requestAck && aliases.adminRequest);
  }

  /**
   * Convert app variable names to Resend template format
   * Maps camelCase variables to UPPER_SNAKE_CASE
   */
  public mapVariablesToResendFormat(
    variables: Record<string, string | number | undefined>
  ): Record<string, string | number> {
    const mapping: Record<string, string> = {
      mediaTitle: 'MEDIA_TITLE',
      mediaType: 'MEDIA_TYPE',
      mediaTypeLower: 'MEDIA_TYPE_LOWER',
      mediaYear: 'MEDIA_YEAR',
      mediaEmoji: 'MEDIA_EMOJI',
      mediaDetails: 'MEDIA_DETAILS',
      mediaPoster: 'MEDIA_POSTER',
      mediaOverview: 'MEDIA_OVERVIEW',
      mediaGenres: 'MEDIA_GENRES',
      mediaRating: 'MEDIA_RATING',
      mediaBackground: 'MEDIA_BACKGROUND',
      mediaClearLogo: 'MEDIA_CLEAR_LOGO',
      mediaRuntime: 'MEDIA_RUNTIME',
      toName: 'TO_NAME',
      requesterName: 'REQUESTER_NAME',
      requesterEmail: 'REQUESTER_EMAIL',
      adminName: 'ADMIN_NAME',
      plexUrl: 'PLEX_URL',
      appUrl: 'APP_URL',
      requestId: 'REQUEST_ID',
      serverName: 'SERVER_NAME',
    };

    const result: Record<string, string | number> = {};

    for (const [key, value] of Object.entries(variables)) {
      const resendKey = mapping[key] || key.toUpperCase().replace(/([A-Z])/g, '_$1').replace(/^_/, '');
      if (value !== undefined && value !== null) {
        result[resendKey] = value;
      }
    }

    return result;
  }
}

// Export singleton instance
const resendTemplateService = ResendTemplateService.getInstance();
export default resendTemplateService;
export { ResendTemplateService };
