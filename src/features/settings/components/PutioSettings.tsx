import React from 'react';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { useSettingsToggle } from '../hooks/useSettingsToggle';
import { SettingsSectionProps, PutioStatus } from '../../../shared/types/settings';

interface PutioSettingsProps extends SettingsSectionProps {
  putioStatus: PutioStatus | null;
  onTestConnection?: () => Promise<void>;
  onRefreshStatus?: () => Promise<void>;
  formData?: Record<string, string>;
}

export const PutioSettings: React.FC<PutioSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  putioStatus,
  formData = {}
}) => {
  const { getToggleValue, getToggleProps } = useSettingsToggle({
    settings,
    formData,
    onSettingChange,
    loading
  });

  const isPutioEnabled = getToggleValue('putio_enabled');
  const toggleProps = getToggleProps('putio_enabled');

  const actions = (
    <div className="flex items-center space-x-3">
      <span className="text-sm text-gray-300">Enabled:</span>
      <button
        type="button"
        onClick={toggleProps.onChange}
        disabled={toggleProps.disabled}
        className={toggleProps.className}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            isPutioEnabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );

  const icon = (
    <div className="w-6 h-6 bg-orange-500 rounded-full flex items-center justify-center">
      <span className="text-white text-xs font-bold">P</span>
    </div>
  );

  return (
    <SettingsSection
      id="putio"
      title="Put.io Configuration"
      icon={icon}
      description="Configure Put.io for automatic torrent downloading"
      actions={actions}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Put.io Status Display */}
        {putioStatus && isPutioEnabled && (
          <div className="p-4 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-medium text-white">Put.io Status</h4>
              <div className={`px-2 py-1 rounded text-xs font-medium ${
                putioStatus.configured 
                  ? 'bg-green-900/50 text-green-300 border border-green-600/30' 
                  : 'bg-red-900/50 text-red-300 border border-red-600/30'
              }`}>
                {putioStatus.configured ? 'Configured' : 'Not Configured'}
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-gray-400">Service:</span>
                <span className="text-white ml-2">
                  {putioStatus.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <div>
                <span className="text-gray-400">Download Folder:</span>
                <span className="text-white ml-2">
                  {putioStatus.downloadFolder || 'Default'}
                </span>
              </div>
            </div>

            <div className="mt-3">
              <div className="flex items-center">
                <span className="text-gray-400 text-xs">Auto-delete after download:</span>
                <span className={`ml-2 text-xs ${
                  putioStatus.autoDeleteAfterDownload ? 'text-green-300' : 'text-red-300'
                }`}>
                  {putioStatus.autoDeleteAfterDownload ? 'Yes' : 'No'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Put.io Settings Fields */}
        {(() => {
          // Hide settings container when Put.io is disabled
          if (!isPutioEnabled) {
            return (
              <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                <p className="text-sm text-gray-400 text-center">
                  Enable Put.io to configure settings
                </p>
              </div>
            );
          }

          // Show normal settings when enabled
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {settings.filter(setting => 
                // Filter out putio_enabled since it's now in the header
                setting.key !== 'putio_enabled'
              ).map((setting) => (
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

        {/* Put.io Configuration Guide */}
        {isPutioEnabled && (
          <div className="p-4 bg-orange-900/20 border border-orange-600/30 rounded-lg">
            <h4 className="text-sm font-medium text-orange-300 mb-2">Setup Guide</h4>
            <ol className="text-xs text-orange-200 space-y-1 list-decimal list-inside">
              <li>Create a Put.io account and obtain OAuth token</li>
              <li>Configure download settings and folder preferences</li>
              <li>Test the connection to verify API access</li>
              <li>Enable automatic torrent downloading for approved requests</li>
              <li>Set up auto-deletion rules to manage storage</li>
            </ol>
          </div>
        )}
      </div>
    </SettingsSection>
  );
};