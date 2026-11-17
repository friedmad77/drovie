import React from 'react';
import { Link } from 'react-router-dom';
import { Setting, JackettStatus, AvailabilityStatus } from '../../../shared/types/settings';
import { SectionId, getSectionById } from '../config/categories';

// Import all settings components
import { SectionManagementSettings } from './SectionManagementSettings';
import { UISettings } from './UISettings';
import { CuratedListsSettingsWithHeader } from './CuratedListsSettingsWithHeader';
import { ExternalServiceSettings } from './ExternalServiceSettings';
import { PlexConnectionSettings, PlexRequestChecks } from './PlexSettings';
import { BackgroundJobsSettings } from './BackgroundJobsSettings';
import { ServerSettings, RequestsSettings } from './GeneralSettings';
import { WebhookSettings } from './WebhookSettings';
import { PlexSyncSettings } from './PlexSyncSettings';
import { JackettSettings } from './JackettSettings';
import { StorageGuide } from './StorageGuide';
import { TorrentScoringSettings } from './TorrentScoringSettings';
import { DatabaseSettings } from './DatabaseSettings';
import { DownloadClientsSettings } from './DownloadClientsSettings';
import { DownloadProviderSettings } from './DownloadProviderSettings';
import { DownloadProviders, readDownloadProviders } from '../utils/downloadProviders';
import { PutioOnly } from './PutioOnly';
import { NotificationEventsSettings } from './NotificationEventsSettings';
import { PushNotificationSettings } from './PushNotificationSettings';
import { NotificationTemplates } from './NotificationTemplates';
import { NewsletterSettings } from './NewsletterSettings';
import { StreamingSettings } from './StreamingSettings';
import { StatusSettings } from './StatusSettings';
import { UpdatesSettings } from './UpdatesSettings';

interface SettingsSectionRendererProps {
  sectionId: SectionId;
  settings: Setting[];
  formData: { [key: string]: string };
  onSettingChange: (key: string, value: string) => void;
  // Optional props for specific sections
  jackettStatus?: JackettStatus | null;
  availabilityStatus?: AvailabilityStatus | null;
  onTestJackett?: () => Promise<void>;
  /** "Download with" from all settings; `settings` holds only this section's. */
  downloadProviders?: DownloadProviders;
  onTestPlex?: () => Promise<void>;
  onTestEmail?: (email: string) => Promise<void>;
  onTestSmtpEmail?: (email: string) => Promise<void>;
  onTestResendEmail?: (email: string, templates?: string[]) => Promise<void>;
  onClearCache?: () => Promise<void>;
  // Mobile drawer navigation
  onNavigateToBlockedMovies?: () => void;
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
  availabilityStatus,
  onTestJackett,
  downloadProviders,
  onTestPlex,
  onTestEmail,
  onTestSmtpEmail,
  onTestResendEmail,
  onClearCache,
  onNavigateToBlockedMovies
}) => {
  if ((!settings || settings.length === 0) && !getSectionById(sectionId)?.alwaysRender) {
    return null;
  }

  switch (sectionId) {
    // General
    case 'server':
      return <ServerSettings settings={settings} formData={formData} onSettingChange={onSettingChange} />;

    case 'requests':
      return <RequestsSettings settings={settings} formData={formData} onSettingChange={onSettingChange} />;

    // Connections
    case 'plex':
      return (
        <div className="space-y-6">
          <PlexConnectionSettings
            settings={settings}
            onSettingChange={onSettingChange}
            availabilityStatus={availabilityStatus || null}
            onTestConnection={onTestPlex}
            formData={formData}
          />
          <PlexSyncSettings formData={formData} onSettingChange={onSettingChange} />
          <PlexRequestChecks
            settings={settings}
            formData={formData}
            onSettingChange={onSettingChange}
            availabilityStatus={availabilityStatus || null}
          />
          <div id="plex-instant-updates">
            <WebhookSettings settings={settings} onSettingChange={onSettingChange} formData={formData} />
          </div>
        </div>
      );

    case 'metadata':
      return (
        <ExternalServiceSettings
          settings={settings}
          onSettingChange={onSettingChange}
          serviceType="tmdb"
          formData={formData}
        />
      );

    // Downloads
    case 'indexer':
      return (
        <PutioOnly providers={downloadProviders ?? readDownloadProviders(settings, formData)}>
          <JackettSettings
            settings={settings}
            onSettingChange={onSettingChange}
            jackettStatus={jackettStatus || null}
            onTestConnection={onTestJackett}
            formData={formData}
          />
        </PutioOnly>
      );

    case 'release_rules':
      return (
        <PutioOnly providers={downloadProviders ?? readDownloadProviders(settings, formData)}>
          <TorrentScoringSettings
            settings={settings}
            onSettingChange={onSettingChange}
            formData={formData}
          />
        </PutioOnly>
      );

    case 'source_checks':
      return (
        <PutioOnly providers={downloadProviders ?? readDownloadProviders(settings, formData)}>
          <DatabaseSettings
            settings={settings}
            onSettingChange={onSettingChange}
            sectionType="movie_availability"
            formData={formData}
          />
        </PutioOnly>
      );

    case 'download_client':
      return (
        <div className="space-y-6">
          <DownloadProviderSettings
            settings={settings.filter(s => s.category === 'download_provider')}
            onSettingChange={onSettingChange}
            formData={formData}
          />
          <DownloadClientsSettings
            settings={settings.filter(s => s.category === 'arr_config' || s.category === 'putio_config')}
            onSettingChange={onSettingChange}
            formData={formData}
            providers={readDownloadProviders(settings, formData)}
          />
        </div>
      );

    // Discover
    case 'shelves':
      return (
        <SectionManagementSettings
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'collections':
      return (
        <CuratedListsSettingsWithHeader
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    case 'content_filters':
      return (
        <UISettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="content_filtering"
          formData={formData}
          onNavigateToBlockedMovies={onNavigateToBlockedMovies}
        />
      );

    case 'playback':
      return (
        <StreamingSettings
          settings={settings}
          onSettingChange={onSettingChange}
          formData={formData}
        />
      );

    // Notifications
    case 'events':
      return <NotificationEventsSettings formData={formData} onSettingChange={onSettingChange} />;

    case 'email':
      return (
        <ExternalServiceSettings
          settings={settings}
          onSettingChange={onSettingChange}
          serviceType="email_config"
          onTestEmail={onTestEmail}
          onTestSmtpEmail={onTestSmtpEmail}
          onTestResendEmail={onTestResendEmail}
          formData={formData}
        />
      );

    case 'push':
      return <PushNotificationSettings settings={formData} onSettingChange={onSettingChange} />;

    case 'templates':
      return (
        <NotificationTemplates
          settings={formData}
          onSettingChange={onSettingChange}
          emailProvider={(formData.email_provider as 'smtp' | 'resend') || 'smtp'}
        />
      );

    case 'newsletter':
      return <NewsletterSettings settings={formData} onSettingChange={onSettingChange} />;

    // System
    case 'status':
      return <StatusSettings />;

    case 'background_jobs':
      return <BackgroundJobsSettings formData={formData} onSettingChange={onSettingChange} />;

    case 'updates':
      return <UpdatesSettings formData={formData} onSettingChange={onSettingChange} />;

    case 'storage':
      return (
        <div className="space-y-6">
          <Link
            to="/storage"
            className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 px-4 py-3 transition-colors"
          >
            <span className="text-sm text-gray-300">Library sizes, free space and deletion scores are on the Storage page.</span>
            <span className="text-sm font-medium text-plex-orange shrink-0">Open Storage →</span>
          </Link>
          <StorageGuide settings={settings} formData={formData} />
          <DatabaseSettings
            settings={settings.filter(s => s.category === 'nas_config')}
            onSettingChange={onSettingChange}
            sectionType="nas"
            formData={formData}
          />
          <DatabaseSettings
            settings={settings.filter(s => s.category !== 'nas_config')}
            onSettingChange={onSettingChange}
            sectionType="storage"
            formData={formData}
          />
        </div>
      );

    case 'cache':
      return (
        <DatabaseSettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="cache"
          onClearCache={onClearCache}
          formData={formData}
        />
      );

    case 'audit_log':
      return (
        <UISettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="security"
          formData={formData}
        />
      );

    case 'advanced':
      if (!settings || settings.length === 0) {
        return (
          <div className="bg-yellow-900/20 border border-yellow-700/30 rounded-lg p-4">
            <p className="text-yellow-200 text-sm">
              Sentry settings appear here once the backend has run its database migrations. Restart the backend to apply them.
            </p>
          </div>
        );
      }
      return (
        <UISettings
          settings={settings}
          onSettingChange={onSettingChange}
          sectionType="monitoring"
          formData={formData}
        />
      );

    default:
      console.warn(`Unknown section ID: ${sectionId}`);
      return null;
  }
};
