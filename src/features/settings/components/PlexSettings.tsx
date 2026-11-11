import React, { useState } from 'react';
import { Play } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { useSettingsTestConnection } from '../hooks/useSettingsTestConnection';
import { SettingsSectionProps, AvailabilityStatus } from '../../../shared/types/settings';

interface PlexSettingsProps extends SettingsSectionProps {
  availabilityStatus: AvailabilityStatus | null;
  onTestConnection?: () => Promise<void>;
  formData?: Record<string, string>;
}

export const PlexSettings: React.FC<PlexSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  availabilityStatus,
  onTestConnection,
  formData = {}
}) => {
  const { testing, executeTest } = useSettingsTestConnection();
  const [checkingAvailability, setCheckingAvailability] = useState(false);

  const handleTestConnection = () => onTestConnection && executeTest(onTestConnection);

  const handleCheckAvailability = async () => {
    setCheckingAvailability(true);
    try {
      const response = await fetch('/api/plex/check-availability', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`Failed to trigger Plex availability check: ${response.status}`);
      }

      const data = await response.json();
      console.log('✅ Plex availability check completed:', data.message);
      
      // Show success message with results
      alert(`🔄 Plex availability check completed!\n\n${data.message}\n\nThis scanned all pending movie requests against your Plex Media Server and updated their status automatically.`);
      
    } catch (error) {
      console.error('❌ Failed to start Plex availability check:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      alert(`❌ Failed to start Plex availability check:\n\n${errorMessage}\n\nPlease ensure your Plex server is properly configured and try again.`);
    } finally {
      setCheckingAvailability(false);
    }
  };

  const actions = null;

  return (
    <SettingsSection
      id="plex"
      title="Plex Server"
      icon={<Play className="h-6 w-6 text-orange-400" />}
      description="Configure connection to your Plex Media Server"
      actions={actions}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Plex Status Display */}
        {availabilityStatus && (
          <div className="p-4 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-medium text-white">Connection Status</h4>
              <div className={`px-2 py-1 rounded text-xs font-medium ${
                availabilityStatus.status === 'connected' 
                  ? 'bg-green-900/50 text-green-300 border border-green-600/30' 
                  : 'bg-red-900/50 text-red-300 border border-red-600/30'
              }`}>
                {availabilityStatus.status === 'connected' ? 'Connected' : 'Disconnected'}
              </div>
            </div>
            {availabilityStatus.lastChecked ? (
              <p className="text-xs text-gray-400">
                Last availability check: {new Date(availabilityStatus.lastChecked).toLocaleString()}
              </p>
            ) : (
              <p className="text-xs text-gray-400">
                No availability check run yet - Click "Check Availability" to scan your library
              </p>
            )}
            {availabilityStatus.errorMessage && (
              <p className="text-xs text-red-400 mt-1">{availabilityStatus.errorMessage}</p>
            )}
          </div>
        )}

        {/* Consolidated Plex Settings */}
        <div className="space-y-6">
          {/* Connection Settings */}
          <div className="space-y-4">
            <h4 className="text-sm font-medium text-white border-b border-gray-700 pb-2">Connection Settings</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {settings.filter(setting => 
                ['plex_server_url', 'plex_token', 'plex_public_url'].includes(setting.key)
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
          </div>

          {/* Monitoring Settings */}
          <div className="space-y-4">
            <h4 className="text-sm font-medium text-white border-b border-gray-700 pb-2">Monitoring Settings</h4>
            
            {/* Unified Enable Toggle */}
            <div className="space-y-4">
              <div className="flex items-center space-x-3">
                <input
                  type="checkbox"
                  id="plex_monitoring_enabled"
                  checked={formData['plex_auto_detection'] === 'true'}
                  onChange={(e) => onSettingChange('plex_auto_detection', e.target.checked ? 'true' : 'false')}
                  className="w-4 h-4 text-orange-600 bg-gray-700 border-gray-600 rounded focus:ring-orange-500"
                />
                <label htmlFor="plex_monitoring_enabled" className="text-sm font-medium text-gray-300">
                  Enable Plex Monitoring
                </label>
              </div>
              <p className="text-xs text-gray-500 ml-7">
                Automatically detect movie availability changes on your Plex server
              </p>

              {/* Reverse Checking Sub-option */}
              {formData['plex_auto_detection'] === 'true' && (
                <div className="ml-7 space-y-2">
                  <div className="flex items-center space-x-3">
                    <input
                      type="checkbox"
                      id="plex_reverse_check"
                      checked={formData['plex_reverse_check_enabled'] === 'true'}
                      onChange={(e) => onSettingChange('plex_reverse_check_enabled', e.target.checked ? 'true' : 'false')}
                      className="w-4 h-4 text-orange-600 bg-gray-700 border-gray-600 rounded focus:ring-orange-500"
                    />
                    <label htmlFor="plex_reverse_check" className="text-sm text-gray-400">
                      Include reverse checking
                    </label>
                  </div>
                  <p className="text-xs text-gray-500 ml-7">
                    Also detect when movies are removed from Plex
                  </p>
                </div>
              )}
            </div>

            {/* Monitoring Interval */}
            {formData['plex_auto_detection'] === 'true' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {settings.filter(setting => 
                  setting.key === 'plex_detection_interval_minutes'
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
            )}
          </div>

          {/* Auto-archive Setting */}
          <div className="space-y-4">
            <h4 className="text-sm font-medium text-white border-b border-gray-700 pb-2">Archive Settings</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {settings.filter(setting => 
                setting.key === 'auto_archive_after_hours'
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
          </div>
        </div>

        {/* Plex Configuration Tips */}
        <div className="p-4 bg-blue-900/20 border border-blue-600/30 rounded-lg">
          <h4 className="text-sm font-medium text-blue-300 mb-2">Configuration Tips</h4>
          <ul className="text-xs text-blue-200 space-y-1">
            <li>• Use your Plex server's local IP address (e.g., http://192.168.1.100:32400)</li>
            <li>• Generate a Plex token from your account settings</li>
            <li>• Ensure the Plex server is accessible from this application</li>
            <li>• Test the connection after saving changes</li>
            <li>• Enable monitoring to automatically track movie availability changes</li>
            <li>• Reverse checking detects when movies are removed from your Plex library</li>
            <li>• Use "Check Availability" to manually scan all requests against your Plex Media Server</li>
          </ul>
        </div>

        {/* Action Buttons */}
        <div className="flex justify-center space-x-4">
          <Button
            onClick={handleTestConnection}
            disabled={testing || loading}
            variant="secondary"
            size="sm"
          >
            {testing ? 'Testing...' : 'Test Connection'}
          </Button>
          
          <Button
            onClick={handleCheckAvailability}
            disabled={checkingAvailability || loading}
            variant="secondary"
            size="sm"
          >
            {checkingAvailability ? 'Checking...' : 'Check Availability'}
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
};