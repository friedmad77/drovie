import React from 'react';
import { SettingField } from './SettingField';
import { Setting } from '../../../shared/types/settings';

interface FieldCardProps {
  title: string;
  description?: string;
  keys: string[];
  settings: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
}

/** A dark card with the named settings in order. Keys with no row are skipped. */
export const FieldCard: React.FC<FieldCardProps> = ({
  title, description, keys, settings, formData, onSettingChange, loading = false
}) => {
  const rows = keys
    .map(key => settings.find(s => s.key === key))
    .filter((s): s is Setting => !!s);
  if (rows.length === 0) return null;
  return (
    <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">{title}</h3>
        {description && <p className="text-sm text-gray-400 mt-1">{description}</p>}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {rows.map(setting => (
          <SettingField
            key={setting.id}
            setting={setting}
            value={formData[setting.key] !== undefined ? formData[setting.key] : (setting.value || '')}
            onChange={(value) => onSettingChange(setting.key, value)}
            disabled={loading}
          />
        ))}
      </div>
    </div>
  );
};

FieldCard.displayName = 'FieldCard';

interface GeneralPageProps {
  settings: Setting[];
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  loading?: boolean;
}

/** General › Server: the name people see and where links point. */
export const ServerSettings: React.FC<GeneralPageProps> = ({ settings, formData, onSettingChange, loading }) => (
  <div className="space-y-6">
    <FieldCard
      title="Identity"
      description="Shown in emails, the newsletter and on the login page. The public address is what links in emails and notifications open."
      keys={['server_name', 'email_app_url']}
      settings={settings}
      formData={formData}
      onSettingChange={onSettingChange}
      loading={loading}
    />
  </div>
);

ServerSettings.displayName = 'ServerSettings';

/** General › Requests: how many requests people can make, and what happens after one arrives. */
export const RequestsSettings: React.FC<GeneralPageProps> = ({ settings, formData, onSettingChange, loading }) => (
  <div className="space-y-6">
    <FieldCard
      title="Weekly limits"
      description="Counted over the last 7 days. 0 means no limit. Admins are never limited, declined requests and +1s don't count, and you can give anyone their own limit on the Users page."
      keys={['request_limit_movies_weekly', 'request_limit_tv_weekly']}
      settings={settings}
      formData={formData}
      onSettingChange={onSettingChange}
      loading={loading}
    />
    <FieldCard
      title="After a request is available"
      description="Archived requests leave the active lists but stay in history. Set 0 to keep them until you archive them yourself."
      keys={['auto_archive_after_hours']}
      settings={settings}
      formData={formData}
      onSettingChange={onSettingChange}
      loading={loading}
    />
  </div>
);

RequestsSettings.displayName = 'RequestsSettings';
