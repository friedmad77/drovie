// Push Notification Settings Component

import { useState, useEffect } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { Input } from '../../../shared/components/ui/Input';
import { SettingsSection } from './SettingsSection';
import { Smartphone } from '../../../shared/components/ui/icons';


interface PushNotificationSettingsProps {
  settings: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
}

export function PushNotificationSettings({ settings, onSettingChange }: PushNotificationSettingsProps) {
  const [stats, setStats] = useState<{ totalSubscriptions: number; activeSubscriptions: number; recentSubscriptions: number } | null>(null);
  const [savingMasterSwitch, setSavingMasterSwitch] = useState(false);

  // Load push notification stats
  useEffect(() => {
    const loadStats = async () => {
      try {
        const response = await fetch('/api/push/stats');
        if (response.ok) {
          const data = await response.json();
          setStats(data);
        }
      } catch (error) {
        console.error('Failed to load push notification stats:', error);
      }
    };

    loadStats();
    
    // Refresh stats every 30 seconds
    const interval = setInterval(loadStats, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleCleanup = async () => {
    try {
      const response = await fetch('/api/push/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}) // Let backend use configured expiry settings
      });
      
      if (response.ok) {
        const data = await response.json();
        console.log(`Cleaned up ${data.cleanedUp} expired subscriptions`);
        // Refresh stats
        const statsResponse = await fetch('/api/push/stats');
        if (statsResponse.ok) {
          const statsData = await statsResponse.json();
          setStats(statsData);
        }
      }
    } catch (error) {
      console.error('Failed to cleanup subscriptions:', error);
    }
  };

  const handleMasterToggleChange = async (enabled: boolean) => {
    setSavingMasterSwitch(true);
    try {
      // Update local state immediately for UI responsiveness
      onSettingChange('push_notifications_enabled', enabled ? 'true' : 'false');
      
      // Save immediately to database for this critical setting
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        },
        body: JSON.stringify([{
          key: 'push_notifications_enabled',
          value: enabled ? 'true' : 'false'
        }])
      });
      
      if (!response.ok) {
        throw new Error('Failed to save push notification setting');
      }
      
      console.log(`✅ Push notifications ${enabled ? 'enabled' : 'disabled'} successfully`);
    } catch (error) {
      console.error('❌ Failed to save push notification setting:', error);
      // Revert the local change on error
      onSettingChange('push_notifications_enabled', enabled ? 'false' : 'true');
    } finally {
      setSavingMasterSwitch(false);
    }
  };

  const masterToggle = (
    <div className="flex items-center space-x-3">
      <span className="text-sm text-gray-300">Enabled:</span>
      <Toggle
        enabled={settings.push_notifications_enabled === 'true'}
        onChange={handleMasterToggleChange}
        label=""
        disabled={savingMasterSwitch}
      />
      {savingMasterSwitch && (
        <span className="text-xs text-blue-400">Saving...</span>
      )}
    </div>
  );

  return (
    <SettingsSection
      id="push"
      title="Push Notifications"
      icon={<Smartphone className="h-6 w-6 text-pink-400" />}
      actions={masterToggle}
    >
      <div className="space-y-6">

        {/* Content & Behavior Settings */}
        <div>
          <h3 className="text-lg font-semibold text-white mb-4">Content & Behavior</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* App Settings */}
            <div className="space-y-4">
              <h4 className="text-md font-medium text-white mb-3">Application</h4>
              
              <Input
                label="App Name"
                value={settings.push_app_name || ''}
                onChange={(e) => onSettingChange('push_app_name', e.target.value)}
                placeholder="Plex Request"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <Input
                label="Sender/Server Name"
                value={settings.push_vapid_subject || ''}
                onChange={(e) => onSettingChange('push_vapid_subject', e.target.value)}
                placeholder="mailto:admin@example.com"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <div className="space-y-2">
                <Input
                  label="Icon URL"
                  value={settings.push_default_icon_url || ''}
                  onChange={(e) => onSettingChange('push_default_icon_url', e.target.value)}
                  placeholder="/plex/static/images/icons/plex-request-icon.png"
                  disabled={settings.push_notifications_enabled !== 'true'}
                />
                <div className="flex items-center space-x-2 mt-2">
                  <span className="text-sm text-gray-400">Preview:</span>
                  <div className="w-8 h-8 border border-gray-600 rounded bg-gray-800 flex items-center justify-center">
                    <img 
                      src={settings.push_default_icon_url || 'https://via.placeholder.com/192x192/4F46E5/FFFFFF?text=🔔'} 
                      alt="Notification icon preview" 
                      className="w-full h-full rounded object-cover"
                      onError={(e) => {
                        const target = e.currentTarget;
                        target.style.display = 'none';
                        const parent = target.parentElement;
                        if (parent) {
                          // Replace innerHTML with safer DOM manipulation
                          const fallbackDiv = document.createElement('div');
                          fallbackDiv.className = 'w-6 h-6 bg-indigo-600 rounded flex items-center justify-center text-white text-xs';
                          fallbackDiv.textContent = '🔔';
                          parent.appendChild(fallbackDiv);
                        }
                      }}
                      onLoad={(e) => {
                        console.log('Icon loaded successfully:', e.currentTarget.src);
                      }}
                    />
                  </div>
                </div>
              </div>
              
            </div>

            {/* Behavior Settings */}
            <div className="space-y-4">
              <h4 className="text-md font-medium text-white mb-3">Behavior</h4>
              
              <Toggle
                enabled={settings.push_require_interaction_admin === 'true'}
                onChange={(enabled) => 
                  onSettingChange('push_require_interaction_admin', enabled ? 'true' : 'false')
                }
                label="Admin Require Interaction"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <Toggle
                enabled={settings.push_require_interaction_user === 'true'}
                onChange={(enabled) => 
                  onSettingChange('push_require_interaction_user', enabled ? 'true' : 'false')
                }
                label="User Require Interaction"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <Toggle
                enabled={settings.push_enable_vibration === 'true'}
                onChange={(enabled) => 
                  onSettingChange('push_enable_vibration', enabled ? 'true' : 'false')
                }
                label="Enable Vibration"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <Input
                label="Vibration Pattern"
                value={settings.push_vibration_pattern || ''}
                onChange={(e) => onSettingChange('push_vibration_pattern', e.target.value)}
                placeholder="200,100,200"
                disabled={settings.push_notifications_enabled !== 'true' || settings.push_enable_vibration !== 'true'}
              />
            </div>
          </div>
        </div>

        {/* Subscription Management Settings */}
        <div className="pt-6">
          <h3 className="text-lg font-semibold text-white mb-4">Subscription Expiry</h3>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Input
              label="Expiry Days"
              type="number"
              value={settings.push_subscription_expiry_days || ''}
              onChange={(e) => onSettingChange('push_subscription_expiry_days', e.target.value)}
              placeholder="30"
              disabled={settings.push_notifications_enabled !== 'true'}
            />
            
            <div className="space-y-4">
              <Toggle
                enabled={settings.push_auto_cleanup_enabled === 'true'}
                onChange={(enabled) => 
                  onSettingChange('push_auto_cleanup_enabled', enabled ? 'true' : 'false')
                }
                label="Auto Cleanup"
                disabled={settings.push_notifications_enabled !== 'true'}
              />
              
              <Input
                label="Cleanup Interval (Hours)"
                type="number"
                value={settings.push_auto_cleanup_interval_hours || ''}
                onChange={(e) => onSettingChange('push_auto_cleanup_interval_hours', e.target.value)}
                placeholder="24"
                disabled={settings.push_notifications_enabled !== 'true' || settings.push_auto_cleanup_enabled !== 'true'}
              />
            </div>
          </div>
        </div>

        {/* Admin Statistics & Management */}
        <div className="pt-6">
          <h3 className="text-lg font-semibold text-white mb-4">Subscription Management</h3>
          
          {/* Statistics */}
          {stats && (
            <div className="mb-6">
              <h4 className="text-md font-medium text-white mb-3">Server Statistics</h4>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-blue-50 p-4 rounded-lg">
                  <p className="text-2xl font-bold text-blue-600">{stats.totalSubscriptions}</p>
                  <p className="text-sm text-blue-600">Total Subscriptions</p>
                </div>
                <div className="bg-green-50 p-4 rounded-lg">
                  <p className="text-2xl font-bold text-green-600">{stats.activeSubscriptions}</p>
                  <p className="text-sm text-green-600">Active (7 days)</p>
                </div>
                <div className="bg-purple-50 p-4 rounded-lg">
                  <p className="text-2xl font-bold text-purple-600">{stats.recentSubscriptions}</p>
                  <p className="text-sm text-purple-600">Recent (7 days)</p>
                </div>
              </div>
            </div>
          )}

          {/* Admin Actions */}
          <div>
            <h4 className="text-md font-medium text-white mb-3">Maintenance</h4>
            <Button
              onClick={handleCleanup}
              variant="secondary"
              size="sm"
              disabled={settings.push_notifications_enabled !== 'true'}
            >
              Cleanup Expired Subscriptions
            </Button>
            <p className="text-sm text-gray-600 mt-2">
              Remove subscriptions older than {settings.push_subscription_expiry_days || '30'} days to keep the database clean
            </p>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}