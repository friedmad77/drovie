import React from 'react';
import { Setting, JackettStatus, PutioStatus, AvailabilityStatus } from '../../../shared/types/settings';
import { SectionId } from '../config/categories';

// Import all settings components
import { SectionManagementSettings } from './SectionManagementSettings';
import { UISettings } from './UISettings';
import { CuratedListsSettingsWithHeader } from './CuratedListsSettingsWithHeader';
import { ExternalServiceSettings } from './ExternalServiceSettings';
import { PlexSettings } from './PlexSettings';
import { WebhookSettings } from './WebhookSettings';
import { PlexSyncSettings } from './PlexSyncSettings';
import { JackettSettings } from './JackettSettings';
import { TorrentScoringSettings } from './TorrentScoringSettings';
import { DatabaseSettings } from './DatabaseSettings';
import { PutioSettings } from './PutioSettings';
import { ProcessorStatusPanel } from './ProcessorStatusPanel';
import { PushNotificationSettings } from './PushNotificationSettings';
import { NotificationTemplates } from './NotificationTemplates';
import { LoginSecuritySettings } from './LoginSecuritySettings';
import { NewsletterSettings } from './NewsletterSettings';
import { StreamingSettings } from './StreamingSettings';

interface SettingsSectionRendererProps {
  sectionId: SectionId;
  settings: Setting[];
  formData: { [key: string]: string };
  onSettingChange: (key: string, value: string) => void;
  // Optional props for specific sections
  jackettStatus?: JackettStatus | null;
  putioStatus?: PutioStatus | null;
  availabilityStatus?: AvailabilityStatus | null;
  onTestJackett?: () => Promise<void>;
  onTestPutio?: () => Promise<void>;
  onTestPlex?: () => Promise<void>;
  onTestEmail?: (email: string) => Promise<void>;
  onTestSmtpEmail?: (email: string) => Promise<void>;
  onTestResendEmail?: (email: string, templates?: string[]) => Promise<void>;
  onClearCache?: () => Promise<void>;
  onRefreshPutioStatus?: () => Promise<void>;
  onPlexSyncStatusUpdate?: (message: string) => void;
  // Mobile drawer navigation
  onNavigateToBlockedMovies?: () => void;
  // Save functionality
  onSave?: () => Promise<void>;
  saving?: boolean;
}

/**
 * Renders the appropriate settings component for a given section ID
 */
export const SettingsSectionRenderer: React.FC<SettingsSectionRendererProps> = ({
  sectionId,
  settings,
  formData,
  onSettingChange,
  jackettStatus,
  putioStatus,
  availabilityStatus,
  onTestJackett,
  onTestPutio,
  onTestPlex,
  onTestEmail,
  onTestSmtpEmail,
  onTestResendEmail,
  onClearCache,
  onRefreshPutioStatus,
  onPlexSyncStatusUpdate,
  onNavigateToBlockedMovies,
  onSave,
  saving
}) => {
  // Don't render if no settings (except for sections that can render with empty settings)
  const sectionsWithEmptyStateRender = ['plex_sync', 'push_notifications', 'notification_templates', 'login_security', 'cache_management', 'monitoring'];
  if ((!settings || settings.length === 0) && !sectionsWithEmptyStateRender.includes(sectionId)) {
    return null;
  }

  switch (sectionId) {
    case 'homepage_management':
      return (
        <SectionManagementSettings
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'feature_flags':
      return (
        <UISettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="feature_flags"
          formData={formData}
        />
      );

    case 'curated_lists':
      return (
        <CuratedListsSettingsWithHeader
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'content_filtering':
      return (
        <UISettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="content_filtering"
          formData={formData}
          onNavigateToBlockedMovies={onNavigateToBlockedMovies}
        />
      );

    case 'in_app_streaming':
      return (
        <StreamingSettings
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'plex_server':
      return (
        <>
          <PlexSettings
            settings={settings}
            onSettingChange={onSettingChange}
            availabilityStatus={availabilityStatus || null}
            onTestConnection={onTestPlex}
            formData={formData}
          />
          <div className="mt-6">
            <WebhookSettings
              settings={settings}
              onSettingChange={onSettingChange}
              formData={formData}
            />
          </div>
        </>
      );

    case 'plex_sync':
      return (
        <div id="section-plex-sync">
          <PlexSyncSettings
            onStatusUpdate={onPlexSyncStatusUpdate}
          />
        </div>
      );

    case 'jackett':
      return (
        <JackettSettings
          settings={settings}
          onSettingChange={onSettingChange}
          jackettStatus={jackettStatus || null}
          onTestConnection={onTestJackett}
          formData={formData}
        />
      );

    case 'putio':
      return (
        <>
          <PutioSettings
            settings={settings}
            onSettingChange={onSettingChange}
            putioStatus={putioStatus || null}
            onTestConnection={onTestPutio}
            onRefreshStatus={onRefreshPutioStatus}
            formData={formData}
          />
          <div className="mt-6">
            <ProcessorStatusPanel />
          </div>
        </>
      );

    case 'external_apis':
      return (
        <ExternalServiceSettings
          settings={settings}
          onSettingChange={onSettingChange}
          serviceType="tmdb"
          formData={formData}
        />
      );

    case 'torrent_scoring':
      return (
        <TorrentScoringSettings
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'torrent_availability':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="movie_availability"
          formData={formData}
        />
      );

    case 'cache_management':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="cache"
          onClearCache={onClearCache}
          formData={formData}
        />
      );

    case 'scheduler':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="scheduler"
          formData={formData}
        />
      );

    case 'email_notifications':
      return (
        <ExternalServiceSettings
          settings={settings}
          onSettingChange={onSettingChange}
          serviceType="email_config"
          onTestEmail={onTestEmail}
          onTestSmtpEmail={onTestSmtpEmail}
          onTestResendEmail={onTestResendEmail}
          formData={formData}
          onSave={onSave}
          saving={saving}
        />
      );

    case 'push_notifications':
      return (
        <div id="section-push">
          <PushNotificationSettings
            settings={formData}
            onSettingChange={onSettingChange}
          />
        </div>
      );

    case 'notification_templates':
      return (
        <div id="section-notification_templates">
          <NotificationTemplates
            settings={formData}
            onSettingChange={onSettingChange}
            emailProvider={(formData.email_provider as 'smtp' | 'resend') || 'smtp'}
          />
        </div>
      );

    case 'newsletter':
      return (
        <div id="section-newsletter">
          <NewsletterSettings
            settings={formData}
            onSettingChange={onSettingChange}
          />
        </div>
      );

    case 'security_audit':
      return (
        <div id="section-security">
          <UISettings
            settings={settings}
            onSettingChange={onSettingChange}
            sectionType="security"
            formData={formData}
          />
        </div>
      );

    case 'login_security':
      return (
        <div id="section-login_security">
          <LoginSecuritySettings
            settings={settings}
            onSettingChange={onSettingChange}
            formData={formData}
          />
        </div>
      );

    case 'monitoring':
      if (!settings || settings.length === 0) {
        return (
          <div id="section-monitoring" className="space-y-4">
            <div className="bg-yellow-900/20 border border-yellow-700/30 rounded-lg p-4">
              <p className="text-yellow-200 text-sm">
                Sentry monitoring settings will appear here after the database migration runs.
                Restart the backend server to apply the migration.
              </p>
            </div>
          </div>
        );
      }
      return (
        <div id="section-monitoring">
          <UISettings
            settings={settings}
            onSettingChange={onSettingChange}
            sectionType="monitoring"
            formData={formData}
          />
        </div>
      );

    case 'storage_management':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="storage"
          formData={formData}
        />
      );

    case 'nas_config':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="nas"
          formData={formData}
        />
      );

    case 'cache_config':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="cache"
          onClearCache={onClearCache}
          formData={formData}
        />
      );

    default:
      console.warn(`Unknown section ID: ${sectionId}`);
      return null;
  }
};
