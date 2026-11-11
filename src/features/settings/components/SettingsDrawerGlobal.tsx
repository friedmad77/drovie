import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useUI } from '../../../shared/contexts/UIContext';
import { useAuth } from '../../authentication/AuthContext';
import { api } from '../../../shared/utils/api';
import { Setting, JackettStatus, PutioStatus, AvailabilityStatus } from '../../../shared/types/settings';
import { SettingsMobileDrawer } from './SettingsMobileDrawer';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

/**
 * Global settings drawer component that can be opened from any page
 * Renders the SettingsMobileDrawer and manages settings data loading and saving
 */
export const SettingsDrawerGlobal: React.FC = () => {
  const { state: { modals }, modals: { closeSettingsDrawer } } = useUI();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const { isMobile, isTablet } = useViewportDetection();

  // Settings data
  const [settings, setSettings] = useState<Setting[]>([]);
  const [formData, setFormData] = useState<{ [key: string]: string }>({});

  // Integration status
  const [jackettStatus, setJackettStatus] = useState<JackettStatus | null>(null);
  const [putioStatus, setPutioStatus] = useState<PutioStatus | null>(null);
  const [availabilityStatus, setAvailabilityStatus] = useState<AvailabilityStatus | null>(null);

  // Auto-save debounce
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingChangesRef = useRef<{ [key: string]: string }>({});

  const isOpen = modals.settingsDrawer.isOpen;

  // Load settings when drawer opens
  useEffect(() => {
    if (isOpen && isAdmin) {
      // Load settings
      api.getSettings()
        .then((data) => {
          const settingsData = data as Setting[];
          setSettings(settingsData);
          // Initialize formData from settings
          const initialFormData: { [key: string]: string } = {};
          settingsData.forEach(setting => {
            initialFormData[setting.key] = setting.value || '';
          });
          setFormData(initialFormData);
        })
        .catch(console.error);

      // Load integration statuses
      fetchJackettStatus();
      fetchPutioStatus();
      fetchAvailabilityStatus();
    }
  }, [isOpen, isAdmin]);

  // Fetch Jackett status
  const fetchJackettStatus = async () => {
    try {
      const status = await api.getJackettStatus();
      setJackettStatus(status as unknown as JackettStatus);
    } catch (error) {
      console.error('Failed to fetch Jackett status:', error);
    }
  };

  // Fetch Put.io status
  const fetchPutioStatus = async () => {
    try {
      const status = await api.getPutioStatus();
      setPutioStatus(status as unknown as PutioStatus);
    } catch (error) {
      console.error('Failed to fetch Put.io status:', error);
    }
  };

  // Fetch Plex availability status
  const fetchAvailabilityStatus = async () => {
    try {
      const response = await api.getPlexAvailabilityStatus();
      setAvailabilityStatus(response as unknown as AvailabilityStatus);
    } catch (error) {
      console.error('Failed to fetch availability status:', error);
    }
  };

  // Auto-save changes with debounce
  const saveChanges = useCallback(async (changes: { [key: string]: string }) => {
    try {
      const updates = Object.entries(changes).map(([key, value]) => ({
        key,
        value
      }));

      if (updates.length > 0) {
        await api.updateSettings(updates);
        // Refresh settings to get updated values
        const data = await api.getSettings();
        setSettings(data as Setting[]);
      }
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
  }, []);

  // Handle setting change with auto-save
  const handleSettingChange = useCallback((key: string, value: string) => {
    // Update local state immediately
    setFormData(prev => ({ ...prev, [key]: value }));

    // Track pending changes
    pendingChangesRef.current[key] = value;

    // Debounce save
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(() => {
      const changes = { ...pendingChangesRef.current };
      pendingChangesRef.current = {};
      saveChanges(changes);
    }, 500); // 500ms debounce
  }, [saveChanges]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        // Save any pending changes on unmount
        if (Object.keys(pendingChangesRef.current).length > 0) {
          saveChanges(pendingChangesRef.current);
        }
      }
    };
  }, [saveChanges]);

  // Test connection handlers using the API client
  const testJackettConnection = useCallback(async () => {
    const jackettUrl = formData['jackett_url'];
    const jackettApiKey = formData['jackett_api_key'];

    if (!jackettUrl || !jackettApiKey) {
      alert('Please enter both Jackett URL and API key before testing');
      return;
    }

    try {
      const result = await api.testJackett({
        url: jackettUrl,
        apiKey: jackettApiKey
      });
      alert(`Jackett connection successful! Version: ${(result as { version?: string }).version || 'Unknown'}`);
      fetchJackettStatus();
    } catch (error) {
      alert(`Jackett connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, [formData]);

  const testPutioConnection = useCallback(async () => {
    const oauthToken = formData['putio_oauth_token'];

    if (!oauthToken) {
      alert('Please enter Put.io OAuth token before testing');
      return;
    }

    try {
      await api.testPutio({ oauthToken });
      alert('Put.io connection successful!');
      fetchPutioStatus();
    } catch (error) {
      alert(`Put.io connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, [formData]);

  const testPlexConnection = useCallback(async () => {
    try {
      await api.testPlex();
      alert('Plex connection successful!');
      fetchAvailabilityStatus();
    } catch (error) {
      alert(`Plex connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, []);

  const testEmailConfig = useCallback(async (email: string) => {
    try {
      await api.testEmail({ email });
      alert(`Test email sent to ${email}!`);
    } catch (error) {
      alert(`Failed to send test email: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, []);

  const testSmtpEmail = useCallback(async (email: string) => {
    try {
      await api.testSmtpEmail({ email });
      alert(`SMTP test email sent to ${email}!`);
    } catch (error) {
      alert(`Failed to send SMTP test email: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, []);

  const testResendEmail = useCallback(async (email: string, templates?: string[]) => {
    try {
      await api.testResendEmail({ email, templates });
      alert(`Resend test email sent to ${email}!`);
    } catch (error) {
      alert(`Failed to send Resend test email: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, []);

  const clearCache = useCallback(async () => {
    try {
      await api.clearCache();
      alert('Cache cleared successfully!');
    } catch (error) {
      alert(`Failed to clear cache: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }, []);

  const handlePlexSyncStatusUpdate = useCallback((message: string) => {
    alert(message);
  }, []);

  // Only render on mobile/tablet
  if (!isMobile && !isTablet) {
    return null;
  }

  // Don't render if not admin
  if (!isAdmin) {
    return null;
  }

  return (
    <SettingsMobileDrawer
      isOpen={isOpen}
      onClose={closeSettingsDrawer}
      settings={settings}
      formData={formData}
      onSettingChange={handleSettingChange}
      jackettStatus={jackettStatus}
      putioStatus={putioStatus}
      availabilityStatus={availabilityStatus}
      onTestJackett={testJackettConnection}
      onTestPutio={testPutioConnection}
      onTestPlex={testPlexConnection}
      onTestEmail={testEmailConfig}
      onTestSmtpEmail={testSmtpEmail}
      onTestResendEmail={testResendEmail}
      onClearCache={clearCache}
      onRefreshPutioStatus={fetchPutioStatus}
      onPlexSyncStatusUpdate={handlePlexSyncStatusUpdate}
    />
  );
};
