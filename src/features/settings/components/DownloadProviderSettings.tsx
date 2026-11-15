import React from 'react';
import { Link } from 'react-router-dom';
import { Download } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { Setting } from '../../../shared/types/settings';
import { DOWNLOAD_PROVIDER_KEYS, readDownloadProviders } from '../utils/downloadProviders';
import { sectionPath } from '../config/categories';

/** The badge a download client card shows in its header. */
export const UsedForBadge: React.FC<{ label: string | null }> = ({ label }) => (
  label ? (
    <span className="px-2 py-1 rounded text-xs font-medium bg-plex-orange/15 text-plex-orange border border-plex-orange/40">
      Used for {label}
    </span>
  ) : (
    <span className="px-2 py-1 rounded text-xs font-medium bg-gray-800 text-gray-400 border border-gray-600">
      Not used
    </span>
  )
);

UsedForBadge.displayName = 'UsedForBadge';

const selectClass =
  'w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-md text-white ' +
  'focus:border-plex-orange focus:ring-1 focus:ring-plex-orange focus:outline-none ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

interface DownloadProviderSettingsProps {
  settings: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  /** False in the setup wizard, where a link would leave the wizard. */
  showReleaseRulesLink?: boolean;
}

/**
 * "Download with": one choice per media type (PLX-220). Whatever is picked
 * here handles approved requests; the cards below it hold each client's
 * connection settings.
 */
export const DownloadProviderSettings: React.FC<DownloadProviderSettingsProps> = ({
  settings,
  formData,
  onSettingChange,
  loading,
  showReleaseRulesLink = true,
}) => {
  const providers = readDownloadProviders(settings, formData);

  return (
    <SettingsSection
      id="download-with"
      title="Download with"
      icon={<Download className="h-6 w-6 text-plex-orange" />}
      description="Choose what downloads approved requests. With Radarr or Sonarr, requests wait for an admin to approve them unless the requester is auto-approved (Users page). Admins are always auto-approved."
      loading={loading}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <label htmlFor="download-provider-movies" className="block text-sm font-medium text-white">Movies</label>
          <select
            id="download-provider-movies"
            value={providers.movies}
            onChange={e => onSettingChange(DOWNLOAD_PROVIDER_KEYS.movies, e.target.value)}
            disabled={loading}
            className={selectClass}
          >
            <option value="radarr">Radarr</option>
            <option value="putio">put.io (search with Jackett)</option>
            <option value="none">Off</option>
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor="download-provider-tv" className="block text-sm font-medium text-white">TV</label>
          <select
            id="download-provider-tv"
            value={providers.tv}
            onChange={e => onSettingChange(DOWNLOAD_PROVIDER_KEYS.tv, e.target.value)}
            disabled={loading}
            className={selectClass}
          >
            <option value="sonarr">Sonarr</option>
            <option value="putio">put.io (search with Jackett)</option>
            <option value="none">Off</option>
          </select>
        </div>
      </div>
      <p className="text-xs text-gray-400">
        Radarr and Sonarr pick releases themselves, using the quality profile set on their card below (it appears once Test connection succeeds). With put.io, Drovie searches Jackett and ranks the results by your{' '}
        {showReleaseRulesLink
          ? <Link to={sectionPath('downloads', 'release_rules')} className="text-plex-orange hover:underline">Release rules</Link>
          : 'Release rules (Settings › Downloads)'}
        , then either an admin picks one or, with auto-pick on, the top-scoring release is sent automatically. Off keeps requests but downloads nothing.
      </p>
    </SettingsSection>
  );
};

DownloadProviderSettings.displayName = 'DownloadProviderSettings';
