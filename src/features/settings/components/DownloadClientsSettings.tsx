import React from 'react';
import { Server } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { Setting } from '../../../shared/types/settings';
import { ArrServerSettings } from './ArrSettings';
import { PutioSettings } from './PutioSettings';
import { isDownloaderSetting } from '../utils/drovieDownloader';
import { DrovieDownloaderSettings } from './DrovieDownloaderSettings';
import { DownloadProviders, usedForLabel } from '../utils/downloadProviders';

interface DownloadClientsSettingsProps {
  /** All settings; each card takes its own. */
  settings: Setting[];
  formData?: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  error?: string | null;
  success?: string | null;
  providers?: DownloadProviders;
}

/**
 * Radarr, Sonarr, put.io and Drovie Downloader as cards of the same design. Which one
 * handles movies and which handles TV is chosen under "Download with"
 * above; each card says what it is used for.
 */
export const DownloadClientsSettings: React.FC<DownloadClientsSettingsProps> = ({
  settings,
  formData = {},
  onSettingChange,
  loading,
  error,
  success,
  providers,
}) => {
  const putioUsedFor = usedForLabel(providers?.movies === 'putio', providers?.tv === 'putio');
  const putioSettings = settings.filter(s => s.category === 'putio_config');
  return (
  <SettingsSection
    id="download-clients"
    title="Download clients"
    icon={<Server className="h-6 w-6 text-plex-orange" />}
    description="Connect the clients you want to use. Only the ones picked under Download with are used, and you can set up the others ahead of time."
    error={error}
    success={success}
    loading={loading}
  >
    <div className="space-y-6">
      <ArrServerSettings
        app="radarr"
        settings={settings.filter(s => s.key.startsWith('radarr_'))}
        formData={formData}
        onSettingChange={onSettingChange}
        loading={loading}
        usedFor={usedForLabel(providers?.movies === 'radarr', false)}
      />
      <ArrServerSettings
        app="sonarr"
        settings={settings.filter(s => s.key.startsWith('sonarr_'))}
        formData={formData}
        onSettingChange={onSettingChange}
        loading={loading}
        usedFor={usedForLabel(false, providers?.tv === 'sonarr')}
      />
      <PutioSettings
        settings={putioSettings.filter(s => !isDownloaderSetting(s.key))}
        formData={formData}
        onSettingChange={onSettingChange}
        loading={loading}
        usedFor={putioUsedFor}
      />
      <DrovieDownloaderSettings
        settings={putioSettings.filter(s => isDownloaderSetting(s.key))}
        formData={formData}
        onSettingChange={onSettingChange}
        loading={loading}
        usedFor={putioUsedFor}
      />
    </div>
  </SettingsSection>
  );
};

DownloadClientsSettings.displayName = 'DownloadClientsSettings';
