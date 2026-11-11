import React from 'react';
import { Search, ExternalLink } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { useSettingsToggle } from '../hooks/useSettingsToggle';
import { useSettingsTestConnection } from '../hooks/useSettingsTestConnection';
import { SettingsSectionProps, JackettStatus } from '../../../shared/types/settings';

interface JackettSettingsProps extends SettingsSectionProps {
  jackettStatus: JackettStatus | null;
  onTestConnection?: () => Promise<void>;
  formData?: Record<string, string>;
}

export const JackettSettings: React.FC<JackettSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  jackettStatus,
  onTestConnection,
  formData = {}
}) => {
  const { getToggleValue, getToggleProps } = useSettingsToggle({
    settings,
    formData,
    onSettingChange,
    loading
  });

  const { testing, executeTest } = useSettingsTestConnection();

  const handleTestConnection = () => onTestConnection && executeTest(onTestConnection);

  const isTorrentSearchEnabled = getToggleValue('enable_torrent_search');
  const toggleProps = getToggleProps('enable_torrent_search');

  const actions = (
    <div className="flex items-center space-x-3">
      <span className="text-sm text-gray-300">Enabled:</span>
      <button
        type="button"
        {...toggleProps}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            isTorrentSearchEnabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );

  return (
    <SettingsSection
      id="jackett"
      title="Jackett"
      icon={<Search className="h-6 w-6 text-purple-400" />}
      description="Configure Jackett for torrent indexer integration"
      actions={actions}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Jackett Status Display */}
        {jackettStatus && (
          <div className="p-4 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-medium text-white">Jackett Status</h4>
              <div className="flex items-center space-x-2">
                <div className={`px-2 py-1 rounded text-xs font-medium ${
                  jackettStatus.status === 'connected' 
                    ? 'bg-green-900/50 text-green-300 border border-green-600/30' 
                    : 'bg-red-900/50 text-red-300 border border-red-600/30'
                }`}>
                  {jackettStatus.status === 'connected' ? 'Connected' : 'Disconnected'}
                </div>
                {jackettStatus.url && (
                  <Button
                    onClick={() => window.open(jackettStatus.url!, '_blank')}
                    variant="ghost"
                    size="sm"
                    className="px-2 py-1 text-xs"
                  >
                    <ExternalLink className="h-3 w-3 mr-1" />
                    Open
                  </Button>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {jackettStatus.version && (
                <div>
                  <span className="text-gray-400">Version:</span>
                  <span className="text-white ml-2">{jackettStatus.version}</span>
                </div>
              )}
              <div>
                <span className="text-gray-400">Indexers:</span>
                <span className="text-white ml-2">{jackettStatus.indexerCount}</span>
              </div>
              <div>
                <span className="text-gray-400">Timeout:</span>
                <span className="text-white ml-2">{jackettStatus.timeout}s</span>
              </div>
            </div>

            {jackettStatus.configuredTrackers && jackettStatus.configuredTrackers.length > 0 && (
              <div className="mt-3">
                <span className="text-gray-400 text-xs">Configured Trackers:</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {jackettStatus.configuredTrackers.map((tracker) => (
                    <span
                      key={tracker}
                      className="px-2 py-1 bg-purple-900/50 text-purple-300 rounded text-xs"
                    >
                      {tracker}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Jackett Settings Fields */}
        {(() => {
          // Hide settings container when torrent search is disabled
          if (!isTorrentSearchEnabled) {
            return (
              <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                <p className="text-sm text-gray-400 text-center">
                  Enable Torrent Search to configure Jackett settings
                </p>
              </div>
            );
          }

          // Show normal settings, filtering out enable_torrent_search since it's now in the header
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {settings.filter(setting => setting.key !== 'enable_torrent_search').map((setting) => (
                <SettingField
                  key={setting.id}
                  setting={setting}
                  value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                  onChange={(value) => onSettingChange(setting.key, value)}
                  disabled={loading}
                />
              ))}
            </div>
          );
        })()}

        {/* Jackett Configuration Guide */}
        {isTorrentSearchEnabled && (
          <div className="p-4 bg-purple-900/20 border border-purple-600/30 rounded-lg">
            <h4 className="text-sm font-medium text-purple-300 mb-2">Setup Guide</h4>
            <ol className="text-xs text-purple-200 space-y-1 list-decimal list-inside">
              <li>Install and configure Jackett on your server</li>
              <li>Add your preferred torrent indexers to Jackett</li>
              <li>Copy the Jackett URL and API key from the dashboard</li>
              <li>Enter the credentials above and test the connection</li>
              <li>Configured indexers will be available for torrent searches</li>
            </ol>
          </div>
        )}

        {/* Test Connection Button */}
        {isTorrentSearchEnabled && (
          <div className="flex justify-center">
            <Button
              onClick={handleTestConnection}
              disabled={testing || loading}
              variant="secondary"
              size="sm"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </Button>
          </div>
        )}
      </div>
    </SettingsSection>
  );
};