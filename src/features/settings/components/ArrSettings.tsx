import React, { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../../shared/utils/apiClient';
import { SettingFieldList } from './SettingFieldList';
import { ArrApp, ArrTestResult, Setting } from '../../../shared/types/settings';
import { DownloadClientCard, ClientConnection } from './DownloadClientCard';

const APP_NAMES: Record<ArrApp, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };
const APP_LINKS: Record<ArrApp, { href: string; label: string }> = {
  radarr: { href: 'https://radarr.video', label: 'Get Radarr' },
  sonarr: { href: 'https://sonarr.tv', label: 'Get Sonarr' },
};

const SUMMARIES: Record<ArrApp, string> = {
  radarr: 'Downloads movies. Drovie adds each approved movie to Radarr, which finds and downloads a release.',
  sonarr: 'Downloads TV. Drovie adds each approved show to Sonarr, which finds and downloads the episodes.',
};

const MINIMUM_AVAILABILITY = [
  { value: 'announced', label: 'Announced' },
  { value: 'inCinemas', label: 'In cinemas' },
  { value: 'released', label: 'Released' },
];

const SERIES_TYPES = [
  { value: 'standard', label: 'Standard' },
  { value: 'daily', label: 'Daily' },
  { value: 'anime', label: 'Anime' },
];

const selectClass =
  'w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-md text-white ' +
  'focus:border-plex-orange focus:ring-1 focus:ring-plex-orange focus:outline-none ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

function formatFreeSpace(bytes?: number): string {
  if (typeof bytes !== 'number' || bytes <= 0) return '';
  const tb = bytes / 1024 ** 4;
  return tb >= 1 ? `${tb.toFixed(1)} TB free` : `${Math.round(bytes / 1024 ** 3)} GB free`;
}

type ConnectionState =
  | { status: 'idle' }
  | { status: 'testing' }
  | { status: 'connected'; result: ArrTestResult }
  | { status: 'failed'; message: string };

interface ArrServerSettingsProps {
  app: ArrApp;
  settings: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  usedFor: string | null;
}

/**
 * One Radarr or Sonarr server: address and API key, a Test button, and the
 * defaults Drovie uses when it adds a title. The pickers fill from the
 * server itself, so they appear once a test succeeds; a saved connection is
 * tested quietly when the page opens.
 */
export const ArrServerSettings: React.FC<ArrServerSettingsProps> = ({ app, settings, formData, onSettingChange, loading, usedFor }) => {
  const name = APP_NAMES[app];
  const key = (suffix: string) => `${app}_${suffix}`;
  const value = (suffix: string): string => {
    const k = key(suffix);
    if (formData[k] !== undefined) return formData[k];
    return settings.find(s => s.key === k)?.value ?? '';
  };

  const [connection, setConnection] = useState<ConnectionState>({ status: 'idle' });

  const test = useCallback(async (typed?: { url: string; apiKey: string }) => {
    setConnection({ status: 'testing' });
    try {
      const result = await apiClient.testArr(app, typed ?? {});
      setConnection({ status: 'connected', result });
    } catch (err) {
      setConnection({ status: 'failed', message: err instanceof Error ? err.message : `Couldn't connect to ${name}.` });
    }
  }, [app, name]);

  // Fill the pickers for a connection that's already saved. Once per mount:
  // later edits wait for the admin to press Test.
  const savedUrl = settings.find(s => s.key === key('url'))?.value?.trim();
  const savedKey = settings.find(s => s.key === key('api_key'))?.value?.trim();
  const autoTested = useRef(false);
  useEffect(() => {
    if (autoTested.current || !savedUrl || !savedKey) return;
    autoTested.current = true;
    void test();
  }, [savedUrl, savedKey, test]);

  const connectionSettings = [key('url'), key('api_key')]
    .map(k => settings.find(s => s.key === k))
    .filter((s): s is Setting => Boolean(s));

  const handleTest = () => {
    const url = value('url').trim();
    const apiKey = value('api_key').trim();
    if (!url || !apiKey) {
      setConnection({ status: 'failed', message: `Add the ${name} address and API key first.` });
      return;
    }
    void test({ url, apiKey });
  };

  const result = connection.status === 'connected' ? connection.result : null;
  const selectedTags = new Set(value('tags').split(',').map(t => t.trim()).filter(Boolean));
  const toggleTag = (id: number) => {
    const next = new Set(selectedTags);
    const idText = String(id);
    if (next.has(idText)) next.delete(idText); else next.add(idText);
    onSettingChange(key('tags'), [...next].join(','));
  };

  const profileId = value('quality_profile_id');
  const rootFolder = value('root_folder');
  const profileMissing = result && profileId && !result.qualityProfiles.some(p => String(p.id) === profileId);
  const folderMissing = result && rootFolder && !result.rootFolders.some(f => f.path === rootFolder);
  const animeEnabled = value('anime_enabled') !== 'false';
  const animeProfileId = value('anime_quality_profile_id');
  const animeRootFolder = value('anime_root_folder');
  const animeProfileMissing = result && animeProfileId && !result.qualityProfiles.some(p => String(p.id) === animeProfileId);
  const animeFolderMissing = result && animeRootFolder && !result.rootFolders.some(f => f.path === animeRootFolder);

  const cardConnection: ClientConnection =
    connection.status === 'connected'
      ? { status: 'connected', label: `${connection.result.appName} ${connection.result.version}` }
      : connection;

  return (
    <DownloadClientCard
      id={app}
      name={name}
      summary={SUMMARIES[app]}
      link={APP_LINKS[app]}
      usedFor={usedFor}
      connection={cardConnection}
      onTest={handleTest}
      disabled={loading}
      connectionFields={(
        <SettingFieldList
          settings={connectionSettings}
          formData={formData}
          onSettingChange={onSettingChange}
          disabled={loading}
        />
      )}
    >
      {result ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor={`${app}-quality-profile`} className="block text-sm font-medium text-white">Quality profile</label>
            <select
              id={`${app}-quality-profile`}
              value={profileId}
              onChange={e => onSettingChange(key('quality_profile_id'), e.target.value)}
              disabled={loading}
              className={selectClass}
            >
              <option value="">Choose a profile</option>
              {profileMissing && <option value={profileId}>Profile {profileId} (no longer in {name})</option>}
              {result.qualityProfiles.map(p => (
                <option key={p.id} value={String(p.id)}>{p.name}</option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor={`${app}-root-folder`} className="block text-sm font-medium text-white">Root folder</label>
            <select
              id={`${app}-root-folder`}
              value={rootFolder}
              onChange={e => onSettingChange(key('root_folder'), e.target.value)}
              disabled={loading}
              className={selectClass}
            >
              <option value="">Choose a folder</option>
              {folderMissing && <option value={rootFolder}>{rootFolder} (no longer in {name})</option>}
              {result.rootFolders.map(f => {
                const free = formatFreeSpace(f.freeSpace);
                const note = f.accessible === false ? 'not accessible' : free;
                return (
                  <option key={f.id} value={f.path}>{note ? `${f.path} (${note})` : f.path}</option>
                );
              })}
            </select>
            {result.rootFolders.length === 0 && (
              <p className="text-xs text-gray-400">Add a root folder in {name} → Settings → Media Management first.</p>
            )}
          </div>

          {app === 'radarr' ? (
            <div className="space-y-2">
              <label htmlFor="radarr-minimum-availability" className="block text-sm font-medium text-white">Start looking when the movie is</label>
              <select
                id="radarr-minimum-availability"
                value={value('minimum_availability') || 'released'}
                onChange={e => onSettingChange(key('minimum_availability'), e.target.value)}
                disabled={loading}
                className={selectClass}
              >
                {MINIMUM_AVAILABILITY.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label htmlFor="sonarr-series-type" className="block text-sm font-medium text-white">Series type</label>
                <select
                  id="sonarr-series-type"
                  value={value('series_type') || 'standard'}
                  onChange={e => onSettingChange(key('series_type'), e.target.value)}
                  disabled={loading}
                  className={selectClass}
                >
                  {SERIES_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-3 text-sm text-white self-end pb-2">
                <input
                  type="checkbox"
                  checked={value('season_folder') !== 'false'}
                  onChange={e => onSettingChange(key('season_folder'), e.target.checked ? 'true' : 'false')}
                  disabled={loading}
                  className="h-4 w-4 accent-plex-orange"
                />
                Put each season in its own folder
              </label>
              <fieldset className="space-y-3 md:col-span-2 border-t border-gray-700 pt-4">
                <legend className="sr-only">Anime</legend>
                <label className="flex items-center gap-3 text-sm text-white">
                  <input
                    type="checkbox"
                    checked={animeEnabled}
                    onChange={e => onSettingChange(key('anime_enabled'), e.target.checked ? 'true' : 'false')}
                    disabled={loading}
                    className="h-4 w-4 accent-plex-orange"
                  />
                  Add anime as anime series
                </label>
                <p className="text-xs text-gray-400">
                  Sonarr then searches by absolute episode number, as anime releases are usually named. A show counts as anime when TMDB lists it as Japanese animation or TVDB tags it Anime. Shows already in Sonarr keep their type.
                </p>
                {animeEnabled && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label htmlFor="sonarr-anime-quality-profile" className="block text-sm font-medium text-white">Anime quality profile</label>
                      <select
                        id="sonarr-anime-quality-profile"
                        value={animeProfileId}
                        onChange={e => onSettingChange(key('anime_quality_profile_id'), e.target.value)}
                        disabled={loading}
                        className={selectClass}
                      >
                        <option value="">Same as other shows</option>
                        {animeProfileMissing && <option value={animeProfileId}>Profile {animeProfileId} (no longer in {name})</option>}
                        {result.qualityProfiles.map(p => (
                          <option key={p.id} value={String(p.id)}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="sonarr-anime-root-folder" className="block text-sm font-medium text-white">Anime root folder</label>
                      <select
                        id="sonarr-anime-root-folder"
                        value={animeRootFolder}
                        onChange={e => onSettingChange(key('anime_root_folder'), e.target.value)}
                        disabled={loading}
                        className={selectClass}
                      >
                        <option value="">Same as other shows</option>
                        {animeFolderMissing && <option value={animeRootFolder}>{animeRootFolder} (no longer in {name})</option>}
                        {result.rootFolders.map(f => (
                          <option key={f.id} value={f.path}>{f.path}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </fieldset>
            </>
          )}

          <fieldset className="space-y-2 md:col-span-2">
            <legend className="block text-sm font-medium text-white">Tags</legend>
            {result.tags.length === 0 ? (
              <p className="text-xs text-gray-400">No tags in {name}. Tags are optional.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {result.tags.map(tag => {
                  const on = selectedTags.has(String(tag.id));
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleTag(tag.id)}
                      disabled={loading}
                      className={`px-2 py-1 rounded text-xs border transition-colors ${
                        on
                          ? 'bg-plex-orange/20 text-plex-orange border-plex-orange/60'
                          : 'bg-gray-800 text-gray-300 border-gray-600 hover:border-gray-400'
                      }`}
                    >
                      {tag.label}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        </div>
      ) : (
        connection.status !== 'testing' && (
          <p className="text-xs text-gray-400">
            Test the connection to choose the quality profile, root folder and tags Drovie uses.
          </p>
        )
      )}
      {app === 'sonarr' && (
        <p className="text-xs text-gray-400">
          Drovie monitors only the requested episodes, matched by air date, so TMDB and TVDB numbering differences are fine.{' '}
          <a
            href="https://github.com/friedmad77/drovie/blob/main/docs/self-hosting/radarr-sonarr.md#how-tv-episodes-are-matched"
            target="_blank"
            rel="noopener noreferrer"
            className="text-plex-orange hover:underline"
          >
            How episodes are matched
          </a>
        </p>
      )}
    </DownloadClientCard>
  );
};

ArrServerSettings.displayName = 'ArrServerSettings';
