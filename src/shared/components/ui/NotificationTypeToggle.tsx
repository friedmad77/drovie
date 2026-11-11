import React from 'react';

interface NotificationTypeToggleProps {
  pushEnabled: boolean;
  emailEnabled: boolean;
  onPushChange: (enabled: boolean) => void;
  onEmailChange: (enabled: boolean) => void;
  label: string;
  description?: string;
  pushDisabled?: boolean;
  emailDisabled?: boolean;
  adminOnly?: boolean;
  showPush?: boolean;  // Whether to show the push toggle (default: true)
  showEmail?: boolean; // Whether to show the email toggle (default: true)
}

export const NotificationTypeToggle: React.FC<NotificationTypeToggleProps> = ({
  pushEnabled,
  emailEnabled,
  onPushChange,
  onEmailChange,
  label,
  description,
  pushDisabled = false,
  emailDisabled = false,
  adminOnly = false,
  showPush = true,
  showEmail = true
}) => {
  const ToggleButton = ({ enabled, onChange, disabled, type }: {
    enabled: boolean;
    onChange: (enabled: boolean) => void;
    disabled: boolean;
    type: 'push' | 'email';
  }) => (
    <button
      type="button"
      onClick={() => !disabled && onChange(!enabled)}
      disabled={disabled}
      className={`
        relative inline-flex h-6 w-11 sm:h-5 sm:w-9 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-plex-orange focus:ring-offset-2 focus:ring-offset-plex-black
        ${enabled 
          ? 'bg-plex-orange' 
          : 'bg-plex-gray-light'
        }
        ${disabled 
          ? 'opacity-30 cursor-not-allowed' 
          : 'cursor-pointer hover:opacity-80 active:scale-95'
        }
      `}
      title={disabled ? (type === 'push' ? 'Push notifications not available on this device' : 'Email notifications not configured') : ''}
    >
      <span
        className={`
          inline-block h-4 w-4 sm:h-3 sm:w-3 transform rounded-full bg-white transition-transform
          ${enabled ? 'translate-x-6 sm:translate-x-5' : 'translate-x-1'}
        `}
      />
    </button>
  );

  return (
    <div className="border border-gray-700 rounded-lg p-3 sm:p-4">
      {/* Mobile: Stack vertically, Desktop: Side by side */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-0">
        <div className="flex-1">
          <label className="block text-sm font-medium text-white">
            {adminOnly && '🔐 '}
            {label}
          </label>
          {description && (
            <p className="text-xs sm:text-xs text-gray-400 mt-1 leading-relaxed">{description}</p>
          )}
        </div>
        
        {/* Toggle buttons - horizontal layout on all screen sizes */}
        <div className="flex items-center gap-4 sm:gap-6 sm:ml-4">
          {/* Push Notifications */}
          {showPush && (
            <div className="flex items-center gap-2 sm:flex-col sm:gap-2">
              <span className="text-xs text-gray-400 font-medium min-w-[32px] sm:min-w-0">Push</span>
              <ToggleButton
                enabled={pushEnabled}
                onChange={onPushChange}
                disabled={pushDisabled}
                type="push"
              />
            </div>
          )}

          {/* Email Notifications */}
          {showEmail && (
            <div className="flex items-center gap-2 sm:flex-col sm:gap-2">
              <span className="text-xs text-gray-400 font-medium min-w-[32px] sm:min-w-0">Email</span>
              <ToggleButton
                enabled={emailEnabled}
                onChange={onEmailChange}
                disabled={emailDisabled}
                type="email"
              />
            </div>
          )}
        </div>
      </div>
      
      {((showPush && pushDisabled) || (showEmail && emailDisabled)) && (
        <div className="mt-3 text-xs text-gray-500">
          {showPush && pushDisabled && showEmail && emailDisabled && (
            <p>• Both push and email notifications are unavailable</p>
          )}
          {showPush && pushDisabled && !(showEmail && emailDisabled) && (
            <p>• Push notifications require device subscription</p>
          )}
          {showEmail && emailDisabled && !(showPush && pushDisabled) && (
            <p>• Email notifications not configured by administrator</p>
          )}
        </div>
      )}
    </div>
  );
};