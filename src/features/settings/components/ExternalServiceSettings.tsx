import React, { useState, useEffect, useCallback } from 'react';
import { Mail, Film, RefreshCw, ExternalLink } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { SettingsSectionProps } from '../../../shared/types/settings';
import apiClient from '../../../shared/utils/apiClient';
import { useAuth } from '../../authentication/AuthContext';

// Template options for Resend test emails
type ResendTemplateKey = 'mediaAvailableMovie' | 'mediaAvailableTV' | 'requestAck' | 'adminRequest' | 'requestRejected' | 'torrentAvailable';
const RESEND_TEMPLATE_OPTIONS: { key: ResendTemplateKey; label: string }[] = [
  { key: 'mediaAvailableMovie', label: 'Media Available (Movie)' },
  { key: 'mediaAvailableTV', label: 'Media Available (TV Show)' },
  { key: 'requestAck', label: 'Request Acknowledgment' },
  { key: 'adminRequest', label: 'Admin Notification' },
  { key: 'requestRejected', label: 'Request Rejected' },
  { key: 'torrentAvailable', label: 'Torrent Available (Admin)' },
];

interface ExternalServiceSettingsProps extends SettingsSectionProps {
  serviceType: 'email_config' | 'tmdb';
  onTestEmail?: (email: string) => Promise<void>;
  onTestSmtpEmail?: (email: string) => Promise<void>;
  onTestResendEmail?: (email: string, templates?: ResendTemplateKey[]) => Promise<void>;
  formData?: Record<string, string>;
}

export const ExternalServiceSettings: React.FC<ExternalServiceSettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  serviceType,
  onTestEmail,
  onTestSmtpEmail,
  onTestResendEmail,
  formData = {},
  onSave,
  saving
}) => {
  const { user } = useAuth();
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState(user?.email || '');
  const [resendDomains, setResendDomains] = useState<string[]>([]);
  const [loadingDomains, setLoadingDomains] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  // Template selection for Resend test emails - none selected by default
  const [selectedTemplates, setSelectedTemplates] = useState<ResendTemplateKey[]>([]);

  // Get the current email provider
  const currentProvider = formData['email_provider'] !== undefined
    ? formData['email_provider']
    : (settings.find(s => s.key === 'email_provider')?.value || 'smtp');

  // Get the current state of email notifications enabled (for email_config only)
  const isEmailNotificationsEnabled = serviceType === 'email_config'
    ? (formData['email_notifications_enabled'] !== undefined
        ? formData['email_notifications_enabled'] === 'true'
        : (settings.find(s => s.key === 'email_notifications_enabled')?.value === 'true'))
    : true;

  // Fetch Resend domains - only called manually via button or on provider switch
  const fetchResendDomains = useCallback(async () => {
    if (currentProvider !== 'resend') return;

    setLoadingDomains(true);
    setDomainError(null);
    try {
      const response = await apiClient.getResendDomains();
      setResendDomains(response.domains || []);
    } catch (err) {
      console.error('Failed to fetch Resend domains:', err);
      setDomainError('Failed to fetch verified domains. Check your API key.');
      setResendDomains([]);
    } finally {
      setLoadingDomains(false);
    }
  }, [currentProvider]);

  // Only fetch domains once when switching to Resend provider
  useEffect(() => {
    if (serviceType === 'email_config' && currentProvider === 'resend' && isEmailNotificationsEnabled && resendDomains.length === 0) {
      fetchResendDomains();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceType, currentProvider, isEmailNotificationsEnabled]);

  const handleTestEmail = async () => {
    if (!testEmailAddress.trim()) return;
    // For Resend, require at least one template selected
    if (currentProvider === 'resend' && selectedTemplates.length === 0) return;
    setTestingEmail(true);
    try {
      if (currentProvider === 'resend' && onTestResendEmail) {
        await onTestResendEmail(testEmailAddress, selectedTemplates);
      } else if (currentProvider === 'smtp' && onTestSmtpEmail) {
        await onTestSmtpEmail(testEmailAddress);
      } else if (onTestEmail) {
        await onTestEmail(testEmailAddress);
      }
    } finally {
      setTestingEmail(false);
    }
  };

  // Toggle template selection for Resend test emails
  const toggleTemplate = (key: ResendTemplateKey) => {
    setSelectedTemplates(prev =>
      prev.includes(key)
        ? prev.filter(t => t !== key)
        : [...prev, key]
    );
  };

  // Filter settings based on provider
  const getFilteredSettings = () => {
    if (serviceType !== 'email_config') return settings;

    // Common settings to always show
    const commonKeys = ['email_notifications_enabled', 'email_provider', 'server_name', 'email_app_url'];

    // SMTP-specific settings
    const smtpKeys = [
      'smtp_host', 'smtp_port', 'smtp_username', 'smtp_password', 'smtp_secure',
      'email_from_address', 'email_from_name',
      'email_delivery_user_request', 'email_delivery_admin_request', 'email_delivery_movie_available'
    ];

    // Resend-specific settings (templates are now rendered locally via React Email)
    const resendKeys = [
      'resend_api_key', 'resend_from_email', 'resend_from_name'
    ];

    return settings.filter(setting => {
      if (commonKeys.includes(setting.key)) return true;
      if (currentProvider === 'smtp' && smtpKeys.includes(setting.key)) return true;
      if (currentProvider === 'resend' && resendKeys.includes(setting.key)) return true;
      return false;
    });
  };

  const getSectionConfig = () => {
    if (serviceType === 'email_config') {
      return {
        id: 'email_config',
        title: 'Email Notifications',
        icon: <Mail className="h-6 w-6 text-indigo-400" />,
        description: 'Configure email notifications for movie requests',
        tipsBg: 'bg-indigo-900/20 border-indigo-600/30',
        tipsTitle: 'text-indigo-300',
        tipsText: 'text-indigo-200',
        tips: currentProvider === 'resend' ? [
          '• Enter your Resend API key from resend.com/api-keys',
          '• Click "Fetch Domains" to load your verified domains',
          '• Select your verified sending domain for From Email',
          '• Email templates are built-in and require no configuration',
          '• No SMTP configuration needed with Resend'
        ] : [
          '• Configure SMTP settings for sending notifications',
          '• Test email delivery with the test function',
          '• Ensure firewall allows SMTP connections',
          '• Use app-specific passwords for Gmail'
        ]
      };
    } else {
      return {
        id: 'tmdb',
        title: '3rd Party APIs',
        icon: <Film className="h-6 w-6 text-green-400" />,
        description: 'Configure third-party API integrations',
        tipsBg: 'bg-green-900/20 border-green-600/30',
        tipsTitle: 'text-green-300',
        tipsText: 'text-green-200',
        tips: [
          '• TMDB API key is required for movie search. Get your free API key from themoviedb.org.',
          '• OMDb API key is optional but recommended for Rotten Tomatoes ratings.',
          '• Trakt.tv API credentials are optional for "Popular on Streaming" section. Get them from trakt.tv/oauth/applications.',
          '• Fanart.tv API key is optional for high-quality clearLogo and square images on movies not in Plex. Get a free key at fanart.tv/get-an-api-key/',
          '• API keys enable movie metadata fetching and enhanced discovery features',
          '• Higher rate limits available with premium accounts'
        ]
      };
    }
  };

  const config = getSectionConfig();

  const actions = serviceType === 'email_config' ? (
    <div className="flex items-center space-x-3">
      <span className="text-sm text-gray-300">Enabled:</span>
      <button
        type="button"
        onClick={() => onSettingChange('email_notifications_enabled', isEmailNotificationsEnabled ? 'false' : 'true')}
        disabled={loading}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${
          isEmailNotificationsEnabled ? 'bg-indigo-600' : 'bg-gray-600'
        } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            isEmailNotificationsEnabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  ) : undefined;

  const filteredSettings = getFilteredSettings();

  return (
    <SettingsSection
      id={config.id}
      title={config.title}
      icon={config.icon}
      description={config.description}
      actions={actions}
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-6">
        {/* Settings Fields */}
        {(() => {
          // For email config, hide settings container when notifications are disabled
          if (serviceType === 'email_config' && !isEmailNotificationsEnabled) {
            return (
              <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                <p className="text-sm text-gray-400 text-center">
                  Enable Email Notifications to configure settings
                </p>
              </div>
            );
          }

          // Show normal settings when enabled (or for non-email sections)
          return (
            <>
              {/* Email Provider Toggle - Only for email_config */}
              {serviceType === 'email_config' && (
                <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                  <label className="block text-sm font-medium text-gray-300 mb-3">
                    Email Provider
                  </label>
                  <div className="flex space-x-3">
                    <button
                      type="button"
                      onClick={() => onSettingChange('email_provider', 'smtp')}
                      disabled={loading}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        currentProvider === 'smtp'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                      } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      SMTP
                    </button>
                    <button
                      type="button"
                      onClick={() => onSettingChange('email_provider', 'resend')}
                      disabled={loading}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                        currentProvider === 'resend'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                      } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      Resend
                    </button>
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    {currentProvider === 'resend'
                      ? 'Using Resend API for reliable email delivery. Configure your API key and templates below.'
                      : 'Using SMTP for direct email delivery. Configure your SMTP server settings below.'
                    }
                  </p>
                </div>
              )}

              {/* Resend Domain Fetch Button */}
              {serviceType === 'email_config' && currentProvider === 'resend' && (
                <div className="p-4 bg-purple-900/20 border border-purple-600/30 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-medium text-purple-300">Verified Domains</h4>
                    <Button
                      onClick={fetchResendDomains}
                      disabled={loadingDomains || loading}
                      variant="secondary"
                      size="sm"
                      className="flex items-center space-x-1"
                    >
                      <RefreshCw className={`h-4 w-4 ${loadingDomains ? 'animate-spin' : ''}`} />
                      <span>{loadingDomains ? 'Fetching...' : 'Fetch Domains'}</span>
                    </Button>
                  </div>
                  {domainError && (
                    <p className="text-xs text-red-400 mb-2">{domainError}</p>
                  )}
                  {resendDomains.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {resendDomains.map(domain => (
                        <span key={domain} className="px-2 py-1 bg-purple-900/40 text-purple-200 text-xs rounded">
                          {domain}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-purple-200">
                      {loadingDomains ? 'Loading...' : 'No verified domains found. Add and verify a domain in your Resend dashboard.'}
                    </p>
                  )}
                  <a
                    href="https://resend.com/domains"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center text-xs text-purple-400 hover:text-purple-300 mt-2"
                  >
                    <ExternalLink className="h-3 w-3 mr-1" />
                    Manage domains in Resend
                  </a>
                </div>
              )}

              {/* Settings Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {filteredSettings.filter(setting =>
                  // Filter out email_notifications_enabled and email_provider since they're now in the header
                  serviceType !== 'email_config' ||
                  (setting.key !== 'email_notifications_enabled' && setting.key !== 'email_provider')
                ).map((setting) => {
                  // Convert email delivery method settings to selection fields
                  if (setting.key.includes('email_delivery_')) {
                    return (
                      <div key={setting.id} className="space-y-2">
                        <label className="block text-sm font-medium text-gray-300">
                          {setting.description}
                        </label>
                        <select
                          value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || 'immediate')}
                          onChange={(e) => onSettingChange(setting.key, e.target.value)}
                          disabled={loading}
                          className="w-full px-3 py-2 bg-plex-gray border border-plex-gray-light rounded-md text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                        >
                          <option value="immediate">Immediate</option>
                          <option value="queued">Queued</option>
                        </select>
                      </div>
                    );
                  }

                  if (setting.key === 'server_name') {
                    return (
                      <div key={setting.id} className="space-y-2">
                        <label className="block text-sm font-medium text-gray-300">
                          Server name
                        </label>
                        <Input
                          type="text"
                          value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                          onChange={(e) => onSettingChange(setting.key, e.target.value)}
                          disabled={loading || saving}
                          placeholder="Plex Request"
                          maxLength={60}
                          className="bg-plex-gray border-plex-gray-light"
                        />
                        <p className="text-xs text-gray-400">
                          Shown to users in emails, the newsletter and the unsubscribe page, for example &quot;Dana&apos;s Plex&quot;. Leave blank to use the default.
                        </p>
                      </div>
                    );
                  }

                  // For email_app_url, show with restart warning
                  if (setting.key === 'email_app_url') {
                    return (
                      <div key={setting.id} className="space-y-2">
                        <label className="block text-sm font-medium text-gray-300">
                          {setting.description}
                        </label>
                        <Input
                          type="url"
                          value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                          onChange={(e) => onSettingChange(setting.key, e.target.value)}
                          disabled={loading || saving}
                          placeholder="https://yourdomain.com/plex"
                          className="bg-plex-gray border-plex-gray-light"
                        />
                        <p className="text-xs text-yellow-400">
                          ⚠️ Used for image URLs in emails. Must be publicly accessible.
                        </p>
                      </div>
                    );
                  }

                  // For Resend from_email, show as dropdown if domains are available
                  if (setting.key === 'resend_from_email' && resendDomains.length > 0) {
                    const currentValue = formData[setting.key] !== undefined
                      ? formData[setting.key]
                      : (setting.value || '');

                    return (
                      <div key={setting.id} className="space-y-2">
                        <label className="block text-sm font-medium text-gray-300">
                          {setting.description}
                        </label>
                        <Input
                          type="email"
                          value={currentValue}
                          onChange={(e) => onSettingChange(setting.key, e.target.value)}
                          disabled={loading}
                          placeholder={`notifications@${resendDomains[0] || 'yourdomain.com'}`}
                          className="bg-plex-gray border-plex-gray-light"
                        />
                        <p className="text-xs text-gray-400">
                          Use an email from one of your verified domains: {resendDomains.join(', ')}
                        </p>
                      </div>
                    );
                  }

                  // Regular setting field for all other settings
                  return (
                    <SettingField
                      key={setting.id}
                      setting={setting}
                      value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
                      onChange={(value) => onSettingChange(setting.key, value)}
                      disabled={loading}
                    />
                  );
                })}
              </div>
            </>
          );
        })()}

        {/* Configuration Tips */}
        {(serviceType !== 'email_config' || isEmailNotificationsEnabled) && (
          <div className={`p-4 ${config.tipsBg} rounded-lg`}>
            <h4 className={`text-sm font-medium ${config.tipsTitle} mb-2`}>Configuration Tips</h4>
            <ul className={`text-xs ${config.tipsText} space-y-1`}>
              {config.tips.map((tip, index) => (
                <li key={index}>{tip}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Test Email Section - Moved to bottom for email config */}
        {serviceType === 'email_config' && isEmailNotificationsEnabled && (
          <div className="p-4 bg-indigo-900/20 border border-indigo-600/30 rounded-lg">
            <h4 className="text-sm font-medium text-indigo-300 mb-3">
              Test {currentProvider === 'resend' ? 'Resend' : 'SMTP'} Email Delivery
            </h4>

            {/* Template selection for Resend */}
            {currentProvider === 'resend' && (
              <div className="mb-4">
                <label className="block text-xs font-medium text-indigo-200 mb-2">
                  Templates to include in test:
                </label>
                <div className="flex flex-wrap gap-3">
                  {RESEND_TEMPLATE_OPTIONS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center space-x-2 cursor-pointer group"
                    >
                      <input
                        type="checkbox"
                        checked={selectedTemplates.includes(key)}
                        onChange={() => toggleTemplate(key)}
                        disabled={loading}
                        className="h-4 w-4 rounded border-gray-600 bg-gray-700 text-indigo-500 focus:ring-indigo-500 focus:ring-offset-0"
                      />
                      <span className="text-sm text-gray-300 group-hover:text-white">
                        {label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center space-x-2">
              <Input
                type="email"
                placeholder="test@example.com"
                value={testEmailAddress}
                onChange={(e) => setTestEmailAddress(e.target.value)}
                className="flex-1 bg-plex-gray border-plex-gray-light"
              />
              <Button
                onClick={handleTestEmail}
                disabled={testingEmail || loading || !testEmailAddress.trim() || (currentProvider === 'resend' && selectedTemplates.length === 0)}
                variant="secondary"
                size="sm"
              >
                {testingEmail ? 'Sending...' : 'Send Test Email'}
              </Button>
            </div>
            <p className="text-xs text-indigo-200 mt-2">
              {currentProvider === 'resend'
                ? `Send ${selectedTemplates.length === 3 ? 'all templates' : `${selectedTemplates.length} template${selectedTemplates.length !== 1 ? 's' : ''}`} to verify your Resend configuration.`
                : 'Send a test email to verify your SMTP configuration is working correctly.'}
            </p>
          </div>
        )}

        {/* Save Button for email settings */}
        {serviceType === 'email_config' && onSave && (
          <div className="pt-4 border-t border-gray-700">
            <Button
              onClick={onSave}
              disabled={saving || loading}
              variant="primary"
              className="w-full sm:w-auto"
            >
              {saving ? 'Saving...' : 'Save Email Settings'}
            </Button>
          </div>
        )}
      </div>
    </SettingsSection>
  );
};
