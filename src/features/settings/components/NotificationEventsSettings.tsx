import React from 'react';
import { Link } from 'react-router-dom';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { sectionPath } from '../config/categories';
import { settingAnchorId } from '../utils/settingsSearch';

interface NotificationEventsSettingsProps {
  formData: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
}

interface EventRow {
  name: string;
  who: string;
  emailKey: string;
  pushKey: string;
  /** Unset when the email always goes right away. */
  deliveryKey?: string;
}

/**
 * Must match NOTIFICATION_EVENT_KEYS in
 * backend/src/features/admin/services/notificationEventSettings.ts.
 */
export const NOTIFICATION_EVENTS: EventRow[] = [
  {
    name: 'Request received or turned down',
    who: 'The person who asked',
    emailKey: 'email_notify_user_on_request',
    pushKey: 'push_notification_user_request',
    deliveryKey: 'email_delivery_user_request',
  },
  {
    name: 'Ready to watch',
    who: 'The person who asked, and anyone who +1\'d it',
    emailKey: 'email_notify_user_on_available',
    pushKey: 'push_notification_movie_available',
    deliveryKey: 'email_delivery_movie_available',
  },
  {
    name: 'New request',
    who: 'Admins',
    emailKey: 'email_notify_admin_on_request',
    pushKey: 'push_notification_admin_request',
    deliveryKey: 'email_delivery_admin_request',
  },
  {
    name: 'Sources found',
    who: 'Admins',
    emailKey: 'email_notify_admin_on_torrent_available',
    pushKey: 'push_notification_torrent_available',
  },
];

export const NOTIFICATION_EVENT_KEYS: string[] = NOTIFICATION_EVENTS.flatMap(e =>
  [e.emailKey, e.pushKey, ...(e.deliveryKey ? [e.deliveryKey] : [])]
);

const selectClass =
  'w-full sm:w-auto px-2 py-1.5 bg-plex-gray border border-plex-gray-light rounded-md text-sm text-white focus:outline-none focus:ring-2 focus:ring-plex-orange disabled:opacity-50';

/**
 * Notifications › What gets sent. One row per event: email on or off, push
 * on or off, and whether the email goes right away or waits for the next
 * background run. Each person can still turn events off for themselves.
 */
export const NotificationEventsSettings: React.FC<NotificationEventsSettingsProps> = ({
  formData,
  onSettingChange
}) => {
  const emailOn = formData['email_notifications_enabled'] === 'true';
  const pushOn = formData['push_notifications_enabled'] === 'true';
  const isOn = (key: string) => formData[key] !== 'false';
  const toggle = (key: string) => (value: boolean) => onSettingChange(key, value ? 'true' : 'false');

  return (
    <div className="space-y-6">
      {(!emailOn || !pushOn) && (
        <div className="rounded-lg border border-yellow-600/30 bg-yellow-900/20 p-4 text-sm text-yellow-200">
          {!emailOn && !pushOn && 'Email and push are both turned off, so nothing below is sent. '}
          {!emailOn && pushOn && 'Email is turned off, so only push goes out. '}
          {emailOn && !pushOn && 'Push is turned off, so only email goes out. '}
          {!emailOn && !pushOn ? 'Turn them on in' : 'Turn it on in'}{' '}
          {!emailOn && <Link to={sectionPath('notifications', 'email')} className="underline hover:text-white">Email</Link>}
          {!emailOn && !pushOn && ' and '}
          {!pushOn && <Link to={sectionPath('notifications', 'push')} className="underline hover:text-white">Push</Link>}.
        </div>
      )}

      <div className="p-6 bg-plex-dark border border-plex-gray-light rounded-lg">
        <div className="hidden sm:grid grid-cols-[1fr_5rem_5rem_11rem] gap-4 pb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
          <span>Event</span>
          <span>Email</span>
          <span>Push</span>
          <span>Email timing</span>
        </div>
        <ul className="divide-y divide-plex-gray-light">
          {NOTIFICATION_EVENTS.map(event => (
            <li
              key={event.emailKey}
              className="py-4 grid grid-cols-2 sm:grid-cols-[1fr_5rem_5rem_11rem] gap-x-4 gap-y-3 items-center"
            >
              <div className="col-span-2 sm:col-span-1">
                <p className="text-sm font-medium text-white">{event.name}</p>
                <p className="text-xs text-gray-400 mt-0.5">{event.who}</p>
              </div>
              <div id={settingAnchorId(event.emailKey)} className="scroll-mt-28 rounded-md flex items-center gap-2">
                <span className="sm:hidden text-xs text-gray-400 w-12">Email</span>
                <Toggle enabled={isOn(event.emailKey)} onChange={toggle(event.emailKey)} label="" disabled={!emailOn} />
              </div>
              <div id={settingAnchorId(event.pushKey)} className="scroll-mt-28 rounded-md flex items-center gap-2">
                <span className="sm:hidden text-xs text-gray-400 w-12">Push</span>
                <Toggle enabled={isOn(event.pushKey)} onChange={toggle(event.pushKey)} label="" disabled={!pushOn} />
              </div>
              <div
                id={event.deliveryKey ? settingAnchorId(event.deliveryKey) : undefined}
                className="col-span-2 sm:col-span-1 scroll-mt-28 rounded-md"
              >
                {event.deliveryKey ? (
                  <select
                    aria-label={`Email timing for ${event.name}`}
                    value={formData[event.deliveryKey] || 'immediate'}
                    onChange={(e) => onSettingChange(event.deliveryKey as string, e.target.value)}
                    disabled={!emailOn || !isOn(event.emailKey)}
                    className={selectClass}
                  >
                    <option value="immediate">Right away</option>
                    <option value="queued">Next background run</option>
                  </select>
                ) : (
                  <span className="text-xs text-gray-400">Always right away</span>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-gray-500 mt-3">
          These apply to everyone. Each person can also turn events off for themselves in their own notification settings.
          Queued email goes out with the next{' '}
          <Link to={sectionPath('system', 'background_jobs')} className="text-plex-orange hover:underline">background run</Link>.
        </p>
      </div>
    </div>
  );
};

NotificationEventsSettings.displayName = 'NotificationEventsSettings';
