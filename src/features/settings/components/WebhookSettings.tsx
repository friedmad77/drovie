import React, { useState, useEffect } from 'react';
import { RefreshCw, Copy, Check, Eye, EyeOff, Plus, Trash2} from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { api } from '../../../shared/utils/api';

interface WebhookSettingsProps {
  settings: unknown[];
  onSettingChange: (key: string, value: string) => void;
  formData: { [key: string]: string };
}

interface WebhookLog {
  id: number;
  endpoint: string;
  method: string;
  ip_address: string;
  response_status: number;
  response_body: Record<string, unknown>;
  created_at: string;
  event_name?: string | null;
}

export const WebhookSettings: React.FC<WebhookSettingsProps> = ({
  onSettingChange,
  formData
}) => {
  const [apiKey, setApiKey] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [copied, setCopied] = useState<'key' | 'url' | null>(null);
  const [generating, setGenerating] = useState(false);
  const [ipWhitelist, setIpWhitelist] = useState<string[]>([]);
  const [newIp, setNewIp] = useState('');
  const [webhookLogs, setWebhookLogs] = useState<WebhookLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  // Parse IP whitelist from settings
  useEffect(() => {
    const whitelistSetting = formData['webhook_ip_whitelist'];
    if (whitelistSetting) {
      try {
        const parsed = JSON.parse(whitelistSetting);
        setIpWhitelist(Array.isArray(parsed) ? parsed : []);
      } catch {
        setIpWhitelist([]);
      }
    }
  }, [formData]);

  // Check if webhooks are enabled
  const isEnabled = formData['webhook_enabled'] === 'true';
  const hasApiKey = !!formData['webhook_api_key'];

  const generateApiKey = async () => {
    try {
      setGenerating(true);
      // Generate a new API key on the backend
      const response = await api.generateWebhookApiKey();
      const { apiKey: newKey } = response as { apiKey: string };

      setApiKey(newKey);
      setShowApiKey(true);

      // Mark that we have a key without overwriting the hash
      // Use a special marker that the backend will ignore
      onSettingChange('webhook_api_key', '__keep_existing__');
    } catch (error) {
      console.error('Failed to generate API key:', error);
    } finally {
      setGenerating(false);
    }
  };

  const copyText = (text: string, what: 'key' | 'url') => {
    navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  };

  // The API is served from the root of this origin, even when the app itself
  // lives under a sub-path such as /plex. Plex's webhook form cannot send
  // headers, so its address carries the key as a query parameter.
  const apiBase = `${window.location.origin}/api/webhooks`;
  const plexEventUrl = `${apiBase}/plex-event?api_key=${apiKey || 'YOUR_KEY'}`;
  const plexCheckUrl = `${apiBase}/plex-check`;

  const addIpAddress = () => {
    if (newIp && !ipWhitelist.includes(newIp)) {
      const updated = [...ipWhitelist, newIp];
      setIpWhitelist(updated);
      onSettingChange('webhook_ip_whitelist', JSON.stringify(updated));
      setNewIp('');
    }
  };

  const removeIpAddress = (ip: string) => {
    const updated = ipWhitelist.filter(i => i !== ip);
    setIpWhitelist(updated);
    onSettingChange('webhook_ip_whitelist', JSON.stringify(updated));
  };

  const fetchWebhookLogs = async () => {
    try {
      setLogsLoading(true);
      const response = await api.getWebhookLogs({ limit: 50 });
      const { logs } = response as { logs: WebhookLog[] };
      setWebhookLogs(logs);
    } catch (error) {
      console.error('Failed to fetch webhook logs:', error);
    } finally {
      setLogsLoading(false);
    }
  };

  const toggleLogs = () => {
    if (!showLogs) {
      fetchWebhookLogs();
    }
    setShowLogs(!showLogs);
  };

  return (
    <div id="section-plex-webhooks">
      <Card className="bg-plex-dark border-gray-700">
        <div className="p-6">
          <h3 className="text-base font-semibold text-white">Instant updates</h3>
          <p className="text-sm text-gray-400 mt-1 mb-6">With Plex Pass, Plex can tell Drovie the moment something is added or watched, instead of waiting for the next sync.</p>

          {/* Enable/Disable Toggle */}
          <div className="mb-6">
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => onSettingChange('webhook_enabled', e.target.checked ? 'true' : 'false')}
                className="w-4 h-4 text-plex-orange bg-gray-700 border-gray-600 rounded focus:ring-plex-orange"
              />
              <span className="text-white">Accept webhooks</span>
            </label>
          </div>

          {/* API Key Management */}
          {isEnabled && (
            <div className="mb-6">
              <h4 className="text-sm font-medium text-white mb-1">1. Webhook key</h4>
              <p className="text-xs text-gray-400 mb-3">Every webhook call must carry this key.</p>

              {apiKey ? (
                <div className="space-y-3">
                  <div className="flex items-center space-x-2">
                    <div className="flex-1">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKey}
                        readOnly
                        className="w-full px-3 py-2 bg-gray-800 text-white rounded border border-gray-600 font-mono text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="bg-gray-700 hover:bg-gray-600"
                      aria-label={showApiKey ? 'Hide key' : 'Show key'}
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => copyText(apiKey, 'key')}
                      className={copied === 'key' ? 'bg-green-600' : 'bg-gray-700 hover:bg-gray-600'}
                      aria-label="Copy key"
                    >
                      {copied === 'key' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                  <p className="text-sm text-yellow-200">
                    Copy the key or the Plex address below now. The key is hidden once you save.
                  </p>
                </div>
              ) : hasApiKey ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-gray-400">A key is set. It is hidden once saved.</p>
                  <Button
                    type="button"
                    onClick={generateApiKey}
                    disabled={generating}
                    variant="secondary"
                    size="sm"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${generating ? 'animate-spin' : ''}`} />
                    Replace key
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  onClick={generateApiKey}
                  disabled={generating}
                  className="bg-plex-orange hover:bg-plex-orange-dark"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${generating ? 'animate-spin' : ''}`} />
                  Create key
                </Button>
              )}
              {hasApiKey && !apiKey && (
                <p className="text-xs text-gray-500 mt-2">
                  Replacing the key stops the old one working. Update Plex and any other tools with the new one.
                </p>
              )}
            </div>
          )}

          {/* Where to send webhooks */}
          {isEnabled && (
            <div className="mb-6 space-y-4">
              <div>
                <h4 className="text-sm font-medium text-white mb-1">2. Add this address in Plex</h4>
                <p className="text-xs text-gray-400 mb-2">
                  In Plex Web, open Settings, then Webhooks, choose Add Webhook and paste it. Needs Plex Pass.
                  Plex must be able to reach this address.
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 min-w-0 break-all text-xs text-gray-300 bg-black/50 px-2 py-2 rounded">
                    {plexEventUrl}
                  </code>
                  {apiKey && (
                    <Button
                      type="button"
                      onClick={() => copyText(plexEventUrl, 'url')}
                      className={copied === 'url' ? 'bg-green-600' : 'bg-gray-700 hover:bg-gray-600'}
                      aria-label="Copy address"
                    >
                      {copied === 'url' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  )}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-medium text-white mb-1">Other tools (optional)</h4>
                <p className="text-xs text-gray-400 mb-2">
                  Radarr, Sonarr or a script can ask Drovie to check Plex right away with a POST to this address.
                  Send the key in an <code className="bg-black/50 px-1">X-Webhook-Key</code> header.
                </p>
                <code className="block break-all text-xs text-gray-300 bg-black/50 px-2 py-2 rounded">
                  {plexCheckUrl}
                </code>
              </div>
            </div>
          )}

          {/* Allowed IP addresses */}
          {isEnabled && (
            <div className="mb-6">
              <h4 className="text-sm font-medium text-white mb-1">Allowed IP addresses</h4>
              <p className="text-xs text-gray-400 mb-3">
                Leave empty to accept calls from anywhere. Add addresses or ranges such as 192.168.1.0/24 to limit who can call.
              </p>

              <div className="space-y-2">
                {ipWhitelist.map((ip, index) => (
                  <div key={index} className="flex items-center space-x-2">
                    <input
                      type="text"
                      value={ip}
                      readOnly
                      className="flex-1 px-3 py-2 bg-gray-800 text-white rounded border border-gray-600"
                    />
                    <Button
                      type="button"
                      onClick={() => removeIpAddress(ip)}
                      className="bg-red-600 hover:bg-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}

                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    value={newIp}
                    onChange={(e) => setNewIp(e.target.value)}
                    placeholder="192.168.1.0/24"
                    className="flex-1 px-3 py-2 bg-gray-800 text-white rounded border border-gray-600 placeholder-gray-500"
                  />
                  <Button
                    type="button"
                    onClick={addIpAddress}
                    disabled={!newIp}
                    className="bg-green-600 hover:bg-green-700"
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Rate Limit */}
          {isEnabled && (
            <div className="mb-6">
              <h4 className="text-sm font-medium text-white mb-3">Rate limit</h4>
              <div className="flex items-center space-x-3">
                <label className="text-sm text-gray-300">Calls per minute from one address</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={formData['webhook_rate_limit'] || '10'}
                  onChange={(e) => onSettingChange('webhook_rate_limit', e.target.value)}
                  className="w-20 px-3 py-2 bg-gray-800 text-white rounded border border-gray-600"
                />
              </div>
            </div>
          )}

          {/* Webhook Logs */}
          {isEnabled && (
            <div>
              <Button
                type="button"
                onClick={toggleLogs}
                className="bg-gray-700 hover:bg-gray-600 mb-4"
              >
                {showLogs ? 'Hide' : 'Show'} recent calls
              </Button>

              {showLogs && (
                <div className="overflow-x-auto">
                  {logsLoading ? (
                    <p className="text-gray-400">Loading…</p>
                  ) : webhookLogs.length > 0 ? (
                    <table className="w-full text-sm">
                      <thead className="bg-gray-800">
                        <tr>
                          <th className="px-3 py-2 text-left text-gray-300">Time</th>
                          <th className="px-3 py-2 text-left text-gray-300">IP address</th>
                          <th className="px-3 py-2 text-left text-gray-300">Method</th>
                          <th className="px-3 py-2 text-left text-gray-300">Endpoint</th>
                          <th className="px-3 py-2 text-left text-gray-300">Event</th>
                          <th className="px-3 py-2 text-left text-gray-300">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-700">
                        {webhookLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-gray-800/50">
                            <td className="px-3 py-2 text-gray-400">
                              {new Date(log.created_at).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-gray-400">{log.ip_address}</td>
                            <td className="px-3 py-2 text-gray-400">{log.method}</td>
                            <td className="px-3 py-2 text-gray-400">{log.endpoint}</td>
                            <td className="px-3 py-2 text-gray-400">
                              {log.event_name ? (
                                <span className="inline-block px-2 py-1 rounded text-xs font-mono bg-blue-900/30 text-blue-300">
                                  {log.event_name}
                                </span>
                              ) : (
                                <span className="text-gray-500 text-xs">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${
                                log.response_status < 300 ? 'bg-green-900 text-green-200' :
                                log.response_status < 400 ? 'bg-yellow-900 text-yellow-200' :
                                'bg-red-900 text-red-200'
                              }`}>
                                {log.response_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-gray-400">No calls yet.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};