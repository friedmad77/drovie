import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, Settings } from '../../../shared/components/ui/icons';
import { Card } from '../../../shared/components/ui/Card';
import { useAuth } from '../../authentication/AuthContext';
import { api } from '../../../shared/utils/api';
import apiClient from '../../../shared/utils/apiClient';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

// Import settings components
import { SettingsContainer } from '../components';
import { SettingsSectionRenderer } from '../components/SettingsSectionRenderer';
import { SetupReminderBanner } from '../components/SetupReminderBanner';
import { SettingsMobileDrawer } from '../components/SettingsMobileDrawer';
import { SettingsFAB } from '../components/SettingsFAB';

// Import category configuration and utilities
import { categories, CategoryId, SectionId } from '../config/categories';
import { groupSettingsBySection, getSettingsForSection } from '../utils/settingsGrouping';

// Import types
import {
  Setting,
  SettingUpdate,
  JackettStatus,
  PutioStatus,
  AvailabilityStatus
} from '../../../shared/types/settings';

export const SettingsPage: React.FC = () => {
  const params = useParams<{ category?: string; section?: string }>();
  const { isMobile, isTablet } = useViewportDetection();
  
  // State management
  const [settings, setSettings] = useState<Setting[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [formData, setFormData] = useState<{ [key: string]: string }>({});
  const [activeSection, setActiveSection] = useState<string>('section_management');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Service status states
  const [jackettStatus, setJackettStatus] = useState<JackettStatus | null>(null);
  const [putioStatus, setPutioStatus] = useState<PutioStatus | null>(null);
  const [availabilityStatus, setAvailabilityStatus] = useState<AvailabilityStatus | null>(null);

  const { user } = useAuth();

  // Helper function to set success/error with auto-dismiss
  const setSuccessWithTimeout = (message: string) => {
    setSuccess(message);
    setTimeout(() => setSuccess(null), 3000);
  };

  const setErrorWithTimeout = (message: string) => {
    setError(message);
    setTimeout(() => setError(null), 3000);
  };

  // Initialize data on mount
  useEffect(() => {
    if (user?.isAdmin) {
      fetchSettings();
      fetchJackettStatus();
      fetchPutioStatus();
      fetchAvailabilityStatus();
    }
  }, [user?.isAdmin]);

  // Auto-open drawer on mobile when navigating to settings
  useEffect(() => {
    if ((isMobile || isTablet) && !params.category && !params.section && !loading) {
      setMobileDrawerOpen(true);
    }
  }, [isMobile, isTablet, params, loading]);

  // Group settings by new section structure
  const settingsBySection = groupSettingsBySection(settings);
  
  // Legacy mapping for backward compatibility with SettingsContainer
  const legacySettingsBySection: { [key: string]: Setting[] } = {
    'feature_flags': settingsBySection.feature_flags || [],
    'section_management': settingsBySection.homepage_management || [],
    'curated_lists': settingsBySection.curated_lists || [],
    'content_filtering': settingsBySection.content_filtering || [],
    'putio': settingsBySection.putio || [],
    'tmdb': settingsBySection.external_apis || [],
    'plex': settingsBySection.plex_server || [],
    'movie_availability': settingsBySection.torrent_availability || [],
    'jackett': settingsBySection.jackett || [],
    'torrents': settingsBySection.torrent_scoring || [],
    'email_config': settingsBySection.email_notifications || [],
    'push': settingsBySection.push_notifications || [],
    'audit_config': settingsBySection.security_audit || [],
    'security': settingsBySection.security_audit || [],
    'login_security': settingsBySection.login_security || [],
    'cache': settingsBySection.cache_management || []
  };

  // API Functions
  const fetchSettings = async () => {
    try {
      setLoading(true);
      const data = await api.getSettings() as Setting[];
      setSettings(data);
      
      const initialFormData: { [key: string]: string } = {};
      data.forEach((setting: Setting) => {
        initialFormData[setting.key] = setting.value || '';
      });
      setFormData(initialFormData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch settings');
    } finally {
      setLoading(false);
    }
  };

  const fetchJackettStatus = async () => {
    try {
      const response = await api.getJackettStatus();
      const status = response as unknown as JackettStatus;
      setJackettStatus(status as unknown as JackettStatus);
    } catch (err) {
      console.error('Error fetching Jackett status:', err);
    }
  };

  const fetchPutioStatus = async () => {
    try {
      const response = await api.getPutioStatus();
      const status = response as unknown as PutioStatus;
      setPutioStatus(status as unknown as PutioStatus);
    } catch (err) {
      console.error('Error fetching Put.io status:', err);
    }
  };


  const fetchAvailabilityStatus = async () => {
    try {
      const response = await api.getPlexAvailabilityStatus();
      const status = response as unknown as AvailabilityStatus;
      setAvailabilityStatus(status as unknown as AvailabilityStatus);
    } catch (err) {
      console.error('Error fetching availability status:', err);
    }
  };

  // Event handlers
  const handleSettingChange = (key: string, value: string) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      setError(null);
      setSuccess(null);

      // Filter out section-management keys — these are saved via the dedicated
      // PUT /api/settings/sections endpoint and must not be overwritten by the
      // general save which may hold stale values.
      const sectionManagedKeys = new Set([
        'homepage_section_order',
        'enable_trending_movies',
        'enable_featured_tv_shows',
        'enable_in_theaters',
        'enable_popular_people',
        'enable_streaming_movies',
        'enable_streaming_tv_shows',
        'enable_recently_added_tv_shows',
        'enable_recently_added',
        'enable_continue_watching',
        'enable_request_statistics',
        'enable_curated_lists_promo',
      ]);
      const updates: SettingUpdate[] = Object.entries(formData)
        .filter(([key]) => !sectionManagedKeys.has(key) && !key.startsWith('section_title_'))
        .map(([key, value]) => ({
          key,
          value
        }));

      await api.updateSettings(updates);

      setSuccess('Settings saved successfully!');
      await fetchSettings(); // Refresh settings
      
      // Clear success message after 3 seconds
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  // Test functions
  const testJackettConnection = async () => {
    try {
      setError(null);
      setSuccess(null);

      const jackettUrl = formData['jackett_url'];
      const jackettApiKey = formData['jackett_api_key'];

      if (!jackettUrl || !jackettApiKey) {
        setErrorWithTimeout('Please enter both Jackett URL and API key before testing');
        return;
      }

      const result = await api.testJackett({
        url: jackettUrl,
        apiKey: jackettApiKey
      });
      setSuccessWithTimeout(`Connection successful! Jackett version: ${(result as { version?: string }).version || 'Unknown'}`);
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Connection test failed');
    }
  };

  const testEmailConfig = async (email: string) => {
    try {
      setError(null);
      setSuccess(null);

      await api.testEmail({ email });
      setSuccessWithTimeout('Test email sent successfully!');
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Email test failed');
    }
  };

  const testSmtpEmail = async (email: string) => {
    try {
      setError(null);
      setSuccess(null);

      await apiClient.testSmtpEmail({ email });
      setSuccessWithTimeout('SMTP test email sent successfully!');
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'SMTP email test failed');
    }
  };

  const testResendEmail = async (email: string, templates?: string[]) => {
    try {
      setError(null);
      setSuccess(null);

      await apiClient.testResendEmail({ email, templates });
      const templateText = templates?.length === 1
        ? `${templates[0]} template`
        : `${templates?.length || 3} templates`;
      setSuccessWithTimeout(`Resend test email sent successfully! (${templateText})`);
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Resend email test failed');
    }
  };

  const clearCache = async () => {
    try {
      setError(null);
      setSuccess(null);

      await api.clearCache();
      setSuccessWithTimeout('Cache cleared successfully!');
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Failed to clear cache');
    }
  };


  const testPlexConnection = async () => {
    try {
      setError(null);
      setSuccess(null);

      await api.testPlex();
      setSuccessWithTimeout('Plex connection successful!');
      await fetchAvailabilityStatus(); // Refresh status
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Plex connection test failed');
    }
  };


  const testPutioConnection = async () => {
    try {
      setError(null);
      setSuccess(null);

      const oauthToken = formData['putio_oauth_token'];

      if (!oauthToken) {
        setErrorWithTimeout('Please enter Put.io OAuth token before testing');
        return;
      }

      await api.testPutio({ oauthToken });
      setSuccessWithTimeout('Put.io connection successful!');
      await fetchPutioStatus(); // Refresh status
    } catch (err) {
      setErrorWithTimeout(err instanceof Error ? err.message : 'Put.io connection test failed');
    }
  };

  // Access control
  if (!user?.isAdmin) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Access Denied</h2>
          <p className="text-gray-300">You need administrator privileges to access this page.</p>
        </Card>
      </div>
    );
  }

  // Get current section from route params
  const currentCategoryId = params.category as CategoryId | undefined;
  const currentSectionId = params.section as SectionId | undefined;

  // Find the section to display and get its name
  let sectionToDisplay: { categoryId: CategoryId; sectionId: SectionId } | null = null;
  let sectionName = 'Server Settings';
  if (currentCategoryId && currentSectionId) {
    const category = categories.find(c => c.id === currentCategoryId);
    if (category) {
      const section = category.sections.find(s => s.id === currentSectionId);
      if (section) {
        sectionToDisplay = { categoryId: currentCategoryId, sectionId: currentSectionId };
        sectionName = section.name;
      }
    }
  }

  // If invalid route, show error
  if (currentCategoryId && currentSectionId && !sectionToDisplay) {
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Section Not Found</h2>
          <p className="text-gray-300">The requested settings section does not exist.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-plex-black">
      <SettingsContainer
        loading={loading}
        saving={saving}
        error={error}
        success={success}
        activeSection={activeSection}
        settingsBySection={legacySettingsBySection}
        onSave={handleSave}
        onSetActiveSection={setActiveSection}
        settings={settings}
        sectionName={sectionName}
      >
        {/* Show welcome message when no section is selected (desktop edge case) */}
        {!sectionToDisplay && !isMobile && !isTablet && (
          <div className="text-center py-16">
            <div className="text-gray-400 mb-4">
              <Settings className="h-16 w-16 mx-auto opacity-50" />
            </div>
            <h2 className="text-xl font-semibold text-white mb-2">Select a Settings Section</h2>
            <p className="text-gray-400">
              Choose a category from the sidebar to view and configure settings.
            </p>
          </div>
        )}

        {/* Render only the current section (content replacement, not scroll) */}
        {sectionToDisplay && (() => {
          const sectionSettings = getSettingsForSection(settings, sectionToDisplay.sectionId);
          const shouldRender = sectionSettings.length > 0 ||
            sectionToDisplay.sectionId === 'plex_sync' ||
            sectionToDisplay.sectionId === 'push_notifications' ||
            sectionToDisplay.sectionId === 'notification_templates' ||
            sectionToDisplay.sectionId === 'login_security' ||
            sectionToDisplay.sectionId === 'cache_management' ||
            sectionToDisplay.sectionId === 'monitoring';

          if (!shouldRender) {
            return null;
          }

          return (
            <div id={`section-${sectionToDisplay.sectionId}`}>
              <SetupReminderBanner sectionId={sectionToDisplay.sectionId} />
              <SettingsSectionRenderer
                sectionId={sectionToDisplay.sectionId}
                settings={sectionSettings}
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
                onPlexSyncStatusUpdate={setSuccessWithTimeout}
                onSave={handleSave}
                saving={saving}
              />
            </div>
          );
        })()}
      </SettingsContainer>

      {/* Mobile: FAB and Drawer (managed at page level for better control) */}
      {(isMobile || isTablet) && (
        <>
          <SettingsFAB
            onClick={() => setMobileDrawerOpen(true)}
          />
          <SettingsMobileDrawer
            isOpen={mobileDrawerOpen}
            onClose={() => setMobileDrawerOpen(false)}
            settings={settings}
          />
        </>
      )}
    </div>
  );
};