import React, { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../../shared/utils/apiClient';
import { SettingFieldList } from './SettingFieldList';
import { Setting } from '../../../shared/types/settings';
import { DownloadClientCard, ClientConnection } from './DownloadClientCard';

const TOKEN_KEY = 'putio_oauth_token';

/** put.io's own options; the processor settings follow them. */
const OPTION_ORDER = [
  'putio_download_folder',
  'putio_auto_delete_after_download',
  'putio_timeout',
  'processor_status_enabled',
  'processor_landing_timeout_minutes',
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
 * OAuth token and a Test button, then put.io's options. Fields stay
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

  const tokenSetting = settings.filter(s => s.key === TOKEN_KEY);
  const options = settings
    .filter(s => s.key !== TOKEN_KEY && s.key !== 'putio_enabled')
    .sort((a, b) => {
      const ia = OPTION_ORDER.indexOf(a.key);
      const ib = OPTION_ORDER.indexOf(b.key);
      return (ia === -1 ? OPTION_ORDER.length : ia) - (ib === -1 ? OPTION_ORDER.length : ib);
    });

  return (
    <DownloadClientCard
      id="putio"
      name="put.io"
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
