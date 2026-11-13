import React, { useState, useEffect } from 'react';
import { ToggleLeft, Zap, Shield, Ban, AlertTriangle } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingFieldList } from './SettingFieldList';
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
      };
    } else if (sectionType === 'section_management') {
      return {
        id: 'section_management',
        title: 'Section Management',
        icon: <ToggleLeft className="h-6 w-6 text-blue-400" />,
        description: 'Manage homepage sections and content visibility',
      };
    } else if (sectionType === 'content_filtering') {
      return {
        id: 'content_filtering',
        title: 'Content Filtering',
        icon: <Shield className="h-6 w-6 text-red-400" />,
        description: 'What people can find. Blocked movies never appear in search and cannot be requested.',
      };
    } else if (sectionType === 'monitoring') {
      return {
        id: 'monitoring',
        title: 'Error Monitoring',
        icon: <AlertTriangle className="h-6 w-6 text-orange-400" />,
        description: 'Optional. Sends errors and performance data to your own Sentry project.',
      };
    } else {
      return {
        id: 'security',
        title: 'Security & Audit Logging',
        icon: <Shield className="h-6 w-6 text-yellow-400" />,
        description: 'Records sign-ins, searches and requests so admins can review them in User Admin.',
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
        Blocked movies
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
        {/* Settings Fields: master toggles first, rarely needed ones under Advanced */}
        <SettingFieldList
          settings={[...settings].sort((a, b) => {
            const first = sectionType === 'monitoring' ? 'sentry_enabled'
              : sectionType === 'security' ? 'audit_logging_enabled' : null;
            if (first && a.key === first) return -1;
            if (first && b.key === first) return 1;
            return 0;
          })}
          formData={formData}
          onSettingChange={onSettingChange}
          columns={1}
          disabled={(setting) => {
            const current = (key: string) => formData[key] !== undefined
              ? formData[key] === 'true'
              : settings.find(s => s.key === key)?.value === 'true';
            // IP tracking and retention only apply while audit logging is on.
            if (sectionType === 'security' &&
                (setting.key === 'audit_track_ip_addresses' || setting.key === 'audit_data_retention_days')) {
              return !!loading || !current('audit_logging_enabled');
            }
            // Every Sentry field depends on the Sentry switch.
            if (sectionType === 'monitoring' && setting.key !== 'sentry_enabled') {
              return !!loading || !current('sentry_enabled');
            }
            return !!loading;
          }}
        />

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