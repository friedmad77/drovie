import React from 'react';
import { Setting } from '../../../shared/types/settings';
import { SettingField } from './SettingField';
import { isAdvancedSetting } from '../config/advanced';

interface SettingFieldListProps {
  settings: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  /** A flag for every field, or per field. */
  disabled?: boolean | ((setting: Setting) => boolean);
  /** One column for long forms, two for short fields. */
  columns?: 1 | 2;
}

/**
 * Renders settings as fields, with the rarely needed ones (see ADVANCED_KEYS)
 * tucked under a closed "Advanced" disclosure at the end.
 */
export const SettingFieldList: React.FC<SettingFieldListProps> = ({
  settings,
  formData,
  onSettingChange,
  disabled = false,
  columns = 2
}) => {
  const grid = columns === 2 ? 'grid grid-cols-1 md:grid-cols-2 gap-6' : 'space-y-4';
  const basic = settings.filter(s => !isAdvancedSetting(s.key));
  const advanced = settings.filter(s => isAdvancedSetting(s.key));

  const field = (setting: Setting) => (
    <SettingField
      key={setting.id}
      setting={setting}
      value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
      onChange={(value) => onSettingChange(setting.key, value)}
      disabled={typeof disabled === 'function' ? disabled(setting) : disabled}
    />
  );

  return (
    <div className="space-y-6">
      {basic.length > 0 && <div className={grid}>{basic.map(field)}</div>}
      {advanced.length > 0 && (
        <details className="group rounded-lg border border-plex-gray-light/60 bg-black/20">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-gray-300 hover:text-white">
            Advanced
            <span className="ml-2 text-xs font-normal text-gray-500">
              {advanced.length === 1 ? '1 setting' : `${advanced.length} settings`} most servers never need to change
            </span>
          </summary>
          <div className={`px-4 pb-4 pt-1 ${grid}`}>{advanced.map(field)}</div>
        </details>
      )}
    </div>
  );
};

SettingFieldList.displayName = 'SettingFieldList';
