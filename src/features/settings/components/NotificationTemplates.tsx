import { SettingsSection } from './SettingsSection';
import { Input } from '../../../shared/components/ui/Input';
import { FileText } from '../../../shared/components/ui/icons';

interface NotificationTemplatesProps {
  settings: Record<string, string>;
  onSettingChange: (key: string, value: string) => void;
  emailProvider?: 'smtp' | 'resend';
}

export function NotificationTemplates({ settings, onSettingChange, emailProvider = 'smtp' }: NotificationTemplatesProps) {
  const isPushEnabled = settings.push_notifications_enabled === 'true';
  const isEmailEnabled = settings.email_notifications_enabled === 'true';
  const isResendProvider = emailProvider === 'resend';

  return (
    <SettingsSection
      id="notification-templates"
      title="Notification Templates"
      icon={<FileText className="h-6 w-6 text-indigo-400" />}
      description="Customize notification templates for both push notifications and emails. These unified templates work for both movies and TV shows using the same placeholders. Use the placeholders below - they will be replaced with actual values when notifications are sent."
    >
      <div className="space-y-6">
        {/* Placeholder Reference Card */}
        <div className="bg-indigo-900/30 border border-indigo-500/30 rounded-lg p-4 mb-6">
          <h4 className="text-md font-medium text-indigo-300 mb-3">📋 Available Placeholders</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            {/* Unified Media Placeholders */}
            <div>
              <h5 className="font-medium text-green-400 mb-2">✨ Unified Media (Recommended)</h5>
              <p className="text-gray-500 text-xs mb-2">Works for both movies and TV shows in push and email</p>
              <ul className="space-y-1 text-gray-300">
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaTitle}'}</code> - Title (e.g., "The Matrix" or "Breaking Bad")</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaType}'}</code> - "Movie" or "TV Show"</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaTypeLower}'}</code> - "movie" or "tv show" (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaRoute}'}</code> - "movie" or "tv" (URL paths)</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaEmoji}'}</code> - 🎬 for movies, 📺 for TV shows</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaYear}'}</code> - Release year</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaYearRaw}'}</code> - Release year without formatting (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaDetails}'}</code> - Episode info for TV (e.g., "S1: Ep 1, 2, 3")</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{mediaId}'}</code> - TMDB ID for deep links</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{seasonNumber}'}</code> - Season number (TV only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{episodeNumber}'}</code> - Episode number (single-episode notifications)</li>
                <li><code className="bg-gray-700 px-1 rounded text-green-300">{'{episodePath}'}</code> - "/season/x/episode/y" or empty (URL helper)</li>
              </ul>
            </div>
            {/* Common Placeholders */}
            <div>
              <h5 className="font-medium text-blue-400 mb-2">🔗 Common Placeholders</h5>
              <p className="text-gray-500 text-xs mb-2">Available in all notification types</p>
              <ul className="space-y-1 text-gray-300">
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{requestId}'}</code> - Request ID for URLs</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{requesterName}'}</code> - Who made the request</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{requesterEmail}'}</code> - Requester email (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{toName}'}</code> - Recipient name (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{adminName}'}</code> - Admin name (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{torrentCount}'}</code> - Number of torrents found</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{plexUrl}'}</code> - Plex URL (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{appUrl}'}</code> - Application URL (email only)</li>
                <li><code className="bg-gray-700 px-1 rounded text-blue-300">{'{serverName}'}</code> - Server name from Email settings (email only)</li>
              </ul>
              <h5 className="font-medium text-orange-400 mt-3 mb-2">🎯 Torrent-Only Placeholders</h5>
              <p className="text-gray-500 text-xs mb-2">For torrent availability notifications</p>
              <ul className="space-y-1 text-gray-300">
                <li><code className="bg-gray-700 px-1 rounded text-orange-300">{'{movieTitle}'}</code> - Movie title</li>
                <li><code className="bg-gray-700 px-1 rounded text-orange-300">{'{movieYear}'}</code> - Movie release year</li>
              </ul>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-3 pt-3 border-t border-gray-700">
            💡 <strong>Tip:</strong> Use unified media placeholders for templates that work with both movies and TV shows.
            The same placeholders work in both push notification and email templates. Email templates also support additional placeholders for richer content.
          </p>
        </div>

        {/* Push Notification Templates */}
        <div className="border-l-4 border-pink-500 pl-4">
          <h4 className="text-md font-semibold text-pink-400 mb-4">📱 Push Notification Templates</h4>
          <p className="text-sm text-gray-400 mb-4">Customize push notification content and destination URLs.</p>

          <div className="space-y-8">
            {/* Unified Media Templates Section */}
            <div className="border-l-4 border-green-500 pl-4">
              <h5 className="text-sm font-semibold text-green-400 mb-4">✨ Unified Media Templates (Movies & TV Shows)</h5>
              <p className="text-xs text-gray-400 mb-4">These templates automatically adapt to the content type using unified placeholders.</p>

              {/* Media Available */}
              <div className="bg-gray-800 p-4 rounded-lg mb-4">
                <h6 className="text-md font-medium text-white mb-2">🎉 Media Available</h6>
                <p className="text-xs text-gray-500 mb-4">Sent when a requested movie or TV show becomes available on Plex</p>
                <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                  <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                  <p className="text-xs text-gray-400">
                    <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaRoute}'}</code>, <code className="text-blue-300">{'{mediaId}'}</code>, <code className="text-blue-300">{'{episodePath}'}</code>, <code className="text-blue-300">{'{seasonNumber}'}</code>, <code className="text-blue-300">{'{episodeNumber}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>
                  </p>
                </div>
                <div className="space-y-4">
                  <Input
                    label="Title"
                    value={settings.push_template_media_available_title || ''}
                    onChange={(e) => onSettingChange('push_template_media_available_title', e.target.value)}
                    placeholder="{mediaEmoji} {mediaType} Available!"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="Body"
                    value={settings.push_template_media_available_body || ''}
                    onChange={(e) => onSettingChange('push_template_media_available_body', e.target.value)}
                    placeholder="&quot;{mediaTitle}&quot; is now ready to watch on Plex!{mediaDetails}"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="URL"
                    value={settings.push_template_media_available_url || ''}
                    onChange={(e) => onSettingChange('push_template_media_available_url', e.target.value)}
                    placeholder="/plex/{mediaRoute}/{mediaId}{episodePath}"
                    disabled={!isPushEnabled}
                  />
                </div>
              </div>

              {/* Media Request Acknowledgment */}
              <div className="bg-gray-800 p-4 rounded-lg mb-4">
                <h6 className="text-md font-medium text-white mb-2">📬 Media Request Acknowledgment</h6>
                <p className="text-xs text-gray-500 mb-4">Sent when a user submits a new movie or TV show request</p>
                <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                  <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                  <p className="text-xs text-gray-400">
                    <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaRoute}'}</code>, <code className="text-blue-300">{'{mediaId}'}</code>, <code className="text-blue-300">{'{episodePath}'}</code>, <code className="text-blue-300">{'{seasonNumber}'}</code>, <code className="text-blue-300">{'{episodeNumber}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>
                  </p>
                </div>
                <div className="space-y-4">
                  <Input
                    label="Title"
                    value={settings.push_template_media_request_ack_title || ''}
                    onChange={(e) => onSettingChange('push_template_media_request_ack_title', e.target.value)}
                    placeholder="{mediaEmoji} Request Received"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="Body"
                    value={settings.push_template_media_request_ack_body || ''}
                    onChange={(e) => onSettingChange('push_template_media_request_ack_body', e.target.value)}
                    placeholder="Your request for &quot;{mediaTitle}&quot; has been received!{mediaDetails}"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="URL"
                    value={settings.push_template_media_request_ack_url || ''}
                    onChange={(e) => onSettingChange('push_template_media_request_ack_url', e.target.value)}
                    placeholder="/plex/requests"
                    disabled={!isPushEnabled}
                  />
                </div>
              </div>

              {/* Admin New Media Request */}
              <div className="bg-gray-800 p-4 rounded-lg">
                <h6 className="text-md font-medium text-white mb-2">🔔 Admin New Media Request</h6>
                <p className="text-xs text-gray-500 mb-4">Sent to admins when a user submits a new movie or TV show request</p>
                <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                  <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                  <p className="text-xs text-gray-400">
                    <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaRoute}'}</code>, <code className="text-blue-300">{'{mediaId}'}</code>, <code className="text-blue-300">{'{episodePath}'}</code>, <code className="text-blue-300">{'{seasonNumber}'}</code>, <code className="text-blue-300">{'{episodeNumber}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{requesterName}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>
                  </p>
                </div>
                <div className="space-y-4">
                  <Input
                    label="Title"
                    value={settings.push_template_admin_media_request_title || ''}
                    onChange={(e) => onSettingChange('push_template_admin_media_request_title', e.target.value)}
                    placeholder="{mediaEmoji} New {mediaType} Request"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="Body"
                    value={settings.push_template_admin_media_request_body || ''}
                    onChange={(e) => onSettingChange('push_template_admin_media_request_body', e.target.value)}
                    placeholder="&quot;{mediaTitle}&quot; requested by {requesterName}{mediaDetails}"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="URL"
                    value={settings.push_template_admin_media_request_url || ''}
                    onChange={(e) => onSettingChange('push_template_admin_media_request_url', e.target.value)}
                    placeholder="/plex/requests"
                    disabled={!isPushEnabled}
                  />
                </div>
              </div>
            </div>

            {/* Admin Torrent Available */}
            <div className="border-l-4 border-orange-500 pl-4">
              <h5 className="text-sm font-semibold text-orange-400 mb-4">🎯 Admin Notifications</h5>
              <p className="text-xs text-gray-400 mb-4">Notifications sent to admins for torrent availability (works for both movies and TV shows).</p>

              <div className="bg-gray-800 p-4 rounded-lg">
                <h6 className="text-md font-medium text-white mb-2">🎯 Admin Torrent Available</h6>
                <p className="text-xs text-gray-500 mb-4">Sent to admins when torrents are found for a requested movie or TV show</p>
                <div className="bg-orange-900/20 border border-orange-500/30 rounded p-3 mb-4">
                  <p className="text-xs text-orange-300 mb-2"><strong>Available placeholders:</strong></p>
                  <p className="text-xs text-gray-400">
                    <code className="text-orange-300">{'{mediaTitle}'}</code>, <code className="text-orange-300">{'{mediaType}'}</code>, <code className="text-orange-300">{'{mediaRoute}'}</code>, <code className="text-orange-300">{'{mediaId}'}</code>, <code className="text-orange-300">{'{mediaEmoji}'}</code>, <code className="text-orange-300">{'{mediaYear}'}</code>, <code className="text-orange-300">{'{mediaDetails}'}</code>, <code className="text-orange-300">{'{torrentCount}'}</code>, <code className="text-orange-300">{'{requesterName}'}</code>, <code className="text-orange-300">{'{requestId}'}</code>, <code className="text-orange-300">{'{bestQuality}'}</code>, <code className="text-orange-300">{'{bestSeeders}'}</code>
                  </p>
                </div>
                <div className="space-y-4">
                  <Input
                    label="Title"
                    value={settings.push_template_torrent_available_title || ''}
                    onChange={(e) => onSettingChange('push_template_torrent_available_title', e.target.value)}
                    placeholder="{mediaEmoji} Admin: Torrents Available"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="Body"
                    value={settings.push_template_torrent_available_body || ''}
                    onChange={(e) => onSettingChange('push_template_torrent_available_body', e.target.value)}
                    placeholder="{torrentCount} torrent(s) found for &quot;{mediaTitle}&quot;{mediaYear} (requested by {requesterName}){mediaDetails}"
                    disabled={!isPushEnabled}
                  />
                  <Input
                    label="URL"
                    value={settings.push_template_torrent_available_url || ''}
                    onChange={(e) => onSettingChange('push_template_torrent_available_url', e.target.value)}
                    placeholder="/plex/{mediaRoute}/{mediaId}"
                    disabled={!isPushEnabled}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Email Notification Templates */}
        <div className="border-l-4 border-indigo-500 pl-4">
          <h4 className="text-md font-semibold text-indigo-400 mb-4">📧 Email Notification Templates</h4>

          {isResendProvider ? (
            /* Resend Provider - Templates are built-in React Email components */
            <div className="bg-green-900/20 border border-green-500/30 rounded-lg p-6">
              <div className="flex items-start gap-4">
                <div className="flex-shrink-0">
                  <div className="w-12 h-12 bg-green-500/20 rounded-lg flex items-center justify-center">
                    <FileText className="h-6 w-6 text-green-400" />
                  </div>
                </div>
                <div className="flex-1">
                  <h5 className="text-lg font-medium text-green-300 mb-2">Built-in Email Templates</h5>
                  <p className="text-sm text-gray-300 mb-4">
                    You're using Resend as your email provider. Email templates are built into the application using React Email and require no configuration.
                  </p>
                  <div className="bg-gray-800/50 rounded-lg p-4 mb-4">
                    <h6 className="text-sm font-medium text-gray-300 mb-2">Included templates:</h6>
                    <ul className="text-sm text-gray-400 space-y-1">
                      <li className="flex items-center gap-2">
                        <span className="text-green-400">✓</span>
                        <span className="text-green-300 font-medium">Media Available</span>
                        <span className="text-gray-500">- When media becomes available on Plex</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <span className="text-green-400">✓</span>
                        <span className="text-green-300 font-medium">Request Acknowledgment</span>
                        <span className="text-gray-500">- Confirms request was received</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <span className="text-green-400">✓</span>
                        <span className="text-green-300 font-medium">Admin Notification</span>
                        <span className="text-gray-500">- Alerts admins of new requests</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <span className="text-green-400">✓</span>
                        <span className="text-green-300 font-medium">Request Rejected</span>
                        <span className="text-gray-500">- Notifies user when request is rejected</span>
                      </li>
                    </ul>
                  </div>
                  <p className="text-xs text-gray-500">
                    Templates feature a cinematic design with dynamic content including movie posters, clearLogos, and background images. They automatically adapt to both movies and TV shows.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* SMTP Provider - Templates managed locally */
            <>
              <p className="text-sm text-gray-400 mb-4">Customize email notification subject lines and body content. These templates use the same unified placeholders as push notifications.</p>

              <div className="space-y-8">
                {/* Unified Media Templates Section */}
                <div className="border-l-4 border-green-500 pl-4">
                  <h5 className="text-sm font-semibold text-green-400 mb-4">✨ Unified Media Templates (Movies & TV Shows)</h5>
                  <p className="text-xs text-gray-400 mb-4">These templates automatically adapt to the content type using unified placeholders.</p>

                  {/* Media Available */}
                  <div className="bg-gray-800 p-4 rounded-lg mb-4">
                    <h6 className="text-md font-medium text-white mb-2">🎉 Media Available</h6>
                    <p className="text-xs text-gray-500 mb-4">Sent when a requested movie or TV show becomes available on Plex</p>
                    <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                      <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                      <p className="text-xs text-gray-400">
                        <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaTypeLower}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaYearRaw}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{toName}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>, <code className="text-blue-300">{'{plexUrl}'}</code>
                      </p>
                    </div>
                    <div className="space-y-4">
                      <Input
                        label="Subject"
                        value={settings.email_template_media_available_subject || ''}
                        onChange={(e) => onSettingChange('email_template_media_available_subject', e.target.value)}
                        placeholder="{mediaEmoji} &quot;{mediaTitle}&quot; is now available on Plex!"
                        disabled={!isEmailEnabled}
                      />
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body Text (Plain Text)</label>
                        <textarea
                          value={settings.email_template_media_available_body_text || ''}
                          onChange={(e) => onSettingChange('email_template_media_available_body_text', e.target.value)}
                          placeholder="Hi {toName}!\n\nGreat news! The {mediaTypeLower} &quot;{mediaTitle}&quot;{mediaYear} that you requested is now available on your Plex server.\n\n{mediaDetails}\n\nYou can start watching it right away!\n\nBest regards,\n{serverName}"
                          disabled={!isEmailEnabled}
                          rows={8}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body HTML (Optional - leave empty for default rich template)</label>
                        <textarea
                          value={settings.email_template_media_available_body_html || ''}
                          onChange={(e) => onSettingChange('email_template_media_available_body_html', e.target.value)}
                          placeholder="Leave empty to use default rich HTML template with poster, rating, etc."
                          disabled={!isEmailEnabled}
                          rows={6}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                        <p className="text-xs text-gray-500 mt-1">If empty, a rich HTML template with poster and details will be used</p>
                      </div>
                    </div>
                  </div>

                  {/* Media Request Acknowledgment */}
                  <div className="bg-gray-800 p-4 rounded-lg mb-4">
                    <h6 className="text-md font-medium text-white mb-2">📬 Media Request Acknowledgment</h6>
                    <p className="text-xs text-gray-500 mb-4">Sent when a user submits a new movie or TV show request</p>
                    <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                      <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                      <p className="text-xs text-gray-400">
                        <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaTypeLower}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{toName}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>
                      </p>
                    </div>
                    <div className="space-y-4">
                      <Input
                        label="Subject"
                        value={settings.email_template_media_request_ack_subject || ''}
                        onChange={(e) => onSettingChange('email_template_media_request_ack_subject', e.target.value)}
                        placeholder="{mediaEmoji} {mediaType} request received: &quot;{mediaTitle}&quot;"
                        disabled={!isEmailEnabled}
                      />
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body Text (Plain Text)</label>
                        <textarea
                          value={settings.email_template_media_request_ack_body_text || ''}
                          onChange={(e) => onSettingChange('email_template_media_request_ack_body_text', e.target.value)}
                          placeholder="Hi {toName}!\n\nThanks for your {mediaTypeLower} request! We've received your request for &quot;{mediaTitle}&quot;{mediaYear}.\n\nYour request has been added to the queue and will be reviewed by our team. You'll receive another email when the {mediaTypeLower} becomes available on Plex.\n\nRequest details:\n- {mediaType}: {mediaTitle}{mediaYear}\n- Status: Wanted\n- Request ID: #{requestId}\n\nBest regards,\n{serverName}"
                          disabled={!isEmailEnabled}
                          rows={10}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body HTML (Optional - leave empty for default rich template)</label>
                        <textarea
                          value={settings.email_template_media_request_ack_body_html || ''}
                          onChange={(e) => onSettingChange('email_template_media_request_ack_body_html', e.target.value)}
                          placeholder="Leave empty to use default rich HTML template"
                          disabled={!isEmailEnabled}
                          rows={6}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Admin New Media Request */}
                  <div className="bg-gray-800 p-4 rounded-lg">
                    <h6 className="text-md font-medium text-white mb-2">🔔 Admin New Media Request</h6>
                    <p className="text-xs text-gray-500 mb-4">Sent to admins when a user submits a new movie or TV show request</p>
                    <div className="bg-blue-900/20 border border-blue-500/30 rounded p-3 mb-4">
                      <p className="text-xs text-blue-300 mb-2"><strong>Available placeholders:</strong></p>
                      <p className="text-xs text-gray-400">
                        <code className="text-blue-300">{'{mediaTitle}'}</code>, <code className="text-blue-300">{'{mediaType}'}</code>, <code className="text-blue-300">{'{mediaTypeLower}'}</code>, <code className="text-blue-300">{'{mediaEmoji}'}</code>, <code className="text-blue-300">{'{mediaYear}'}</code>, <code className="text-blue-300">{'{mediaDetails}'}</code>, <code className="text-blue-300">{'{requesterName}'}</code>, <code className="text-blue-300">{'{requesterEmail}'}</code>, <code className="text-blue-300">{'{adminName}'}</code>, <code className="text-blue-300">{'{requestId}'}</code>
                      </p>
                    </div>
                    <div className="space-y-4">
                      <Input
                        label="Subject"
                        value={settings.email_template_admin_media_request_subject || ''}
                        onChange={(e) => onSettingChange('email_template_admin_media_request_subject', e.target.value)}
                        placeholder="🔔 New {mediaType} request: &quot;{mediaTitle}&quot;"
                        disabled={!isEmailEnabled}
                      />
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body Text (Plain Text)</label>
                        <textarea
                          value={settings.email_template_admin_media_request_body_text || ''}
                          onChange={(e) => onSettingChange('email_template_admin_media_request_body_text', e.target.value)}
                          placeholder="Hi {adminName}!\n\nA new {mediaTypeLower} request has been submitted and needs your review.\n\nRequest details:\n- {mediaType}: &quot;{mediaTitle}&quot;{mediaYear}\n- Requested by: {requesterName} ({requesterEmail})\n- Request ID: #{requestId}\n\n{mediaDetails}\n\nBest regards,\n{serverName}"
                          disabled={!isEmailEnabled}
                          rows={10}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-300 mb-2">Body HTML (Optional - leave empty for default rich template)</label>
                        <textarea
                          value={settings.email_template_admin_media_request_body_html || ''}
                          onChange={(e) => onSettingChange('email_template_admin_media_request_body_html', e.target.value)}
                          placeholder="Leave empty to use default rich HTML template"
                          disabled={!isEmailEnabled}
                          rows={6}
                          className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed font-mono text-sm"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

