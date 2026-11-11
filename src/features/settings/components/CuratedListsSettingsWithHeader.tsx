import React from 'react';
import { List } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { Setting } from '../../../shared/types/settings';

interface CuratedListsSettingsWithHeaderProps {
  settings: Setting[];
  onSettingChange: (key: string, value: string) => void;
  formData: { [key: string]: string };
}

export const CuratedListsSettingsWithHeader: React.FC<CuratedListsSettingsWithHeaderProps> = ({
  settings,
  onSettingChange,
  formData
}) => {
  const enabledSetting = settings.find(s => s.key === 'curated_lists_enabled');
  const syncIntervalSetting = settings.find(s => s.key === 'curated_lists_sync_interval_hours');
  const perPageSetting = settings.find(s => s.key === 'curated_lists_per_page');

  const isEnabled = (formData[enabledSetting?.key || ''] || enabledSetting?.value) === 'true';

  return (
    <SettingsSection
      id="curated_lists"
      title="Curated Collections"
      icon={<List className="h-6 w-6 text-green-400" />}
      description="Configure curated movie collections from various sources including award winners, decades, and film festivals."
    >
      <h3 className="text-lg font-semibold text-white mb-4 flex items-center">
        <List className="h-5 w-5 mr-2" />
        Configuration
      </h3>
      
      <div className="space-y-4">
        {/* Master Switch */}
        {enabledSetting && (
          <div className="p-4 bg-green-900/20 border border-green-600/30 rounded-lg">
            <SettingField
              setting={{
                ...enabledSetting,
                description: '⚡ Master switch - Enables/disables the entire curated lists feature'
              }}
              value={formData[enabledSetting.key] || enabledSetting.value || ''}
              onChange={(value) => onSettingChange(enabledSetting.key, value)}
            />
          </div>
        )}

        {/* Conditional Settings - Only shown when enabled */}
        {isEnabled && (
          <>
            {syncIntervalSetting && (
              <SettingField
                setting={syncIntervalSetting}
                value={formData[syncIntervalSetting.key] || syncIntervalSetting.value || ''}
                onChange={(value) => onSettingChange(syncIntervalSetting.key, value)}
              />
            )}

            {perPageSetting && (
              <SettingField
                setting={perPageSetting}
                value={formData[perPageSetting.key] || perPageSetting.value || ''}
                onChange={(value) => onSettingChange(perPageSetting.key, value)}
              />
            )}
          </>
        )}

        {/* Disabled State Message */}
        {!isEnabled && (
          <div className="p-4 bg-gray-900/50 border border-gray-700/50 rounded-lg">
            <p className="text-sm text-gray-400 italic">
              Enable curated lists above to configure additional settings.
            </p>
          </div>
        )}
      </div>

      <div className="mt-6 bg-blue-900/20 border border-blue-600/30 rounded p-4">
        <h4 className="font-medium text-blue-400 mb-2">Collection Management</h4>
        <p className="text-sm text-gray-300 mb-3">
          To manage individual collections (create, edit, delete, sync), use the "Manage Collections" button
          on the Browse Collections page. This requires admin privileges.
        </p>
        <p className="text-xs text-gray-400">
          The configuration above controls the overall feature behavior and applies to all curated lists.
        </p>
      </div>
    </SettingsSection>
  );
};