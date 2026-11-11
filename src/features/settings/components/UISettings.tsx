import React, { useState, useEffect } from 'react';
import { ToggleLeft, Zap, List, Shield, Ban, AlertTriangle } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { Button } from '../../../shared/components/ui/Button';
import { BlockedMoviesModal } from '../../../shared/components/modals/BlockedMoviesModal';
import { SettingsSectionProps } from '../../../shared/types/settings';
import api from '../../../shared/utils/apiClient';

interface UISettingsProps extends SettingsSectionProps {
  sectionType: 'feature_flags' | 'section_management' | 'content_filtering' | 'security' | 'monitoring';
  formData?: Record<string, string>;
  // Mobile drawer navigation - when provided, use navigation instead of modal
  onNavigateToBlockedMovies?: () => void;
}

export const UISettings: React.FC<UISettingsProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  sectionType,
  formData = {},
  onNavigateToBlockedMovies
}) => {
  const [isBlockedMoviesModalOpen, setIsBlockedMoviesModalOpen] = useState(false);
  const [blockedMoviesCount, setBlockedMoviesCount] = useState<number | null>(null);

  // Fetch blocked movies count for content filtering section
  useEffect(() => {
    if (sectionType === 'content_filtering') {
      const fetchCount = async () => {
        try {
          const movies = await api.getBlockedMovies();
          setBlockedMoviesCount(movies.length);
        } catch (err) {
          console.error('Failed to fetch blocked movies count:', err);
          setBlockedMoviesCount(0);
        }
      };
      fetchCount();
    }
  }, [sectionType]);

  // Refresh count when modal closes (in case movies were unblocked)
  const handleModalClose = () => {
    setIsBlockedMoviesModalOpen(false);
    if (sectionType === 'content_filtering') {
      api.getBlockedMovies()
        .then(movies => setBlockedMoviesCount(movies.length))
        .catch(() => {});
    }
  };

  // Handle opening blocked movies - use navigation on mobile, modal on desktop
  const handleOpenBlockedMovies = () => {
    if (onNavigateToBlockedMovies) {
      onNavigateToBlockedMovies();
    } else {
      setIsBlockedMoviesModalOpen(true);
    }
  };

  const getSectionConfig = () => {
    if (sectionType === 'feature_flags') {
      return {
        id: 'feature_flags',
        title: 'Feature Flags',
        icon: <Zap className="h-6 w-6 text-emerald-400" />,
        description: 'Enable or disable major application features',
        tipsBg: 'bg-emerald-900/20 border-emerald-600/30',
        tipsTitle: 'text-emerald-300',
        tipsText: 'text-emerald-200',
        tips: [
          '• Control availability of major features',
          '• Enable experimental functionality',
          '• Manage feature rollouts safely',
          '• Toggle comprehensive feature sets'
        ]
      };
    } else if (sectionType === 'section_management') {
      return {
        id: 'section_management',
        title: 'Section Management',
        icon: <ToggleLeft className="h-6 w-6 text-blue-400" />,
        description: 'Manage homepage sections and content visibility',
        tipsBg: 'bg-blue-900/20 border-blue-600/30',
        tipsTitle: 'text-blue-300',
        tipsText: 'text-blue-200',
        tips: [
          '• Control which sections appear on the homepage',
          '• Configure section titles and ordering',
          '• Enable/disable content discovery features',
          '• Customize user interface elements'
        ]
      };
    } else if (sectionType === 'content_filtering') {
      return {
        id: 'content_filtering',
        title: 'Content Filtering',
        icon: <Shield className="h-6 w-6 text-red-400" />,
        description: 'Configure content filtering and restrictions',
        tipsBg: 'bg-red-900/20 border-red-600/30',
        tipsTitle: 'text-red-300',
        tipsText: 'text-red-200',
        tips: [
          '• Filter adult content from search results',
          '• Set content rating restrictions',
          '• Configure genre filtering options',
          '• Manage blocked content lists'
        ]
      };
    } else if (sectionType === 'monitoring') {
      return {
        id: 'monitoring',
        title: 'Error Monitoring',
        icon: <AlertTriangle className="h-6 w-6 text-orange-400" />,
        description: 'Configure Sentry error tracking and performance monitoring',
        tipsBg: 'bg-orange-900/20 border-orange-600/30',
        tipsTitle: 'text-orange-300',
        tipsText: 'text-orange-200',
        tips: [
          '• Enable/disable Sentry error monitoring',
          '• Configure separate DSNs for frontend and backend',
          '• Adjust performance transaction sampling rate',
          '• Control which log levels are sent to Sentry'
        ]
      };
    } else {
      return {
        id: 'security',
        title: 'Security & Audit Logging',
        icon: <Shield className="h-6 w-6 text-yellow-400" />,
        description: 'Configure user activity logging and security settings',
        tipsBg: 'bg-yellow-900/20 border-yellow-600/30',
        tipsTitle: 'text-yellow-300',
        tipsText: 'text-yellow-200',
        tips: [
          '• Enable/disable user activity audit logging',
          '• Configure audit log retention policies',
          '• Control IP address tracking in audit logs',
          '• Monitor user authentication and actions'
        ]
      };
    }
  };

  const config = getSectionConfig();

  // Add action button for content filtering section (header button with count)
  const actions = sectionType === 'content_filtering' ? (
    <Button
      onClick={handleOpenBlockedMovies}
      variant="secondary"
      size="sm"
      className="flex items-center space-x-2"
    >
      <Ban className="h-4 w-4" />
      <span>
        Blocked Movies
        {blockedMoviesCount !== null && blockedMoviesCount > 0 && (
          <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-red-500/20 text-red-400 rounded-full">
            {blockedMoviesCount}
          </span>
        )}
      </span>
    </Button>
  ) : undefined;

  return (
    <>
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
        <div className="space-y-4">
          {/* Sort settings to put master toggles first */}
          {[...settings].sort((a, b) => {
            // For monitoring section, sentry_enabled should come first
            if (sectionType === 'monitoring') {
              if (a.key === 'sentry_enabled') return -1;
              if (b.key === 'sentry_enabled') return 1;
            }
            // For security section, audit_log_enabled should come first
            if (sectionType === 'security') {
              if (a.key === 'audit_log_enabled') return -1;
              if (b.key === 'audit_log_enabled') return 1;
            }
            return 0;
          }).map((setting) => {
            // For security section, disable IP tracking and retention when audit logging is disabled
            let isDisabled = loading;
            if (sectionType === 'security' &&
                (setting.key === 'audit_log_ip_tracking' || setting.key === 'audit_log_retention_days')) {
              const auditEnabled = formData['audit_log_enabled'] !== undefined ?
                formData['audit_log_enabled'] === 'true' :
                settings.find(s => s.key === 'audit_log_enabled')?.value === 'true';
              isDisabled = loading || !auditEnabled;
            }

            // For monitoring section, disable all other settings when sentry is disabled
            if (sectionType === 'monitoring' && setting.key !== 'sentry_enabled') {
              const sentryEnabled = formData['sentry_enabled'] !== undefined ?
                formData['sentry_enabled'] === 'true' :
                settings.find(s => s.key === 'sentry_enabled')?.value === 'true';
              isDisabled = loading || !sentryEnabled;
            }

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

        {/* Blocked Content Management Panel - Content Filtering only */}
        {sectionType === 'content_filtering' && (
          <div className="p-4 bg-red-900/20 border border-red-600/30 rounded-lg">
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center space-x-2 mb-2">
                  <Ban className="h-5 w-5 text-red-400" />
                  <h4 className="text-sm font-medium text-red-300">Blocked Content</h4>
                </div>
                <p className="text-xs text-red-200/80 mb-3">
                  Manage movies that have been blocked from search results and requests.
                  Blocked movies won't appear in search or be available for requests.
                </p>
                <div className="flex items-center space-x-4">
                  <Button
                    onClick={handleOpenBlockedMovies}
                    variant="secondary"
                    size="sm"
                    className="flex items-center space-x-2"
                  >
                    <List className="h-4 w-4" />
                    <span>Manage Blocked Movies</span>
                  </Button>
                  {blockedMoviesCount !== null && (
                    <span className="text-xs text-red-300/70">
                      {blockedMoviesCount === 0
                        ? 'No blocked movies'
                        : `${blockedMoviesCount} movie${blockedMoviesCount === 1 ? '' : 's'} blocked`}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Configuration Tips - Skip for Feature Flags, Content Filtering, and Security */}
        {sectionType !== 'feature_flags' && sectionType !== 'content_filtering' && sectionType !== 'security' && (
          <div className={`p-4 ${config.tipsBg} rounded-lg`}>
            <h4 className={`text-sm font-medium ${config.tipsTitle} mb-2`}>Configuration Tips</h4>
            <ul className={`text-xs ${config.tipsText} space-y-1`}>
              {config.tips.map((tip, index) => (
                <li key={index}>{tip}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SettingsSection>

      {/* Blocked Movies Modal */}
      <BlockedMoviesModal
        isOpen={isBlockedMoviesModalOpen}
        onClose={handleModalClose}
      />
    </>
  );
};