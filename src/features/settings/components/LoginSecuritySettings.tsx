import React, { useState } from 'react';
import { Shield, Video, Film, CheckCircle } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { Card } from '../../../shared/components/ui/Card';
import { SettingsSectionProps } from '../../../shared/types/settings';

interface LoginSecuritySettingsProps extends SettingsSectionProps {
  formData?: Record<string, string>;
}

interface DesignOption {
  value: 'default' | 'posters';
  label: string;
  description: string;
  icon: React.ReactNode;
}

const designOptions: DesignOption[] = [
  {
    value: 'default',
    label: 'Default',
    description: 'Animated video background with dark overlay',
    icon: <Video className="h-6 w-6" />
  },
  {
    value: 'posters',
    label: 'Posters',
    description: 'Sliding movie poster gallery with 3D perspective',
    icon: <Film className="h-6 w-6" />
  }
];

/**
 * Login & Security settings section
 * Currently contains only the login page design selection
 * Auto-saves when user selects a new design
 */
export const LoginSecuritySettings: React.FC<LoginSecuritySettingsProps> = ({
  onSettingChange,
  formData = {}
}) => {
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const currentDesign = formData['login_page_design'] || 'default';

  const handleDesignChange = async (value: string) => {
    // Don't do anything if already selected
    if (value === currentDesign) return;

    // Update local state immediately for responsiveness
    onSettingChange('login_page_design', value);

    // Save to backend
    try {
      setSaving(true);
      setSaveError(null);
      setSaveSuccess(false);

      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('authToken')}`,
        },
        body: JSON.stringify([
          { key: 'login_page_design', value }
        ]),
      });

      if (!response.ok) {
        throw new Error('Failed to save setting');
      }

      setSaveSuccess(true);
      // Clear success message after 2 seconds
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save');
      // Revert on error
      onSettingChange('login_page_design', currentDesign);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      id="login_security"
      title="Login & Security"
      icon={<Shield className="h-6 w-6 text-purple-400" />}
      description="Configure login page appearance and security settings"
    >
      <div className="space-y-6">
        {/* Login Page Design */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <label className="block text-sm font-medium text-white">
              Login Page Design
            </label>
            {saving && (
              <span className="text-sm text-gray-400">Saving...</span>
            )}
            {saveSuccess && (
              <span className="text-sm text-green-400 flex items-center gap-1">
                <CheckCircle className="h-4 w-4" />
                Saved
              </span>
            )}
            {saveError && (
              <span className="text-sm text-red-400">{saveError}</span>
            )}
          </div>
          <p className="text-sm text-gray-400 mb-4">
            Choose the background style for the login page
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {designOptions.map((option) => {
              const isSelected = currentDesign === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => handleDesignChange(option.value)}
                  disabled={saving}
                  className={`
                    relative p-4 rounded-lg border-2 transition-all text-left
                    ${saving ? 'opacity-50 cursor-not-allowed' : ''}
                    ${isSelected
                      ? 'border-plex-orange bg-plex-orange/10 ring-2 ring-plex-orange/30'
                      : 'border-plex-gray hover:border-plex-gray-light bg-plex-gray/30 hover:bg-plex-gray/50'
                    }
                  `}
                >
                  <div className="flex items-start space-x-3">
                    <div className={`p-2 rounded-lg ${isSelected ? 'bg-plex-orange/20 text-plex-orange' : 'bg-plex-gray text-gray-400'}`}>
                      {option.icon}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className={`font-medium ${isSelected ? 'text-plex-orange' : 'text-white'}`}>
                          {option.label}
                        </span>
                        {isSelected && (
                          <span className="text-plex-orange text-sm font-medium">Selected</span>
                        )}
                      </div>
                      <p className="text-sm text-gray-400 mt-1">
                        {option.description}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tips Card */}
        <Card className="p-4 bg-purple-900/20 border-purple-600/30">
          <h4 className="text-sm font-medium text-purple-300 mb-2">About Login Page Designs</h4>
          <ul className="text-sm text-purple-200 space-y-1">
            <li>• <strong>Default:</strong> Shows a looping video background with cinematic feel</li>
            <li>• <strong>Posters:</strong> Displays animated rows of recently requested movie posters</li>
            <li>• Changes take effect immediately for new visitors</li>
            <li>• Both designs include the same secure login form</li>
          </ul>
        </Card>
      </div>
    </SettingsSection>
  );
};

LoginSecuritySettings.displayName = 'LoginSecuritySettings';

export default LoginSecuritySettings;
