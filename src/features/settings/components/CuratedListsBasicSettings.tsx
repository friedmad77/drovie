import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { List } from '../../../shared/components/ui/icons';
import { SettingField } from './SettingField';
import { Setting } from '../../../shared/types/settings';

interface CuratedListsBasicSettingsProps {
  settings: Setting[];
  onSettingChange: (key: string, value: string) => void;
}

export const CuratedListsBasicSettings: React.FC<CuratedListsBasicSettingsProps> = ({
  settings,
  onSettingChange
}) => {
  const enabledSetting = settings.find(s => s.key === 'curated_lists_enabled');
  const syncIntervalSetting = settings.find(s => s.key === 'curated_lists_sync_interval_hours');
  const perPageSetting = settings.find(s => s.key === 'curated_lists_per_page');

  return (
    <Card>
      <div className="p-6">
        <h3 className="text-lg font-semibold text-white mb-4 flex items-center">
          <List className="h-5 w-5 mr-2" />
          Curated Collections Configuration
        </h3>
        
        <div className="space-y-4">
          {enabledSetting && (
            <SettingField
              setting={enabledSetting}
              value={enabledSetting.value || ''}
              onChange={(value) => onSettingChange(enabledSetting.key, value)}
            />
          )}

          {syncIntervalSetting && (
            <SettingField
              setting={syncIntervalSetting}
              value={syncIntervalSetting.value || ''}
              onChange={(value) => onSettingChange(syncIntervalSetting.key, value)}
            />
          )}

          {perPageSetting && (
            <SettingField
              setting={perPageSetting}
              value={perPageSetting.value || ''}
              onChange={(value) => onSettingChange(perPageSetting.key, value)}
            />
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
      </div>
    </Card>
  );
};