import React from 'react';
import { Link } from 'react-router-dom';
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
  const perPageSetting = settings.find(s => s.key === 'curated_lists_per_page');

  const isEnabled = (formData[enabledSetting?.key || ''] || enabledSetting?.value) === 'true';

  return (
    <SettingsSection
      id="curated_lists"
      title="Curated Collections"
      icon={<List className="h-6 w-6 text-green-400" />}
      description="Collections group titles from award winners, decades, film festivals and Trakt lists."
      actions={
        <Link to="/list?manage=1" className="text-sm font-medium text-plex-orange hover:underline">
          Manage collections
        </Link>
      }
    >

      <div className="space-y-4">
        {/* Master Switch */}
        {enabledSetting && (
          <div className="p-4 bg-green-900/20 border border-green-600/30 rounded-lg">
            <SettingField
              setting={enabledSetting}
              value={formData[enabledSetting.key] || enabledSetting.value || ''}
              onChange={(value) => onSettingChange(enabledSetting.key, value)}
            />
          </div>
        )}

        {/* Conditional Settings - Only shown when enabled */}
        {isEnabled && (
          <>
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
              Turn on Collections to change these settings.
            </p>
          </div>
        )}
      </div>

    </SettingsSection>
  );
};