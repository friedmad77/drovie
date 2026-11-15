import React, { useState } from 'react';
import { Input } from '../../../shared/components/ui/Input';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { Eye, EyeOff } from '../../../shared/components/ui/icons';
import { Setting } from '../../../shared/types/settings';
import { settingLabel } from '../utils/settingLabel';
import { settingAnchorId } from '../utils/settingsSearch';

// Example values for fields where one helps. Everything else has no
// placeholder: an empty box reads better than one echoing the setting key.
const SETTING_PLACEHOLDERS: Record<string, string> = {
  email_app_url: 'https://requests.example.com',
  plex_server_url: 'http://192.168.1.100:32400',
  plex_public_url: 'https://app.plex.tv',
  jackett_url: 'http://jackett:9117',
  smtp_host: 'smtp.gmail.com',
  email_from_address: 'requests@example.com',
  resend_from_email: 'requests@yourdomain.com',
  torrent_exclude_terms: 'cam,ts,telesync',
  torrent_categories: '2000,5000',
  nas_movies_path: '/media/movies',
  nas_tv_path: '/media/tv',
  sentry_environment: 'production',
};

interface SettingFieldProps {
  setting: Setting;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * Help text sits under the control, not between label and control. In a
 * two-column grid each label is one line, so the inputs in a row line up no
 * matter how long either field's help is.
 */
const FieldHelp: React.FC<{ text?: string | null }> = ({ text }) =>
  text ? <p className="text-xs text-gray-400">{text}</p> : null;

const SettingFieldControl: React.FC<SettingFieldProps> = ({
  setting,
  value,
  onChange,
  disabled = false
}) => {
  const [showPassword, setShowPassword] = useState(false);
  // Determine if this setting should be a boolean toggle
  const isBoolean = setting.value === 'true' || setting.value === 'false' ||
    setting.key.startsWith('enable_') ||
    setting.key.startsWith('show_') ||
    setting.key.startsWith('is') ||
    setting.key.includes('_enabled') ||
    setting.key.includes('auto_') && !setting.key.includes('hours') && !setting.key.includes('minutes') && !setting.key.startsWith('torrent_auto_pick_') ||
    setting.key.includes('require_') ||
    setting.key.includes('filter_') ||
    setting.key.includes('notify_') ||
    setting.key === 'smtp_secure' ||
    setting.key === 'putio_auto_delete_after_download' ||
    setting.key === 'plex_auto_detection';

  const isPassword = setting.is_sensitive ||
    setting.key.toLowerCase().includes('password') ||
    setting.key.toLowerCase().includes('token') ||
    (setting.key.toLowerCase().includes('key') && !setting.key.toLowerCase().includes('keywords'));

  // Determine if this should be a range slider (for weight settings)
  const isRangeSlider = setting.key.includes('_weight') && setting.key.includes('scoring');

  // Determine if this is a numeric input with step (for size settings)
  const isNumericWithStep = (setting.key.includes('_size') || setting.key.includes('_size_gb')) &&
    (setting.key.includes('movie') || setting.key.includes('episode') || setting.key.includes('season'));

  // Dropdown options for specific settings
  const dropdownOptions: Record<string, { value: string; label: string }[]> = {
    'sentry_log_level': [
      { value: 'error', label: 'Error - Only capture errors' },
      { value: 'warning', label: 'Warning - Warnings and errors' },
      { value: 'info', label: 'Info - Info, warnings, and errors' }
    ],
    'torrent_auto_pick_movies': [
      { value: 'off', label: 'Off - an admin picks every release' },
      { value: 'auto_approved', label: 'Auto-approved users and admins' },
      { value: 'everyone', label: 'Everyone' }
    ],
    'torrent_auto_pick_tv': [
      { value: 'off', label: 'Off - an admin picks every release' },
      { value: 'auto_approved', label: 'Auto-approved users and admins' },
      { value: 'everyone', label: 'Everyone' }
    ],
    'torrent_screeners': [
      { value: 'allow', label: 'Allow' },
      { value: 'no_auto_pick', label: 'Allow, but never pick one automatically' },
      { value: 'skip', label: 'Skip' }
    ],
    'streaming_default_quality': [
      { value: 'auto', label: 'Auto - Adapts to network speed' },
      { value: '1080', label: '1080p - High quality (~12 Mbps)' },
      { value: '720', label: '720p - Medium quality (~4 Mbps)' },
      { value: '480', label: '480p - Low quality (~2 Mbps)' },
      { value: '360', label: '360p - Lowest quality (~1 Mbps)' }
    ]
  };

  const isDropdown = setting.key in dropdownOptions;

  if (isBoolean) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <label className="block text-sm font-medium text-white">
              {settingLabel(setting.key)}
            </label>
            {setting.description && (
              <p className="text-xs text-gray-400 mt-1">{setting.description}</p>
            )}
          </div>
          <Toggle
            enabled={value === 'true'}
            onChange={(enabled) => onChange(enabled ? 'true' : 'false')}
            label=""
            disabled={disabled}
          />
        </div>
      </div>
    );
  }

  // Range slider for weight settings
  if (isRangeSlider) {
    const numValue = parseInt(value) || 0;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="block text-sm font-medium text-white">
            {settingLabel(setting.key)}
          </label>
          <span className="text-sm font-semibold text-white">{numValue}%</span>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={numValue}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className="flex-1 h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
                       [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4
                       [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:cursor-pointer
                       [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full
                       [&::-moz-range-thumb]:bg-blue-500 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer"
          />
          <input
            type="number"
            min="0"
            max="100"
            value={numValue}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className="w-16 px-2 py-1 text-sm bg-gray-800 border border-gray-600 rounded text-white text-center
                       focus:border-blue-500 focus:ring-1 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
        <FieldHelp text={setting.description} />
      </div>
    );
  }

  // Numeric input with decimal support for size settings
  if (isNumericWithStep) {
    return (
      <div className="space-y-2">
        <label className="block text-sm font-medium text-white">
          {settingLabel(setting.key)}
        </label>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            step="0.1"
            min="0"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            placeholder="0.0"
            className="bg-gray-800 border-gray-600 text-white focus:border-blue-500 focus:ring-blue-500"
          />
          <span className="text-sm text-gray-400">GB</span>
        </div>
        <FieldHelp text={setting.description} />
      </div>
    );
  }

  // Dropdown select for specific settings
  if (isDropdown) {
    const options = dropdownOptions[setting.key];
    return (
      <div className="space-y-2">
        <label className="block text-sm font-medium text-white">
          {settingLabel(setting.key)}
        </label>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="w-full px-3 py-2 bg-gray-800 border border-gray-600 rounded-md text-white
                     focus:border-plex-orange focus:ring-1 focus:ring-plex-orange focus:outline-none
                     disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <FieldHelp text={setting.description} />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-white">
        {settingLabel(setting.key)}
      </label>
      <div className="relative">
        <Input
          type={isPassword && !showPassword ? 'password' : 'text'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder={isPassword ? '••••••••' : SETTING_PLACEHOLDERS[setting.key]}
          className="bg-gray-800 border-gray-600 text-white focus:border-plex-orange focus:ring-plex-orange pr-10"
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-white transition-colors"
            disabled={disabled}
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        )}
      </div>
      <FieldHelp text={setting.description} />
    </div>
  );
};

/** A setting's control, wrapped in the anchor that settings search jumps to. */
/** Notes older seed data left in descriptions that mean nothing to an admin. */
const STALE_NOTE = /\s*\((advanced\s*-\s*)?hidden from ui\)\s*$/i;

export const SettingField: React.FC<SettingFieldProps> = (props) => {
  const description = props.setting.description ? props.setting.description.replace(STALE_NOTE, '') : props.setting.description;
  return (
    <div id={settingAnchorId(props.setting.key)} className="scroll-mt-28 rounded-md">
      <SettingFieldControl {...props} setting={{ ...props.setting, description }} />
    </div>
  );
};

SettingField.displayName = 'SettingField';
