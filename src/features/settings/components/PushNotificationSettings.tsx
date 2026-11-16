// Push Notification Settings Component
//
// One push pipeline, two delivery channels: web push (browsers) and APNs (the
// iOS app). The master switch and "What gets sent" govern both; everything in
// the "Browsers only" group is web-push-only and never reaches an iPhone.

import { useState, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../../shared/components/ui/Button';
import { Toggle } from '../../../shared/components/ui/Toggle';
import { Input } from '../../../shared/components/ui/Input';
import { SettingsSection } from './SettingsSection';
import { Smartphone } from '../../../shared/components/ui/icons';
import apiClient from '../../../shared/utils/apiClient';
import { sectionPath } from '../config/categories';
import { settingAnchorId } from '../utils/settingsSearch';

interface PushStats {
  totalSubscriptions: number;
  activeSubscriptions: number;
  recentSubscriptions: number;
}

export interface ApnsStatus {
  ready: boolean;
  /** Older servers omit it; treat a missing mode as direct. */
  mode?: 'direct' | 'relay' | 'off';
  /** No Apple key on this server, so iOS push needs the Drovie push relay (opt-in). */
  relayAvailable?: boolean;
  relay?: {
    url: string;
    registered: boolean;
    disabled: boolean;
    usedToday: number | null;
    dailyCap: number | null;
    encryptedDevices: number;
  };
  bundleId: string | null;
  sandbox: boolean;
  production: boolean;
  missing: string[];
  devices: { total: number; production: number; sandbox: number; active: number };
}

interface PushNotificationSettingsProps {
  settings: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
}

function StatusCard({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-md bg-plex-gray/60 border border-plex-gray-light p-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-semibold text-white">{title}</h4>
        {badge}
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className="text-lg font-semibold text-white">{value}</dd>
    </div>
  );
}

function Badge({ on, onText, offText }: { on: boolean; onText: string; offText: string }) {
  return (
    <span
      className={`text-xs rounded-full px-2 py-0.5 border ${
        on ? 'border-green-500/40 text-green-300 bg-green-500/10' : 'border-gray-500/40 text-gray-300 bg-gray-500/10'
      }`}
    >
      {on ? onText : offText}
    </span>
  );
}

export function PushNotificationSettings({ settings, onSettingChange }: PushNotificationSettingsProps) {
  const [stats, setStats] = useState<PushStats | null>(null);
  const [apns, setApns] = useState<ApnsStatus | null>(null);
  const [iconFailed, setIconFailed] = useState<string | null>(null);
  const [testState, setTestState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [relaySaving, setRelaySaving] = useState(false);
  const [relayError, setRelayError] = useState<string | null>(null);
  const pushOn = settings.push_notifications_enabled === 'true';

  useEffect(() => {
    const loadStats = async () => {
      try {
        setStats(await apiClient.get<PushStats>('/api/push/stats', { cache: false }));
      } catch (error) {
        console.error('Failed to load push notification stats:', error);
      }
    };
    const loadApns = async () => {
      try {
        setApns(await apiClient.get<ApnsStatus>('/api/push/apns/status', { cache: false }));
      } catch (error) {
        console.error('Failed to load iOS push status:', error);
      }
    };

    loadStats();
    loadApns();

    // Refresh stats every 30 seconds
    const interval = setInterval(loadStats, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleCleanup = async () => {
    try {
      // Empty body: the backend uses the configured expiry setting.
      const data = await apiClient.post<{ cleanedUp: number }>('/api/push/cleanup', {});
      console.log(`Cleaned up ${data.cleanedUp} expired subscriptions`);
      setStats(await apiClient.get<PushStats>('/api/push/stats', { cache: false }));
    } catch (error) {
      console.error('Failed to cleanup subscriptions:', error);
    }
  };

  const handleSendTest = async () => {
    setTestState('sending');
    try {
      await apiClient.post('/api/push/test', {});
      setTestState('sent');
    } catch {
      setTestState('failed');
    }
  };

  // Saved straight away, like the setup wizard: it changes what the server
  // does now, not a value waiting for the page's Save button.
  const handleRelayToggle = async (enabled: boolean) => {
    setRelaySaving(true);
    setRelayError(null);
    try {
      setApns(await apiClient.put<ApnsStatus>('/api/push/apns/relay', { enabled }));
    } catch {
      setRelayError('Could not change the push relay setting. Try again.');
    } finally {
      setRelaySaving(false);
    }
  };

  const handleMasterToggleChange = (enabled: boolean) => {
    onSettingChange('push_notifications_enabled', enabled ? 'true' : 'false');
  };

  const masterToggle = (
    <div className="flex items-center space-x-3">
      <span className="text-sm text-gray-300">Enabled:</span>
      <Toggle enabled={pushOn} onChange={handleMasterToggleChange} label="" />
    </div>
  );

  return (
    <SettingsSection
      id="push"
      title="Push Notifications"
      icon={<Smartphone className="h-6 w-6 text-pink-400" />}
      actions={masterToggle}
    >
      <div className="space-y-8">
        <p id={settingAnchorId('push_notifications_enabled')} className="text-sm text-gray-400 scroll-mt-28">
          Push goes to two places: browsers that allowed notifications, and the iOS app. The switch above
          turns both off. To choose which events send a push, use{' '}
          <Link to={sectionPath('notifications', 'events')} className="text-plex-orange hover:underline">
            What gets sent
          </Link>
          . Each person can also mute events for themselves, on the web or in the app.
        </p>

        {/* Where push goes */}
        <div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <StatusCard title="Browsers" badge={<Badge on={pushOn} onText="On" offText="Off" />}>
              <dl className="grid grid-cols-2 gap-3">
                <Stat label="Subscribed" value={stats?.totalSubscriptions ?? '—'} />
                <Stat label="Active in the last 7 days" value={stats?.activeSubscriptions ?? '—'} />
              </dl>
            </StatusCard>

            <StatusCard
              title="iOS app"
              badge={apns && <Badge on={apns.ready && pushOn} onText="On" offText={apns.ready ? 'Off' : 'Not set up'} />}
            >
              {!apns ? (
                <p className="text-sm text-gray-400">Checking…</p>
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3">
                    <Stat label="Registered devices" value={apns.devices.total} />
                    <Stat label="Active in the last 7 days" value={apns.devices.active} />
                  </dl>
                  <ul className="mt-3 space-y-1 text-xs text-gray-400">
                    <li>
                      App Store and TestFlight builds:{' '}
                      <span className={apns.production ? 'text-green-300' : 'text-gray-300'}>
                        {apns.production ? 'sending' : 'not set up'}
                      </span>
                    </li>
                    <li>
                      Xcode builds (sandbox):{' '}
                      <span className={apns.sandbox ? 'text-green-300' : 'text-gray-300'}>
                        {apns.sandbox ? 'sending' : 'not set up'}
                      </span>
                    </li>
                    {apns.bundleId && <li>App ID: <code className="text-gray-300">{apns.bundleId}</code></li>}
                  </ul>
                  {apns.mode === 'relay' && apns.relay && (
                    <div className="mt-3 space-y-1 text-xs text-gray-400">
                      <p>
                        iOS pushes go through the Drovie push relay at{' '}
                        <code className="text-gray-300">{apns.relay.url.replace(/^https?:\/\//, '')}</code>, because
                        this server has no Apple key of its own. The relay only sees &ldquo;You have a new
                        notification&rdquo;. Titles and posters are encrypted so only each phone can read them.
                      </p>
                      <p>
                        {apns.relay.encryptedDevices} of {apns.devices.total} devices get full notifications. Older
                        app versions show the generic text until they update.
                      </p>
                      {apns.relay.dailyCap !== null && apns.relay.usedToday !== null && (
                        <p>
                          {apns.relay.usedToday} of {apns.relay.dailyCap} pushes used today.
                        </p>
                      )}
                      {apns.relay.disabled && (
                        <p className="text-amber-300">
                          The relay has switched this server off, so iOS pushes are not being sent. That
                          only happens to a server that sent far more pushes than normal.
                        </p>
                      )}
                      {!apns.relay.registered && !apns.relay.disabled && (
                        <p className="text-gray-400">
                          Not registered with the relay yet. This server registers the first time it sends a push
                          to an iPhone; the in-app inbox works either way.
                        </p>
                      )}
                    </div>
                  )}
                  {apns.relayAvailable && (
                    <div className="mt-4 border-t border-plex-gray-light pt-3 space-y-2">
                      <Toggle
                        enabled={apns.mode === 'relay'}
                        onChange={(enabled) => void handleRelayToggle(enabled)}
                        label="Send iPhone pushes through the Drovie push relay"
                        disabled={relaySaving}
                      />
                      {apns.mode !== 'relay' && (
                        <p className="text-xs text-gray-400">
                          Apple only delivers to the Drovie app from a server with Drovie's Apple key. This server
                          doesn't have one, so iPhone pushes are off unless you send them through the relay at{' '}
                          <code className="text-gray-300">push.drovie.app</code>. The relay only sees a generic
                          &ldquo;You have a new notification&rdquo; and keeps an anonymous install ID and a daily
                          count. Nothing is sent until there is a push for an iPhone.
                        </p>
                      )}
                      {relayError && <p className="text-xs text-red-400" role="alert">{relayError}</p>}
                    </div>
                  )}
                  {!apns.relayAvailable && apns.missing.length > 0 && (
                    <p className="mt-3 text-xs text-gray-400">
                      iOS push uses an Apple key that is set on the server, not here. Add{' '}
                      {apns.missing.map((name, i) => (
                        <span key={name}>
                          {i > 0 && (i === apns.missing.length - 1 ? ' and ' : ', ')}
                          <code className="text-gray-300">{name}</code>
                        </span>
                      ))}{' '}
                      to the server environment and restart it.
                    </p>
                  )}
                </>
              )}
            </StatusCard>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button onClick={handleSendTest} variant="secondary" size="sm" disabled={!pushOn || testState === 'sending'}>
              {testState === 'sending' ? 'Sending…' : 'Send a test to my devices'}
            </Button>
            <span className="text-sm text-gray-400" role="status">
              {testState === 'sent' && 'Sent. It should arrive on your browsers and iPhone within a few seconds.'}
              {testState === 'failed' &&
                'None of your devices got it. Allow notifications in this browser or the iOS app, and check that "My requests" is not muted.'}
            </span>
          </div>
        </div>

        {/* Browsers only */}
        <div>
          <h3 className="text-lg font-semibold text-white">Browsers only</h3>
          <p className="text-sm text-gray-400 mb-4">These settings change browser notifications. The iOS app ignores them.</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div id={settingAnchorId('push_vapid_subject')} className="scroll-mt-28">
                <Input
                  label="Contact for push services"
                  value={settings.push_vapid_subject || ''}
                  onChange={(e) => onSettingChange('push_vapid_subject', e.target.value)}
                  placeholder="mailto:admin@example.com"
                  disabled={!pushOn}
                />
                <p className="text-xs text-gray-500 mt-1">
                  An email (mailto:) or web address that browser push services can contact about your server.
                </p>
              </div>

              <div id={settingAnchorId('push_default_icon_url')} className="space-y-2 scroll-mt-28">
                <Input
                  label="Icon URL"
                  value={settings.push_default_icon_url || ''}
                  onChange={(e) => onSettingChange('push_default_icon_url', e.target.value)}
                  placeholder="/static/images/icons/plex-request-icon.png"
                  disabled={!pushOn}
                />
                {settings.push_default_icon_url && iconFailed !== settings.push_default_icon_url && (
                  <div className="flex items-center space-x-2 mt-2">
                    <span className="text-sm text-gray-400">Preview:</span>
                    <img
                      src={settings.push_default_icon_url}
                      alt="Notification icon preview"
                      className="w-8 h-8 rounded border border-gray-600 bg-gray-800 object-cover"
                      onError={() => setIconFailed(settings.push_default_icon_url)}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div id={settingAnchorId('push_require_interaction_admin')} className="scroll-mt-28">
                <Toggle
                  enabled={settings.push_require_interaction_admin === 'true'}
                  onChange={(enabled) => onSettingChange('push_require_interaction_admin', enabled ? 'true' : 'false')}
                  label="Keep admin alerts on screen until clicked"
                  disabled={!pushOn}
                />
              </div>
              <div id={settingAnchorId('push_require_interaction_user')} className="scroll-mt-28">
                <Toggle
                  enabled={settings.push_require_interaction_user === 'true'}
                  onChange={(enabled) => onSettingChange('push_require_interaction_user', enabled ? 'true' : 'false')}
                  label="Keep user alerts on screen until clicked"
                  disabled={!pushOn}
                />
              </div>
              <div id={settingAnchorId('push_enable_vibration')} className="scroll-mt-28">
                <Toggle
                  enabled={settings.push_enable_vibration === 'true'}
                  onChange={(enabled) => onSettingChange('push_enable_vibration', enabled ? 'true' : 'false')}
                  label="Vibrate (Android browsers)"
                  disabled={!pushOn}
                />
              </div>
              <div id={settingAnchorId('push_vibration_pattern')} className="scroll-mt-28">
                <Input
                  label="Vibration pattern (ms)"
                  value={settings.push_vibration_pattern || ''}
                  onChange={(e) => onSettingChange('push_vibration_pattern', e.target.value)}
                  placeholder="200,100,200"
                  disabled={!pushOn || settings.push_enable_vibration !== 'true'}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
            <div id={settingAnchorId('push_subscription_expiry_days')} className="scroll-mt-28">
              <Input
                label="Forget browsers not seen for (days)"
                type="number"
                value={settings.push_subscription_expiry_days || ''}
                onChange={(e) => onSettingChange('push_subscription_expiry_days', e.target.value)}
                placeholder="30"
                disabled={!pushOn}
              />
            </div>
            <div>
              <Button onClick={handleCleanup} variant="secondary" size="sm" disabled={!pushOn}>
                Remove old browsers now
              </Button>
              <p className="text-xs text-gray-500 mt-1">
                iPhones are removed automatically when Apple reports the app was deleted.
              </p>
            </div>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}
