import React from 'react';
import { PlayCircle } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { SettingsSectionProps } from '../../../shared/types/settings';

interface StreamingSettingsProps extends SettingsSectionProps {
  formData?: Record<string, string>;
}

export const StreamingSettings: React.FC<StreamingSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  formData = {}
}) => {
  // Define the order of settings to display
  const settingOrder = [
    'enable_in_app_streaming',
    'streaming_default_quality',
    'streaming_max_bitrate'
  ];

  // Sort settings by the defined order
  const sortedSettings = [...settings].sort((a, b) => {
    const aIndex = settingOrder.indexOf(a.key);
    const bIndex = settingOrder.indexOf(b.key);
    if (aIndex === -1 && bIndex === -1) return 0;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  // Check if streaming is enabled (for disabling dependent settings)
  const isStreamingEnabled = formData['enable_in_app_streaming'] !== undefined
    ? formData['enable_in_app_streaming'] === 'true'
    : settings.find(s => s.key === 'enable_in_app_streaming')?.value === 'true';

  return (
    <SettingsSection
      id="in_app_streaming"
      title="In-App Streaming"
      icon={<PlayCircle className="h-6 w-6 text-blue-400" />}
      description="Stream Plex content directly within the app instead of opening Plex Web"
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Settings Fields */}
        <div className="space-y-4">
          {sortedSettings.map((setting) => {
            // Disable quality and bitrate settings when streaming is disabled
            const isDisabled = loading || (
              setting.key !== 'enable_in_app_streaming' && !isStreamingEnabled
            );

            return (
              <SettingField
                key={setting.id}
                setting={setting}
                value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={isDisabled}
              />
            );
          })}
        </div>

        {/* Information Panel */}
        <div className="p-4 bg-blue-900/20 border border-blue-600/30 rounded-lg">
          <h4 className="text-sm font-medium text-blue-300 mb-2">How It Works</h4>
          <ul className="text-xs text-blue-200/80 space-y-1">
            <li>When enabled, the Play button streams content in-app</li>
            <li>Uses HLS streaming with automatic quality adjustment</li>
            <li>Playback progress syncs with your Plex server</li>
            <li>Falls back to Plex Web if streaming is disabled</li>
          </ul>
        </div>
      </div>
    </SettingsSection>
  );
};
