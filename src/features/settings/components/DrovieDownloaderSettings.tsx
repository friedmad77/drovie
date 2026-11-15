import React, { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../../shared/utils/apiClient';
import { Setting } from '../../../shared/types/settings';
import { SettingFieldList } from './SettingFieldList';
import { DownloadClientCard, ClientConnection } from './DownloadClientCard';
import { ProcessorStatusPanel } from './ProcessorStatusPanel';

const STATUS_URL_KEY = 'processor_status_url';
const OPTION_ORDER = ['processor_status_enabled', 'processor_landing_timeout_minutes'];

interface DrovieDownloaderSettingsProps {
  /** The `processor_*` settings. */
  settings: Setting[];
  formData?: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
  /** What put.io is used for; the Downloader only matters alongside it. */
  usedFor: string | null;
}

/**
 * Drovie Downloader on its own card, next to put.io: the status address and
 * a Test button with a Connected badge, the two settings that decide how
 * Drovie waits for it, and its live status. The address is checked quietly
 * when the page opens whenever put.io is in use or an address is saved.
 */
export const DrovieDownloaderSettings: React.FC<DrovieDownloaderSettingsProps> = ({
  settings,
  formData = {},
  onSettingChange,
  loading,
  usedFor,
}) => {
  const [connection, setConnection] = useState<ClientConnection>({ status: 'idle' });

  const savedUrl = settings.find(s => s.key === STATUS_URL_KEY)?.value?.trim() ?? '';
  const typedUrl = (formData[STATUS_URL_KEY] ?? savedUrl).trim();

  const test = useCallback(async (url?: string) => {
    setConnection({ status: 'testing' });
    try {
      const result = await apiClient.testProcessorStatus(url);
      setConnection(result.reachable
        ? { status: 'connected', label: result.state ?? 'reachable' }
        : { status: 'failed', message: result.url ? `${result.message} (${result.url})` : result.message });
    } catch (err) {
      setConnection({ status: 'failed', message: err instanceof Error && err.message ? err.message : 'Could not test the address.' });
    }
  }, []);

  const autoTested = useRef(false);
  useEffect(() => {
    if (autoTested.current || loading || (!usedFor && !savedUrl)) return;
    autoTested.current = true;
    void test();
  }, [usedFor, savedUrl, loading, test]);

  // An empty field means "the address Drovie works out by itself".
  const handleTest = () => void test(typedUrl || undefined);

  const addressSetting = settings.filter(s => s.key === STATUS_URL_KEY);
  const options = settings
    .filter(s => s.key !== STATUS_URL_KEY)
    .sort((a, b) => {
      const ia = OPTION_ORDER.indexOf(a.key);
      const ib = OPTION_ORDER.indexOf(b.key);
      return (ia === -1 ? OPTION_ORDER.length : ia) - (ib === -1 ? OPTION_ORDER.length : ib);
    });

  return (
    <DownloadClientCard
      id="downloader"
      name="Drovie Downloader"
      link={{ href: 'https://github.com/friedmad77/drovie-downloader', label: 'Get Drovie Downloader on GitHub' }}
      summary="Copies finished put.io downloads into your Plex library, then tells Drovie. Drovie shows each request's progress until Plex has it. Optional, and only used with put.io."
      usedFor={usedFor}
      connection={connection}
      onTest={handleTest}
      disabled={loading}
      connectionFields={(
        <SettingFieldList
          settings={addressSetting}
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
      <ProcessorStatusPanel embedded />
    </DownloadClientCard>
  );
};

DrovieDownloaderSettings.displayName = 'DrovieDownloaderSettings';
