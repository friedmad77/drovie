import React, { useState, useEffect } from 'react';
import { RefreshCw, Copy, Check, Eye, EyeOff, Plus, Trash2, Info } from '../../../shared/components/ui/icons';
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
  const [copied, setCopied] = useState(false);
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

  const copyApiKey = () => {
    navigator.clipboard.writeText(apiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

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
              <span className="text-white">Enable Webhook Endpoints</span>
            </label>
            <p className="text-sm text-gray-400 mt-2 ml-7">
              Allow external tools to trigger Plex library checks and receive real-time Plex events
            </p>
          </div>

          {/* Webhook URLs Info */}
          {isEnabled && (
            <div className="mb-6 space-y-4">
              {/* Plex-Check Webhook */}
              <div className="p-4 bg-gray-800 rounded-lg">
                <div className="flex items-start space-x-2">
                  <Info className="w-5 h-5 text-blue-400 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-white font-semibold mb-1">Plex Check Webhook</p>
                    <p className="text-xs text-gray-400 mb-2">
                      For external download managers (Radarr, Sonarr, etc.) to trigger availability checks
                    </p>
                    <code className="text-sm text-gray-300 bg-black/50 px-2 py-1 rounded mt-1 inline-block">
                      POST http://localhost:3001/api/webhooks/plex-check
                    </code>
                    <p className="text-sm text-gray-400 mt-2">
                      Production: <code className="bg-black/50 px-1">https://your-domain.com/api/webhooks/plex-check</code>
                    </p>
                  </div>
                </div>
              </div>

              {/* Plex-Event Webhook */}
              <div className="p-4 bg-gray-800 rounded-lg">
                <div className="flex items-start space-x-2">
                  <Info className="w-5 h-5 text-green-400 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-white font-semibold mb-1">Plex Event Webhook</p>
                    <p className="text-xs text-gray-400 mb-2">
                      For Plex Media Server to send real-time events (watch status, new content) - requires Plex Pass
                    </p>
                    <code className="text-sm text-gray-300 bg-black/50 px-2 py-1 rounded mt-1 inline-block">
                      POST http://localhost:3001/api/webhooks/plex-event
                    </code>
                    <p className="text-sm text-gray-400 mt-2">
                      Production: <code className="bg-black/50 px-1">https://your-domain.com/api/webhooks/plex-event</code>
                    </p>
                    <p className="text-xs text-gray-500 mt-2">
                      Configure in Plex Settings → Webhooks. Add <code className="bg-black/50 px-1">X-Webhook-Key</code> header with your API key.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* API Key Management */}
          {isEnabled && (
            <div className="mb-6">
              <h3 className="text-lg font-semibold text-white mb-3">API Key</h3>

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
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </Button>
                    <Button
                      type="button"
                      onClick={copyApiKey}
                      className={copied ? 'bg-green-600' : 'bg-gray-700 hover:bg-gray-600'}
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                  <div className="p-3 bg-yellow-900/20 border border-yellow-600/50 rounded">
                    <p className="text-sm text-yellow-200">
                      ⚠️ Save this API key now - it won't be shown again after saving settings
                    </p>
                  </div>
                </div>
              ) : hasApiKey ? (
                <div className="space-y-3">
                  <p className="text-sm text-gray-400">API key is configured (hidden for security)</p>
                  <Button
                    type="button"
                    onClick={generateApiKey}
                    disabled={generating}
                    className="bg-plex-orange hover:bg-plex-orange-dark"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${generating ? 'animate-spin' : ''}`} />
                    Regenerate API Key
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
                  Generate API Key
                </Button>
              )}

              {/* Usage Examples */}
              {hasApiKey && (
                <div className="mt-4 space-y-3">
                  <div className="p-3 bg-gray-800 rounded">
                    <p className="text-sm font-semibold text-white mb-2">Plex Check Webhook Example:</p>
                    <pre className="text-xs text-gray-300 overflow-x-auto">
{`curl -X POST http://localhost:3001/api/webhooks/plex-check \\
  -H "X-Webhook-Key: YOUR_API_KEY"`}
                    </pre>
                  </div>
                  <div className="p-3 bg-gray-800 rounded">
                    <p className="text-sm font-semibold text-white mb-2">Plex Event Webhook Example:</p>
                    <pre className="text-xs text-gray-300 overflow-x-auto">
{`curl -X POST http://localhost:3001/api/webhooks/plex-event \\
  -H "X-Webhook-Key: YOUR_API_KEY" \\
  -H "Content-Type: multipart/form-data" \\
  -F 'payload={"event":"library.new","Metadata":{"ratingKey":"12345","type":"movie"}}'`}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* IP Whitelist */}
          {isEnabled && (
            <div className="mb-6">
              <h3 className="text-lg font-semibold text-white mb-3">IP Whitelist</h3>
              <p className="text-sm text-gray-400 mb-3">
                Leave empty to allow all IPs. Add IP addresses or CIDR ranges to restrict access.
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
                    placeholder="Enter IP address or CIDR range (e.g., 192.168.1.0/24)"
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
              <h3 className="text-lg font-semibold text-white mb-3">Rate Limiting</h3>
              <div className="flex items-center space-x-3">
                <label className="text-gray-300">Max requests per minute per IP:</label>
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
                {showLogs ? 'Hide' : 'Show'} Recent Webhook Calls
              </Button>

              {showLogs && (
                <div className="overflow-x-auto">
                  {logsLoading ? (
                    <p className="text-gray-400">Loading logs...</p>
                  ) : webhookLogs.length > 0 ? (
                    <table className="w-full text-sm">
                      <thead className="bg-gray-800">
                        <tr>
                          <th className="px-3 py-2 text-left text-gray-300">Time</th>
                          <th className="px-3 py-2 text-left text-gray-300">IP Address</th>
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
                    <p className="text-gray-400">No webhook calls yet</p>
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