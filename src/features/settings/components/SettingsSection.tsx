import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { AlertCircle, CheckCircle } from '../../../shared/components/ui/icons';

interface SettingsSectionProps {
  id: string;
  title: string;
  icon: React.ReactNode;
  description?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  error?: string | null;
  success?: string | null;
  loading?: boolean;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({
  id,
  // The page header already shows the section name as its <h1>, so the
  // title and icon are not repeated here.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  title: _title,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  icon: _icon,
  description,
  children,
  actions,
  error,
  success,
  loading = false
}) => {
  return (
    <div id={`section-${id}`}>

      {/* Description and header controls. `actions` carries each page's
          master switch (Put.io, push, Jackett, email, the background
          scheduler, the torrent availability checker), so it must render:
          those features cannot be turned on anywhere else. */}
      {(description || actions) && (
        <div
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4"
          data-testid={`settings-section-header-${id}`}
        >
          {description && (
            <p className="text-sm text-gray-400">{description}</p>
          )}
          {actions && <div className="flex-shrink-0">{actions}</div>}
        </div>
      )}

      {/* Error Message */}
      {error && (
        <Card className="p-4 bg-red-900/20 border-red-600/30 backdrop-blur-sm shadow-lg mb-6">
          <div className="flex items-center space-x-2 text-red-400">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="text-sm">{error}</span>
          </div>
        </Card>
      )}

      {/* Success Message */}
      {success && (
        <Card className="p-4 bg-green-900/20 border-green-600/30 backdrop-blur-sm shadow-lg mb-6">
          <div className="flex items-center space-x-2 text-green-400">
            <CheckCircle className="h-4 w-4 flex-shrink-0" />
            <span className="text-sm">{success}</span>
          </div>
        </Card>
      )}

      {/* Content */}
      <Card className="p-6 bg-plex-dark border-plex-gray-light backdrop-blur-sm shadow-lg">
        {loading ? (
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="h-4 bg-plex-gray rounded w-1/3"></div>
                <div className="h-10 bg-plex-gray rounded"></div>
              </div>
            ))}
          </div>
        ) : (
          children
        )}
      </Card>
    </div>
  );
};