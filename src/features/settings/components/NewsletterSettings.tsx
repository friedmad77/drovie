/**
 * Newsletter Settings Component
 *
 * Admin interface for managing periodic newsletter emails to Plex users.
 * Features content, recipient management, preview, and send history.
 */

import { useState, useEffect, useCallback } from 'react';
import { SettingsSection } from './SettingsSection';
import { Input } from '../../../shared/components/ui/Input';
import { Button } from '../../../shared/components/ui/Button';
import { Mail, Users, RefreshCw, Eye, Clock, CheckCircle, AlertCircle } from '../../../shared/components/ui/icons';
import { useAuth } from '../../authentication/AuthContext';
import { appUrl } from '../../../shared/utils/basePath';

interface NewsletterSettingsProps {
  settings: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
}

interface NewsletterRecipient {
  id: number;
  plex_user_id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  thumb: string | null;
  is_subscribed: boolean;
  is_app_user: boolean;
  is_owner: boolean;
  last_seen_at: string | null;
  last_synced_at: string;
  unsubscribed_at: string | null;  // When user self-unsubscribed (via token link)
}

interface RecipientStats {
  total: number;
  subscribed: number;
  unsubscribed: number;
  appUsers: number;
}

interface NewsletterSendHistory {
  id: number;
  sent_at: string;
  recipient_count: number;
  success_count: number;
  failure_count: number;
  status: 'pending' | 'sending' | 'completed' | 'failed';
  movies_included: number;
  tv_shows_included: number;
  highlights_included: number;
}

const HIGHLIGHT_SOURCE_OPTIONS = [
  { value: 'trending', label: 'Trending Movies' },
  { value: 'streaming', label: 'Now Playing / In Theaters' },
  { value: 'popular', label: 'Popular Movies' },
  { value: 'top_rated', label: 'Top Rated Movies' },
];

export function NewsletterSettings({ settings, onSettingChange }: NewsletterSettingsProps) {
  const { token, user } = useAuth();
  const [recipients, setRecipients] = useState<NewsletterRecipient[]>([]);
  const [recipientStats, setRecipientStats] = useState<RecipientStats | null>(null);
  const [sendHistory, setSendHistory] = useState<NewsletterSendHistory[]>([]);
  const [isLoadingRecipients, setIsLoadingRecipients] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingPreview, setIsSendingPreview] = useState(false);
  const [isSendingNewsletter, setIsSendingNewsletter] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [previewEmail, setPreviewEmail] = useState(user?.email || '');
  const [previewAsAppUser, setPreviewAsAppUser] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const isEnabled = settings.newsletter_enabled === 'true';

  // Parse highlight sources from JSON
  const highlightSources: string[] = (() => {
    try {
      return JSON.parse(settings.newsletter_highlight_sources || '["streaming","trending"]');
    } catch {
      return ['streaming', 'trending'];
    }
  })();

  // Fetch recipients
  const fetchRecipients = useCallback(async () => {
    if (!token) return;
    setIsLoadingRecipients(true);
    try {
      const response = await fetch(appUrl('api/newsletter/recipients'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setRecipients(data.recipients || []);
        setRecipientStats(data.stats || null);
      }
    } catch (error) {
      console.error('Failed to fetch recipients:', error);
    } finally {
      setIsLoadingRecipients(false);
    }
  }, [token]);

  // Fetch send history
  const fetchHistory = useCallback(async () => {
    if (!token) return;
    try {
      const response = await fetch(appUrl('api/newsletter/history?limit=5'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setSendHistory(data.history || []);
      }
    } catch (error) {
      console.error('Failed to fetch history:', error);
    }
  }, [token]);

  // Initial data fetch
  useEffect(() => {
    fetchRecipients();
    fetchHistory();
  }, [fetchRecipients, fetchHistory]);

  // Sync Plex users
  const handleSyncRecipients = async () => {
    if (!token) return;
    setIsSyncing(true);
    setStatusMessage(null);
    try {
      const response = await fetch(appUrl('api/newsletter/recipients/sync'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setStatusMessage({
          type: 'success',
          text: `Synced ${data.total} users (${data.added} new, ${data.updated} updated)`,
        });
        await fetchRecipients();
      } else {
        setStatusMessage({ type: 'error', text: 'Failed to sync users' });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Failed to sync users' });
    } finally {
      setIsSyncing(false);
    }
  };

  // Toggle subscription
  const handleToggleSubscription = async (recipient: NewsletterRecipient) => {
    if (!token) return;
    try {
      const response = await fetch(appUrl(`api/newsletter/recipients/${recipient.id}/subscribe`), {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isSubscribed: !recipient.is_subscribed }),
      });
      if (response.ok) {
        // Update local state
        setRecipients((prev) =>
          prev.map((r) =>
            r.id === recipient.id ? { ...r, is_subscribed: !r.is_subscribed } : r
          )
        );
        // Update stats
        if (recipientStats) {
          setRecipientStats({
            ...recipientStats,
            subscribed: recipientStats.subscribed + (recipient.is_subscribed ? -1 : 1),
            unsubscribed: recipientStats.unsubscribed + (recipient.is_subscribed ? 1 : -1),
          });
        }
      }
    } catch (error) {
      console.error('Failed to update subscription:', error);
    }
  };

  // Send preview
  const handleSendPreview = async () => {
    if (!token || !previewEmail) return;
    setIsSendingPreview(true);
    setStatusMessage(null);
    try {
      const response = await fetch(appUrl('api/newsletter/preview'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: previewEmail, isAppUser: previewAsAppUser }),
      });
      if (response.ok) {
        const previewType = previewAsAppUser ? 'app user' : 'non-app user';
        setStatusMessage({ type: 'success', text: `Preview (${previewType} version) sent to ${previewEmail}` });
      } else {
        const data = await response.json();
        setStatusMessage({ type: 'error', text: data.error || 'Failed to send preview' });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Failed to send preview' });
    } finally {
      setIsSendingPreview(false);
    }
  };

  // Send newsletter
  const handleSendNewsletter = async () => {
    if (!token) return;
    if (!window.confirm('Are you sure you want to send the newsletter to all subscribed recipients?')) {
      return;
    }
    setIsSendingNewsletter(true);
    setStatusMessage(null);
    try {
      const response = await fetch(appUrl('api/newsletter/send'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setStatusMessage({
          type: 'success',
          text: `Newsletter sent: ${data.successCount}/${data.recipientCount} successful`,
        });
        await fetchHistory();
      } else {
        const data = await response.json();
        setStatusMessage({ type: 'error', text: data.error || 'Failed to send newsletter' });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Failed to send newsletter' });
    } finally {
      setIsSendingNewsletter(false);
    }
  };

  // Wrapper for setting changes that tracks unsaved state
  const handleSettingChange = (key: string, value: string) => {
    onSettingChange(key, value);
    setHasUnsavedChanges(true);
  };

  // Toggle highlight source
  const handleToggleSource = (source: string) => {
    const newSources = highlightSources.includes(source)
      ? highlightSources.filter((s) => s !== source)
      : [...highlightSources, source];
    handleSettingChange('newsletter_highlight_sources', JSON.stringify(newSources));
  };

  // Save settings to backend
  const handleSaveSettings = async () => {
    if (!token) return;
    setIsSavingSettings(true);
    setStatusMessage(null);
    try {
      const response = await fetch(appUrl('api/newsletter/settings'), {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          newsletter_enabled: settings.newsletter_enabled,
          newsletter_frequency_days: settings.newsletter_frequency_days,
          newsletter_lookback_days: settings.newsletter_lookback_days,
          newsletter_max_movies: settings.newsletter_max_movies,
          newsletter_max_tv_shows: settings.newsletter_max_tv_shows,
          newsletter_max_highlights: settings.newsletter_max_highlights,
          newsletter_highlight_sources: settings.newsletter_highlight_sources,
        }),
      });
      if (response.ok) {
        setStatusMessage({ type: 'success', text: 'Newsletter settings saved successfully' });
        setHasUnsavedChanges(false);
      } else {
        const data = await response.json();
        setStatusMessage({ type: 'error', text: data.error || 'Failed to save settings' });
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Failed to save settings' });
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Format date for display
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Format relative time (e.g., "3 days ago", "2 hours ago")
  const formatRelativeTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffWeeks = Math.floor(diffDays / 7);
    const diffMonths = Math.floor(diffDays / 30);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    if (diffWeeks < 4) return `${diffWeeks}w ago`;
    if (diffMonths < 12) return `${diffMonths}mo ago`;
    return formatDate(dateStr).split(',')[0]; // Just show the date for very old
  };

  // Calculate next scheduled send and format countdown
  const getNextSendInfo = () => {
    if (!settings.newsletter_last_sent_at) return null;

    const lastSent = new Date(settings.newsletter_last_sent_at);
    const frequencyDays = parseInt(settings.newsletter_frequency_days || '7', 10);
    const nextSend = new Date(lastSent.getTime() + frequencyDays * 24 * 60 * 60 * 1000);
    const now = new Date();
    const diffMs = nextSend.getTime() - now.getTime();

    // If next send is in the past, it's overdue
    if (diffMs < 0) {
      const overdueDays = Math.floor(Math.abs(diffMs) / (1000 * 60 * 60 * 24));
      const overdueHours = Math.floor(Math.abs(diffMs) / (1000 * 60 * 60));
      if (overdueDays > 0) {
        return { text: `${overdueDays}d overdue`, isOverdue: true };
      }
      return { text: `${overdueHours}h overdue`, isOverdue: true };
    }

    // Calculate time until next send
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    if (diffDays > 0) {
      return { text: `in ${diffDays}d ${diffHours}h`, isOverdue: false };
    }
    if (diffHours > 0) {
      const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      return { text: `in ${diffHours}h ${diffMins}m`, isOverdue: false };
    }
    const diffMins = Math.floor(diffMs / (1000 * 60));
    return { text: `in ${diffMins}m`, isOverdue: false };
  };

  return (
    <SettingsSection
      id="newsletter-settings"
      title="Newsletter"
      icon={<Mail className="h-6 w-6 text-teal-400" />}
      description="Send periodic newsletter emails to Plex users featuring recently added content and discover highlights."
    >
      <div className="space-y-6">
        {/* Status Message */}
        {statusMessage && (
          <div
            className={`p-3 rounded-lg flex items-center gap-2 ${
              statusMessage.type === 'success'
                ? 'bg-green-900/30 border border-green-500/30 text-green-300'
                : 'bg-red-900/30 border border-red-500/30 text-red-300'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle className="h-5 w-5" />
            ) : (
              <AlertCircle className="h-5 w-5" />
            )}
            <span className="text-sm">{statusMessage.text}</span>
          </div>
        )}

        {/* Save Button */}
        {hasUnsavedChanges && (
          <div className="bg-yellow-900/30 border border-yellow-500/30 p-4 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-yellow-400" />
              <span className="text-sm text-yellow-300">You have unsaved changes</span>
            </div>
            <Button
              onClick={handleSaveSettings}
              disabled={isSavingSettings}
              variant="primary"
            >
              {isSavingSettings ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        )}

        {/* Enable/Disable Toggle */}
        <div className="bg-gray-800 p-4 rounded-lg">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-white font-medium">Enable Newsletter</h4>
              <p className="text-sm text-gray-400">
                Automatically send newsletters on schedule
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) =>
                  handleSettingChange('newsletter_enabled', e.target.checked ? 'true' : 'false')
                }
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-600 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-teal-500 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-500"></div>
            </label>
          </div>
        </div>

        {/* Schedule Settings */}
        <div className="border-l-4 border-teal-500 pl-4">
          <h4 className="text-md font-semibold text-teal-400 mb-4">
            <Clock className="h-5 w-5 inline mr-2" />
            Schedule
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Send Frequency (days)"
              type="number"
              min={1}
              max={30}
              value={settings.newsletter_frequency_days || '7'}
              onChange={(e) => handleSettingChange('newsletter_frequency_days', e.target.value)}
              disabled={!isEnabled}
            />
            <Input
              label="Content Lookback (days)"
              type="number"
              min={1}
              max={30}
              value={settings.newsletter_lookback_days || '7'}
              onChange={(e) => handleSettingChange('newsletter_lookback_days', e.target.value)}
              disabled={!isEnabled}
            />
          </div>
          {settings.newsletter_last_sent_at && (
            <div className="text-sm text-gray-400 mt-2 flex items-center gap-3">
              <span>Last sent: {formatDate(settings.newsletter_last_sent_at)}</span>
              {isEnabled && (() => {
                const nextSend = getNextSendInfo();
                if (!nextSend) return null;
                return (
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                    nextSend.isOverdue
                      ? 'bg-red-900/50 text-red-300'
                      : 'bg-teal-900/50 text-teal-300'
                  }`}>
                    Next: {nextSend.text}
                  </span>
                );
              })()}
            </div>
          )}
        </div>

        {/* Content Settings */}
        <div className="border-l-4 border-blue-500 pl-4">
          <h4 className="text-md font-semibold text-blue-400 mb-4">Content Limits</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              label="Max Movies"
              type="number"
              min={0}
              max={20}
              value={settings.newsletter_max_movies || '8'}
              onChange={(e) => handleSettingChange('newsletter_max_movies', e.target.value)}
              disabled={!isEnabled}
            />
            <Input
              label="Max TV Shows"
              type="number"
              min={0}
              max={20}
              value={settings.newsletter_max_tv_shows || '6'}
              onChange={(e) => handleSettingChange('newsletter_max_tv_shows', e.target.value)}
              disabled={!isEnabled}
            />
            <Input
              label="Max Highlights"
              type="number"
              min={0}
              max={10}
              value={settings.newsletter_max_highlights || '5'}
              onChange={(e) => handleSettingChange('newsletter_max_highlights', e.target.value)}
              disabled={!isEnabled}
            />
          </div>
        </div>

        {/* Highlight Sources */}
        <div className="border-l-4 border-purple-500 pl-4">
          <h4 className="text-md font-semibold text-purple-400 mb-4">Discover Highlight Sources</h4>
          <p className="text-sm text-gray-400 mb-3">
            Select sources for the discover highlights section
          </p>
          <div className="flex flex-wrap gap-2">
            {HIGHLIGHT_SOURCE_OPTIONS.map((option) => (
              <button
                key={option.value}
                onClick={() => handleToggleSource(option.value)}
                disabled={!isEnabled}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  highlightSources.includes(option.value)
                    ? 'bg-purple-600 text-white'
                    : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>


        {/* Recipients */}
        <div className="border-l-4 border-green-500 pl-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-md font-semibold text-green-400">
              <Users className="h-5 w-5 inline mr-2" />
              Recipients
            </h4>
            <Button
              onClick={handleSyncRecipients}
              disabled={isSyncing}
              variant="secondary"
              className="text-sm"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Syncing...' : 'Refresh Now'}
            </Button>
          </div>
          <p className="text-xs text-gray-500 mb-4">
            Plex users are automatically synced during library sync. Use "Refresh Now" to manually update.
          </p>

          {recipientStats && (
            <div className="grid grid-cols-4 gap-2 mb-4 text-center">
              <div className="bg-gray-800 p-3 rounded-lg">
                <div className="text-2xl font-bold text-white">{recipientStats.total}</div>
                <div className="text-xs text-gray-400">Total</div>
              </div>
              <div className="bg-gray-800 p-3 rounded-lg">
                <div className="text-2xl font-bold text-green-400">{recipientStats.subscribed}</div>
                <div className="text-xs text-gray-400">Subscribed</div>
              </div>
              <div className="bg-gray-800 p-3 rounded-lg">
                <div className="text-2xl font-bold text-red-400">{recipientStats.unsubscribed}</div>
                <div className="text-xs text-gray-400">Unsubscribed</div>
              </div>
              <div className="bg-gray-800 p-3 rounded-lg">
                <div className="text-2xl font-bold text-blue-400">{recipientStats.appUsers}</div>
                <div className="text-xs text-gray-400">App Users</div>
              </div>
            </div>
          )}

          {isLoadingRecipients ? (
            <div className="text-center py-4 text-gray-400">Loading recipients...</div>
          ) : recipients.length === 0 ? (
            <div className="text-center py-4 text-gray-400">
              No recipients found. Recipients will be synced automatically during the next Plex library sync, or click "Refresh Now" to sync immediately.
            </div>
          ) : (
            <div className="bg-gray-800 rounded-lg overflow-hidden max-h-64 overflow-y-auto">
              <table className="w-full">
                <thead className="bg-gray-700 sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs text-gray-300">User</th>
                    <th className="px-4 py-2 text-left text-xs text-gray-300">Email</th>
                    <th className="px-4 py-2 text-left text-xs text-gray-300">Last Seen</th>
                    <th className="px-4 py-2 text-center text-xs text-gray-300">App User</th>
                    <th className="px-4 py-2 text-center text-xs text-gray-300">Subscribed</th>
                  </tr>
                </thead>
                <tbody>
                  {recipients.map((recipient) => (
                    <tr key={recipient.id} className="border-t border-gray-700">
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          {recipient.thumb ? (
                            <img
                              src={recipient.thumb}
                              alt=""
                              className={`w-6 h-6 rounded-full ${
                                recipient.is_owner
                                  ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-gray-800'
                                  : ''
                              }`}
                              title={recipient.is_owner ? 'Server Owner' : undefined}
                            />
                          ) : (
                            <div
                              className={`w-6 h-6 rounded-full bg-gray-600 ${
                                recipient.is_owner
                                  ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-gray-800'
                                  : ''
                              }`}
                              title={recipient.is_owner ? 'Server Owner' : undefined}
                            />
                          )}
                          <span className="text-sm text-white">
                            {recipient.display_name || recipient.username}
                            {recipient.is_owner && (
                              <span className="ml-1.5 text-xs text-amber-400">★</span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-sm text-gray-300">{recipient.email}</td>
                      <td className="px-4 py-2 text-sm text-gray-400">
                        {recipient.last_seen_at ? formatRelativeTime(recipient.last_seen_at) : (
                          recipient.is_owner ? <span className="text-gray-500">—</span> : <span className="text-gray-500">Never</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-center">
                        {recipient.is_app_user && (
                          <span className="text-xs bg-blue-600 px-2 py-1 rounded">Yes</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={recipient.is_subscribed}
                              onChange={() => handleToggleSubscription(recipient)}
                              className="sr-only peer"
                            />
                            <div className="w-9 h-5 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
                          </label>
                          {recipient.unsubscribed_at && !recipient.is_subscribed && (
                            <span
                              className="text-xs text-red-400"
                              title={`Self-unsubscribed on ${formatDate(recipient.unsubscribed_at)}`}
                            >
                              {formatRelativeTime(recipient.unsubscribed_at)}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Preview & Send */}
        <div className="border-l-4 border-orange-500 pl-4">
          <h4 className="text-md font-semibold text-orange-400 mb-4">
            <Mail className="h-5 w-5 inline mr-2" />
            Preview & Send
          </h4>

          <div className="space-y-4">
            {/* Preview */}
            <div className="bg-gray-800 p-4 rounded-lg">
              <h5 className="text-sm font-medium text-white mb-3">Send Preview Email</h5>
              <div className="flex gap-2 mb-3">
                <Input
                  value={previewEmail}
                  onChange={(e) => setPreviewEmail(e.target.value)}
                  placeholder="Enter email address for preview"
                  type="email"
                  className="flex-1"
                />
                <Button
                  onClick={handleSendPreview}
                  disabled={!previewEmail || isSendingPreview}
                  variant="secondary"
                >
                  <Eye className="h-4 w-4 mr-2" />
                  {isSendingPreview ? 'Sending...' : 'Preview'}
                </Button>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="previewType"
                    checked={previewAsAppUser}
                    onChange={() => setPreviewAsAppUser(true)}
                    className="w-4 h-4 text-orange-500 bg-gray-700 border-gray-600 focus:ring-orange-500"
                  />
                  <span className="text-sm text-gray-300">App User</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="previewType"
                    checked={!previewAsAppUser}
                    onChange={() => setPreviewAsAppUser(false)}
                    className="w-4 h-4 text-orange-500 bg-gray-700 border-gray-600 focus:ring-orange-500"
                  />
                  <span className="text-sm text-gray-300">Non-App User</span>
                </label>
                <span className="text-xs text-gray-500 ml-2">
                  (affects promo section content)
                </span>
              </div>
            </div>

            {/* Send Now */}
            <div className="bg-gray-800 p-4 rounded-lg">
              <h5 className="text-sm font-medium text-white mb-3">Manual Send</h5>
              <p className="text-xs text-gray-400 mb-3">
                Send the newsletter now to all {recipientStats?.subscribed || 0} subscribed recipients.
              </p>
              <Button
                onClick={handleSendNewsletter}
                disabled={isSendingNewsletter || !recipientStats?.subscribed}
                variant="primary"
              >
                <Mail className="h-4 w-4 mr-2" />
                {isSendingNewsletter ? 'Sending...' : 'Send Newsletter Now'}
              </Button>
            </div>
          </div>
        </div>

        {/* Send History */}
        {sendHistory.length > 0 && (
          <div className="border-l-4 border-gray-500 pl-4">
            <h4 className="text-md font-semibold text-gray-400 mb-4">Recent Send History</h4>
            <div className="space-y-2">
              {sendHistory.map((send) => (
                <div key={send.id} className="bg-gray-800 p-3 rounded-lg flex items-center justify-between">
                  <div>
                    <div className="text-sm text-white">{formatDate(send.sent_at)}</div>
                    <div className="text-xs text-gray-400">
                      {send.movies_included} movies, {send.tv_shows_included} TV shows,{' '}
                      {send.highlights_included} highlights
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-sm font-medium ${
                        send.status === 'completed'
                          ? 'text-green-400'
                          : send.status === 'failed'
                          ? 'text-red-400'
                          : 'text-yellow-400'
                      }`}
                    >
                      {send.status === 'completed'
                        ? `${send.success_count}/${send.recipient_count} sent`
                        : send.status === 'failed'
                        ? 'Failed'
                        : 'In Progress'}
                    </div>
                    {send.failure_count > 0 && (
                      <div className="text-xs text-red-400">{send.failure_count} failed</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </SettingsSection>
  );
}
