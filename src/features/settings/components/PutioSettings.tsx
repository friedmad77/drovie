import React, { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../../shared/utils/apiClient';
import { SettingFieldList } from './SettingFieldList';
import { Setting } from '../../../shared/types/settings';
import { DownloadClientCard, ClientConnection } from './DownloadClientCard';
import { PutioFolderPicker } from './PutioFolderPicker';
import { isDownloaderSetting } from '../utils/drovieDownloader';

const TOKEN_KEY = 'putio_oauth_token';
const FOLDER_KEY = 'putio_download_folder';
/** What the settings page shows for a saved secret; never the real token. */
const MASKED_VALUE = '••••••••';

const OPTION_ORDER = [
  'putio_auto_delete_after_download',
  'putio_timeout',
];

interface PutioSettingsProps {
  /** `putio_config` settings. `putio_enabled` is ignored: "Download with" decides. */
  settings: Setting[];
  formData?: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  usedFor: string | null;
}

/**
 * put.io as a download client, in the same card as Radarr and Sonarr: the
 * OAuth token and a Test button, the download folder picker, then put.io's
 * options. Drovie Downloader has its own card (DrovieDownloaderSettings). Fields stay
 * editable while put.io isn't used, so it can be set up before switching
 * "Download with" to it. A saved token is tested quietly when the page opens.
 */
export const PutioSettings: React.FC<PutioSettingsProps> = ({
  settings,
  formData = {},
  onSettingChange,
  loading,
  usedFor,
}) => {
  const [connection, setConnection] = useState<ClientConnection>({ status: 'idle' });

  const savedToken = settings.find(s => s.key === TOKEN_KEY)?.value?.trim() ?? '';
  const typedToken = (formData[TOKEN_KEY] ?? savedToken).trim();

  const test = useCallback(async (token?: string) => {
    setConnection({ status: 'testing' });
    try {
      const result = await apiClient.testPutio(token ? { oauthToken: token } : undefined) as { username?: string | null };
      setConnection({ status: 'connected', label: result?.username ? result.username : 'put.io' });
    } catch (err) {
      setConnection({ status: 'failed', message: err instanceof Error ? err.message : "Couldn't connect to put.io." });
    }
  }, []);

  const autoTested = useRef(false);
  useEffect(() => {
    if (autoTested.current || !savedToken) return;
    autoTested.current = true;
    void test();
  }, [savedToken, test]);

  const handleTest = () => {
    if (!typedToken) {
      setConnection({ status: 'failed', message: 'Add your put.io OAuth token first.' });
      return;
    }
    // Send the token only when it differs from the saved one.
    void test(typedToken !== savedToken ? typedToken : undefined);
  };

  const folderSetting = settings.find(s => s.key === FOLDER_KEY);
  const folderValue = formData[FOLDER_KEY] ?? folderSetting?.value ?? '0';
  // The picker can use a token typed but not saved yet, like Test connection.
  const unsavedToken = typedToken && typedToken !== savedToken && typedToken !== MASKED_VALUE ? typedToken : undefined;

  const tokenSetting = settings.filter(s => s.key === TOKEN_KEY);
  const options = settings
    .filter(s => s.key !== TOKEN_KEY && s.key !== FOLDER_KEY && s.key !== 'putio_enabled' && !isDownloaderSetting(s.key))
    .sort((a, b) => {
      const ia = OPTION_ORDER.indexOf(a.key);
      const ib = OPTION_ORDER.indexOf(b.key);
      return (ia === -1 ? OPTION_ORDER.length : ia) - (ib === -1 ? OPTION_ORDER.length : ib);
    });

  return (
    <DownloadClientCard
      id="putio"
      name="put.io"
      link={{ href: 'https://put.io', label: 'Visit put.io' }}
      summary="Downloads movies or TV. An admin picks a release for each request, put.io downloads it, and it is copied into your library."
      usedFor={usedFor}
      connection={connection}
      onTest={handleTest}
      disabled={loading}
      connectionFields={(
        <SettingFieldList
          settings={tokenSetting}
          formData={formData}
          onSettingChange={onSettingChange}
          disabled={loading}
        />
      )}
    >
      {folderSetting && (
        <PutioFolderPicker
          value={folderValue}
          onChange={id => onSettingChange(FOLDER_KEY, id)}
          oauthToken={unsavedToken}
          hasToken={Boolean(typedToken)}
          disabled={loading}
          description="Where Drovie sends new put.io downloads."
        />
      )}
      {options.length > 0 && (
        <SettingFieldList
          settings={options}
          formData={formData}
          onSettingChange={onSettingChange}
          disabled={loading}
        />
      )}
    </DownloadClientCard>
  );
};

PutioSettings.displayName = 'PutioSettings';
