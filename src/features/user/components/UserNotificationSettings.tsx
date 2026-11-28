// User-facing Push Notification Settings Component
// Allows regular users to manage their own push notification preferences

import { useState, useEffect } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { NotificationTypeToggle } from '../../../shared/components/ui/NotificationTypeToggle';
import { usePushNotifications } from '../../user/hooks/usePushNotifications';
import { useAuth } from '../../authentication/AuthContext';
import { Smartphone, AlertCircle, RefreshCw } from '../../../shared/components/ui/icons';
import { DeviceManager } from './DeviceManager';
import { useCapabilities } from '../../../shared/hooks/useCapabilities';
import { SetupPrompt } from '../../../shared/components/ui/SetupPrompt';
import { SETUP_PATHS } from '../../../shared/utils/setupPaths';

// Using emoji and simple icons for Bell, BellOff, CheckCircle, TestTube to avoid import issues
const Bell = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
  </svg>
);

const BellOff = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5.586 5.586l12.828 12.828M9 21c0 .796.316 1.559.879 2.121.562.563 1.325.879 2.121.879s1.559-.316 2.121-.879c.563-.562.879-1.325.879-2.121M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5" />
  </svg>
);

const CheckCircle = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

const MessageBubble = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
  </svg>
);

interface UserNotificationPreferences {
  // Push notification preferences
  notify_on_my_requests: boolean;
  notify_on_movie_available: boolean;  // Legacy - kept for backward compatibility
  notify_on_media_available: boolean;  // Unified: covers both movies and TV shows
  notify_on_new_requests: boolean;
  notify_on_torrent_available: boolean;
  notify_on_taste_profile_updated: boolean;
  notify_on_admin_health: boolean;
  // Email notification preferences
  email_on_my_requests: boolean;
  email_on_movie_available: boolean;   // Legacy - kept for backward compatibility
  email_on_media_available: boolean;   // Unified: covers both movies and TV shows
  email_on_new_requests: boolean;
  email_on_torrent_available: boolean;
  // Newsletter preference
  email_newsletter: boolean;           // Weekly newsletter subscription
}

export function UserNotificationSettings() {
  const {
    supported,
    subscribed,
    loading,
    error,
    subscribe,
    unsubscribe,
    refreshSubscription,
    sendTestNotification,
    clearError,
    canSubscribe,
    needsPermission,
    permissionDenied
  } = usePushNotifications();

  const { user } = useAuth();
  const [testLoading, setTestLoading] = useState(false);
  const [preferences, setPreferences] = useState<UserNotificationPreferences>({
    // Push notification preferences
    notify_on_my_requests: true,
    notify_on_movie_available: true,
    notify_on_media_available: true,
    notify_on_new_requests: true,
    notify_on_torrent_available: true,
    notify_on_taste_profile_updated: true,
    notify_on_admin_health: true,
    // Email notification preferences
    email_on_my_requests: true,
    email_on_movie_available: true,
    email_on_media_available: true,
    email_on_new_requests: true,
    email_on_torrent_available: true,
    // Newsletter preference
    email_newsletter: true
  });
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [adminEnabled, setAdminEnabled] = useState<boolean>(true);
  const [emailEnabled, setEmailEnabled] = useState<boolean>(true);
  const [adminSettingsLoading, setAdminSettingsLoading] = useState(true);
  const [deviceRefreshKey, setDeviceRefreshKey] = useState(0);
  // Email switched on but no provider configured: toggles would save, nothing would send.
  const emailUnconfigured = useCapabilities()?.email === false;

  // Load admin settings and user notification preferences
  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      
      try {
        // Load admin push notification and email settings
        setAdminSettingsLoading(true);
        const authToken = localStorage.getItem('authToken');
        const adminResponse = await fetch('/api/settings', {
          headers: {
            'Authorization': `Bearer ${authToken}`,
          },
        });
        if (adminResponse.ok) {
          const adminSettings = await adminResponse.json();
          const pushEnabledSetting = adminSettings.find((s: { key: string; value: string }) => s.key === 'push_notifications_enabled');
          const emailEnabledSetting = adminSettings.find((s: { key: string; value: string }) => s.key === 'email_notifications_enabled');
          setAdminEnabled(pushEnabledSetting?.value === 'true');
          setEmailEnabled(emailEnabledSetting?.value === 'true');
        }
        
        // Load user preferences
        setPreferencesLoading(true);
        const response = await fetch('/api/user/notification-preferences', {
          headers: {
            'Authorization': `Bearer ${authToken}`,
          },
        });
        if (response.ok) {
          const data = await response.json();
          setPreferences(data);
        }
      } catch (error) {
        console.error('Failed to load notification data:', error);
      } finally {
        setPreferencesLoading(false);
        setAdminSettingsLoading(false);
      }
    };

    loadData();
  }, [user]);

  const handleSubscribe = async () => {
    const success = await subscribe();
    if (success) {
      console.log('Successfully subscribed to push notifications');
      // Refresh device list to show the new subscription
      setDeviceRefreshKey(prev => prev + 1);
    }
  };

  const handleUnsubscribe = async () => {
    const success = await unsubscribe();
    if (success) {
      console.log('Successfully unsubscribed from push notifications');
      // Refresh device list to remove the current device
      setDeviceRefreshKey(prev => prev + 1);
    }
  };

  const handleRefreshSubscription = async () => {
    const success = await refreshSubscription();
    if (success) {
      console.log('Successfully refreshed push subscription');
      // Refresh device list to update subscription info
      setDeviceRefreshKey(prev => prev + 1);
    }
  };

  const handleTestNotification = async () => {
    setTestLoading(true);
    try {
      const success = await sendTestNotification();
      if (!success) {
        console.error('Test notification failed');
      }
    } catch (error) {
      console.error('Test notification error:', error);
    } finally {
      setTestLoading(false);
    }
  };

  const handlePreferenceChange = async (key: keyof UserNotificationPreferences, value: boolean) => {
    const newPreferences = { ...preferences, [key]: value };
    setPreferences(newPreferences);

    try {
      setPreferencesSaving(true);
      const authToken = localStorage.getItem('authToken');
      const response = await fetch('/api/user/notification-preferences', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify(newPreferences)
      });

      if (!response.ok) {
        // Revert on error
        setPreferences(preferences);
        console.error('Failed to save notification preferences');
      }
    } catch (error) {
      // Revert on error
      setPreferences(preferences);
      console.error('Failed to save notification preferences:', error);
    } finally {
      setPreferencesSaving(false);
    }
  };

  const getStatusIcon = () => {
    if (!supported) return <AlertCircle className="w-5 h-5 text-red-500" />;
    if (permissionDenied) return <BellOff className="w-5 h-5 text-red-500" />;
    if (subscribed) return <CheckCircle className="w-5 h-5 text-green-500" />;
    if (needsPermission) return <Bell className="w-5 h-5 text-yellow-500" />;
    return <Smartphone className="w-5 h-5 text-gray-500" />;
  };

  const getStatusText = () => {
    if (!supported) {
      // Detect iOS Safari specifically
      const isIOSSafari = /iPad|iPhone|iPod/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent);
      if (isIOSSafari) {
        return 'iOS Safari: Add to Home Screen for notifications';
      }
      return 'Push notifications not supported on this device';
    }
    if (permissionDenied) return 'Permission denied - notifications blocked';
    if (subscribed) return 'Push notifications enabled';
    if (needsPermission) return 'Permission required for notifications';
    return 'Push notifications available';
  };

  const getStatusColor = () => {
    if (!supported || permissionDenied) return 'text-red-600';
    if (subscribed) return 'text-green-600';
    if (needsPermission) return 'text-yellow-600';
    return 'text-gray-600';
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6 px-1 sm:px-0">
      {/* Page Header */}
      <div className="text-center mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">Notification Settings</h1>
        <p className="text-sm sm:text-base text-gray-400">Manage your push notification preferences</p>
      </div>

      {/* Admin Disabled Messages */}
      {!adminSettingsLoading && (!adminEnabled || !emailEnabled) && (
        <Card className="p-4 sm:p-6 bg-red-50 border-red-200">
          <div className="flex items-start sm:items-center gap-2 sm:gap-3 mb-2">
            <AlertCircle className="w-5 h-5 sm:w-6 sm:h-6 text-red-600 flex-shrink-0 mt-0.5 sm:mt-0" />
            <h4 className="font-semibold text-red-800 text-sm sm:text-base">Notification Services Disabled</h4>
          </div>
          <div className="text-xs sm:text-sm text-red-700 space-y-2">
            {!adminEnabled && (
              <p>
                Push notifications have been disabled by an administrator. You cannot enable or receive push notifications at this time.
              </p>
            )}
            {!emailEnabled && (
              <p>
                Email notifications have been disabled by an administrator. You cannot receive email notifications at this time.
              </p>
            )}
            <p className="mt-2">
              Contact your system administrator if you need these notification services enabled.
            </p>
          </div>
        </Card>
      )}

      {!adminSettingsLoading && emailEnabled && emailUnconfigured && (
        <SetupPrompt
          title="Email isn't set up"
          message="No email provider is configured on this server, so email notifications can't be sent."
          settingsPath={SETUP_PATHS.email}
          actionLabel="Set up email"
        />
      )}

      {/* About Notifications - Only show when at least one service is enabled */}
      {!adminSettingsLoading && (adminEnabled || emailEnabled) && (
        <Card className="p-4 sm:p-6 bg-blue-50 border-blue-200">
          <h4 className="font-semibold text-white mb-2 text-sm sm:text-base">About Notifications</h4>
          <div className="text-xs sm:text-sm text-white space-y-2">
            {adminEnabled && (
              <>
                <p>
                  • <strong>iOS Safari users:</strong> Must add to home screen - push notifications don't work in regular Safari
                </p>
                <p>
                  • Each device needs to enable push notifications separately
                </p>
              </>
            )}
          </div>
        </Card>
      )}

      {/* iOS Safari Help Card - Only show when admin enabled and notifications not supported on iOS Safari */}
      {!adminSettingsLoading && adminEnabled && !supported && /iPad|iPhone|iPod/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent) && (
        <Card className="p-4 sm:p-6 bg-blue-50 border-blue-200">
          <div className="flex items-start sm:items-center gap-2 sm:gap-3 mb-3">
            <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-blue-600 flex-shrink-0 mt-0.5 sm:mt-0" />
            <h4 className="font-semibold text-blue-800 text-sm sm:text-base">Enable Notifications on iOS Safari</h4>
          </div>
          <div className="text-xs sm:text-sm text-blue-700 space-y-2">
            <p className="font-medium">
              iOS Safari requires this app to be added to your home screen for push notifications to work.
            </p>
            <div className="space-y-1">
              <p className="font-medium">Follow these steps:</p>
              <ol className="list-decimal list-inside space-y-1.5 sm:space-y-1 ml-1 sm:ml-2">
                <li>Tap the <strong>Share</strong> button (square with arrow) at the bottom of Safari</li>
                <li>Scroll down and tap <strong>"Add to Home Screen"</strong></li>
                <li>Tap <strong>"Add"</strong> in the top right</li>
                <li>Open the app from your home screen (not Safari)</li>
                <li>Return to this notification settings page</li>
              </ol>
            </div>
            <p className="text-[11px] sm:text-xs mt-3 font-medium text-blue-600">
              💡 This is required by Apple - regular Safari browsing doesn't support push notifications.
            </p>
          </div>
        </Card>
      )}

      {/* Push Notification Status Card - Only show when admin enabled */}
      {!adminSettingsLoading && adminEnabled && (
        <Card className="p-4 sm:p-6">
        <div className="flex items-center gap-2 sm:gap-3 mb-4">
          <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600" />
          <h3 className="text-base sm:text-lg font-semibold text-white">This Device</h3>
        </div>

        <div className="flex items-start sm:items-center gap-2 sm:gap-3 mb-4">
          <div className="flex-shrink-0 mt-0.5 sm:mt-0">
            {getStatusIcon()}
          </div>
          <div className="min-w-0 flex-1">
            <p className={`font-medium text-sm sm:text-base ${getStatusColor()}`}>
              {getStatusText()}
            </p>
            {error && (
              <p className="text-xs sm:text-sm text-red-600 mt-1 break-words">{error}</p>
            )}
          </div>
        </div>

        {/* Action Buttons - Stack on mobile, wrap on desktop */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-3 mt-4">
          {canSubscribe && (
            <Button
              onClick={handleSubscribe}
              disabled={loading}
              className="bg-green-600 hover:bg-green-700 w-full sm:w-auto min-h-[44px] sm:min-h-0"
            >
              <Bell className="w-4 h-4 mr-2" />
              {loading ? 'Enabling...' : 'Enable Notifications'}
            </Button>
          )}

          {needsPermission && (
            <Button
              onClick={handleSubscribe}
              disabled={loading}
              className="bg-blue-600 hover:bg-blue-700 w-full sm:w-auto min-h-[44px] sm:min-h-0"
            >
              <Bell className="w-4 h-4 mr-2" />
              {loading ? 'Requesting...' : 'Allow Notifications'}
            </Button>
          )}

          {subscribed && (
            <>
              <Button
                onClick={handleUnsubscribe}
                disabled={loading}
                variant="secondary"
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
              >
                <BellOff className="w-4 h-4 mr-2" />
                {loading ? 'Disabling...' : 'Disable Notifications'}
              </Button>

              {/* Secondary actions row on mobile */}
              <div className="flex gap-2 w-full sm:w-auto">
                <Button
                  onClick={handleTestNotification}
                  disabled={testLoading}
                  variant="secondary"
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0"
                >
                  <MessageBubble className="w-4 h-4 mr-2" />
                  {testLoading ? 'Sending...' : 'Send Test'}
                </Button>

                <Button
                  onClick={handleRefreshSubscription}
                  disabled={loading}
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] sm:min-h-0 px-3"
                >
                  <RefreshCw className="w-4 h-4 sm:mr-2" />
                  <span className="hidden sm:inline text-xs">Refresh</span>
                </Button>
              </div>
            </>
          )}

          {error && (
            <Button
              onClick={clearError}
              variant="secondary"
              size="sm"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0"
            >
              Clear Error
            </Button>
          )}
        </div>
        </Card>
      )}

      {/* Notification Preferences Card - Always show when at least one service is enabled */}
      {!adminSettingsLoading && (adminEnabled || emailEnabled) && (
        <Card className="p-4 sm:p-6">
          <div className="flex items-center gap-2 sm:gap-3 mb-4">
            <Bell className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600" />
            <h3 className="text-base sm:text-lg font-semibold text-white">Notification Preferences</h3>
          </div>

          <div className="space-y-3 sm:space-y-4">
            <NotificationTypeToggle
              pushEnabled={preferences.notify_on_my_requests}
              emailEnabled={preferences.email_on_my_requests}
              onPushChange={(enabled) => handlePreferenceChange('notify_on_my_requests', enabled)}
              onEmailChange={(enabled) => handlePreferenceChange('email_on_my_requests', enabled)}
              label="My Request Updates"
              description="Get notified when you submit requests and when they are approved, rejected, or updated"
              pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
              emailDisabled={!emailEnabled || emailUnconfigured || preferencesLoading || preferencesSaving}
            />

            <NotificationTypeToggle
              pushEnabled={preferences.notify_on_media_available}
              emailEnabled={preferences.email_on_media_available}
              onPushChange={(enabled) => handlePreferenceChange('notify_on_media_available', enabled)}
              onEmailChange={(enabled) => handlePreferenceChange('email_on_media_available', enabled)}
              label="Media Available"
              description="Get notified when your requested movies or TV shows become available on Plex"
              pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
              emailDisabled={!emailEnabled || emailUnconfigured || preferencesLoading || preferencesSaving}
            />

            {/* Taste profile updates — push only (no email channel) */}
            <NotificationTypeToggle
              pushEnabled={preferences.notify_on_taste_profile_updated}
              emailEnabled={false}
              onPushChange={(enabled) => handlePreferenceChange('notify_on_taste_profile_updated', enabled)}
              onEmailChange={() => {}}
              label="Taste Profile Updates"
              description="Get notified when your personalized taste profile is refreshed with new insights"
              pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
              emailDisabled={true}
              showEmail={false}
            />

            {/* Admin-only new requests notification setting */}
            {user?.isAdmin && (
              <NotificationTypeToggle
                pushEnabled={preferences.notify_on_new_requests}
                emailEnabled={preferences.email_on_new_requests}
                onPushChange={(enabled) => handlePreferenceChange('notify_on_new_requests', enabled)}
                onEmailChange={(enabled) => handlePreferenceChange('email_on_new_requests', enabled)}
                label="New Requests"
                description="Get notified when users submit new requests for approval (admin-only)"
                pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
                emailDisabled={!emailEnabled || emailUnconfigured || preferencesLoading || preferencesSaving}
                adminOnly
              />
            )}

            {/* Admin-only torrent notification setting */}
            {user?.isAdmin && (
              <NotificationTypeToggle
                pushEnabled={preferences.notify_on_torrent_available}
                emailEnabled={preferences.email_on_torrent_available}
                onPushChange={(enabled) => handlePreferenceChange('notify_on_torrent_available', enabled)}
                onEmailChange={(enabled) => handlePreferenceChange('email_on_torrent_available', enabled)}
                label="Torrent Available"
                description="Get notified when torrents become available for requested movies (admin-only)"
                pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
                emailDisabled={!emailEnabled || emailUnconfigured || preferencesLoading || preferencesSaving}
                adminOnly
              />
            )}

            {/* Admin-only server health alerts — push only; a push alert is
                also emailed when push itself breaks (healthCheckService). */}
            {user?.isAdmin && (
              <NotificationTypeToggle
                pushEnabled={preferences.notify_on_admin_health}
                emailEnabled={false}
                onPushChange={(enabled) => handlePreferenceChange('notify_on_admin_health', enabled)}
                onEmailChange={() => {}}
                label="Server Health"
                description="Get notified when a server health check has a problem, when it's fixed, and when Plex matches a download to the wrong movie (admin-only)"
                pushDisabled={!adminEnabled || !subscribed || preferencesLoading || preferencesSaving}
                emailDisabled={true}
                showEmail={false}
                adminOnly
              />
            )}

            {/* Divider before newsletter section */}
            <div className="border-t border-gray-700 pt-3 sm:pt-4 mt-3 sm:mt-4">
              <h4 className="text-xs sm:text-sm font-medium text-gray-400 mb-3">Newsletter</h4>
            </div>

            {/* Newsletter subscription toggle - email only, no push option */}
            <NotificationTypeToggle
              pushEnabled={false}
              emailEnabled={preferences.email_newsletter}
              onPushChange={() => {}}
              onEmailChange={(enabled) => handlePreferenceChange('email_newsletter', enabled)}
              label="Weekly Newsletter"
              description="Receive a weekly email featuring recently added content and recommendations"
              pushDisabled={true}
              emailDisabled={!emailEnabled || emailUnconfigured || preferencesLoading || preferencesSaving}
              showPush={false}
            />

          </div>

          {preferencesLoading && (
            <p className="text-xs sm:text-sm text-gray-500 mt-4">Loading preferences...</p>
          )}

          {preferencesSaving && (
            <p className="text-xs sm:text-sm text-blue-600 mt-4">Saving preferences...</p>
          )}
        </Card>
      )}

      {/* Device Management - Show when push notifications are enabled, regardless of current device subscription */}
      {!adminSettingsLoading && adminEnabled && (
        <DeviceManager refreshKey={deviceRefreshKey} />
      )}

    </div>
  );
}