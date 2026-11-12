import React, { useState, useEffect, useMemo } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { AlertCircle } from '../../../shared/components/ui/icons';
import { Card } from '../../../shared/components/ui/Card';
import { useAuth } from '../../authentication/AuthContext';
import { api } from '../../../shared/utils/api';
import apiClient from '../../../shared/utils/apiClient';

// Import settings components
import { SettingsContainer } from '../components';
import { SettingsSectionRenderer } from '../components/SettingsSectionRenderer';
import { SetupReminderBanner } from '../components/SetupReminderBanner';
import { SettingsOverview } from '../components/SettingsOverview';
import { SettingsSaveBar } from '../components/SettingsSaveBar';
import { SettingHighlighter } from '../components/SettingHighlighter';
import { PageSaveProvider, usePageSaveRegistry } from '../save/PageSaveContext';
import { getDirtyKeys } from '../save/dirtyKeys';

// Import category configuration and utilities
import { categories, CategoryId, SectionId, LEGACY_SECTION_ROUTES, sectionPath, getSectionForSetting, getSectionById } from '../config/categories';
import { getSettingsForSection } from '../utils/settingsGrouping';

// Import types
import {
  Setting,
  SettingUpdate,
  JackettStatus,
  PutioStatus,
  AvailabilityStatus
} from '../../../shared/types/settings';

/**
 * Home shelf switches, order and titles save through PUT /api/settings/sections
 * (the shelves page registers its own pending save), never the generic save.
 */
const SECTION_MANAGED_KEYS = new Set([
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
  'enable_for_you',
  'enable_request_statistics',
  'enable_curated_lists_promo',
]);
const isSectionManaged = (key: string) => SECTION_MANAGED_KEYS.has(key) || key.startsWith('section_title_');

export const SettingsPage: React.FC = () => {
  const params = useParams<{ category?: string; section?: string }>();
  
  // State management
  const [settings, setSettings] = useState<Setting[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [formData, setFormData] = useState<{ [key: string]: string }>({});
  const pendingSaves = usePageSaveRegistry();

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

  // API Functions
  /** `quiet` refreshes after a save without unmounting the page behind a skeleton. */
  const fetchSettings = async (quiet = false) => {
    try {
      if (!quiet) setLoading(true);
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

  // What was last loaded, to tell which fields changed.
  const savedValues = useMemo(() => {
    const values: Record<string, string> = {};
    settings.forEach(setting => { values[setting.key] = setting.value || ''; });
    return values;
  }, [settings]);

  const dirtyKeys = useMemo(
    () => getDirtyKeys(formData, savedValues, isSectionManaged),
    [formData, savedValues]
  );
  const changeCount = dirtyKeys.length + pendingSaves.dirtyIds.length;

  // Warn before a reload or tab close drops unsaved edits.
  useEffect(() => {
    if (changeCount === 0) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changeCount]);

  const handleSave = async () => {
    try {
      setSaving(true);
      setError(null);
      setSuccess(null);

      // Only what changed. Sending every key used to write back stale values
      // for anything another tab or page had changed in the meantime.
      const updates: SettingUpdate[] = dirtyKeys.map(key => ({ key, value: formData[key] }));
      if (updates.length > 0) await api.updateSettings(updates);
      await pendingSaves.saveAll();

      await fetchSettings(true);
      setSuccessWithTimeout('Saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    setFormData({ ...savedValues });
    pendingSaves.discardAll();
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

  const category = currentCategoryId ? categories.find(c => c.id === currentCategoryId) : undefined;
  const section = category?.sections.find(s => s.id === currentSectionId);

  if (currentSectionId && !section) {
    // Links from before the reorganization: /settings/<old category>/<old page>.
    const legacy = LEGACY_SECTION_ROUTES[currentSectionId];
    if (legacy) {
      return <Navigate to={sectionPath(legacy.category, legacy.section)} replace />;
    }
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <Card className="p-8 text-center bg-plex-dark border-red-600">
          <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-white mb-2">Page not found</h2>
          <p className="text-gray-300">That settings page does not exist.</p>
        </Card>
      </div>
    );
  }

  const activeSectionId = section?.id;
  const otherPages = Array.from(new Set(
    dirtyKeys
      .map(key => getSectionForSetting(key, settings.find(s => s.key === key)?.category ?? ''))
      .filter((id): id is SectionId => !!id && id !== activeSectionId)
  )).map(id => getSectionById(id)?.name ?? id);

  const saveBar = (
    <SettingsSaveBar
      count={changeCount}
      otherPages={otherPages}
      saving={saving}
      onSave={() => void handleSave()}
      onDiscard={handleDiscard}
    />
  );

  if (!category || !section) {
    return (
      <div className="min-h-screen bg-plex-black">
        <SettingsContainer
          loading={false}
          error={error}
          success={success}
          settings={settings}
          sectionName="Settings"
          description="Everything Drovie can be set to, grouped the way you set it up."
        >
          <SettingsOverview />
        </SettingsContainer>
        {saveBar}
      </div>
    );
  }

  const sectionSettings = getSettingsForSection(settings, section.id);

  return (
    <PageSaveProvider value={pendingSaves.value}>
      <div className="min-h-screen bg-plex-black pb-24">
        <SettingsContainer
          loading={loading}
          error={error}
          success={success}
          sectionName={section.name}
          description={section.description}
          groupName={category.name}
          activeCategory={category.id}
          activeSection={section.id}
          settings={settings}
        >
          <div id={`section-${section.id}`}>
            <SettingHighlighter ready={!loading} />
            <SetupReminderBanner sectionId={section.id} />
            {sectionSettings.length === 0 && !section.alwaysRender ? (
              <p className="text-sm text-gray-400">Nothing to set here yet.</p>
            ) : (
              <SettingsSectionRenderer
                sectionId={section.id}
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
              />
            )}
          </div>
        </SettingsContainer>
        {saveBar}
      </div>
    </PageSaveProvider>
  );
};
