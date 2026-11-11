import React, { useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { setupRequest } from '../api';

export interface IntegrationStatus {
  omdb: boolean;
  fanart: boolean;
  trakt: boolean;
  anthropic: boolean;
  putio: { enabled: boolean; tokenConfigured: boolean };
  jackett: { url: string | null; apiKeyConfigured: boolean };
  plexSync: { enabled: boolean; intervalMinutes: number };
}

type IntegrationId = 'omdb' | 'fanart' | 'trakt' | 'anthropic' | 'jackett' | 'putio';

interface Field {
  name: string;
  label: string;
  secret?: boolean;
  placeholder?: string;
}

interface Integration {
  id: IntegrationId;
  title: string;
  provides: string;
  getKey: React.ReactNode;
  fields: Field[];
  note?: string;
}

const link = (href: string, text: string) => (
  <a className="text-plex-orange underline" href={href} target="_blank" rel="noreferrer">{text}</a>
);

const INTEGRATIONS: Integration[] = [
  {
    id: 'omdb',
    title: 'OMDb',
    provides: 'Rotten Tomatoes scores on movie cards and detail pages.',
    getKey: <>Free key (1,000 lookups a day) from {link('https://www.omdbapi.com/apikey.aspx', 'omdbapi.com')}.</>,
    fields: [{ name: 'omdbApiKey', label: 'OMDb API key', secret: true }],
  },
  {
    id: 'fanart',
    title: 'Fanart.tv',
    provides: 'Title logos and high-quality backgrounds for movies and shows when Plex does not have them.',
    getKey: <>Free personal key from {link('https://fanart.tv/get-an-api-key/', 'fanart.tv')}.</>,
    fields: [{ name: 'fanartApiKey', label: 'Fanart.tv API key', secret: true }],
  },
  {
    id: 'trakt',
    title: 'Trakt',
    provides: 'Curated lists from Trakt (for example "IMDb Top 250") on the home page, plus streaming-service details.',
    getKey: <>Create an app at {link('https://trakt.tv/oauth/applications', 'trakt.tv/oauth/applications')} (any redirect URI works) and copy its Client ID and Secret.</>,
    fields: [
      { name: 'traktClientId', label: 'Trakt Client ID', secret: true },
      { name: 'traktClientSecret', label: 'Trakt Client Secret', secret: true },
    ],
  },
  {
    id: 'anthropic',
    title: 'Anthropic (Claude)',
    provides: 'A short, plain-language summary of each person\'s taste profile, written by Claude from what they watch and rate.',
    getKey: <>Create a key at {link('https://console.anthropic.com/settings/keys', 'console.anthropic.com')}. Usage is billed to your Anthropic account.</>,
    fields: [{ name: 'anthropicApiKey', label: 'Anthropic API key', secret: true }],
  },
  {
    id: 'jackett',
    title: 'Jackett',
    provides: 'Searches your torrent indexers. Admins get a release search on every movie and episode page, and put.io uses it to find downloads.',
    getKey: <>Run {link('https://github.com/Jackett/Jackett', 'Jackett')} and add your indexers, then copy its address and the API key shown at the top of its dashboard.</>,
    fields: [
      { name: 'jackettUrl', label: 'Jackett address', placeholder: 'http://jackett:9117' },
      { name: 'jackettApiKey', label: 'Jackett API key', secret: true },
    ],
  },
  {
    id: 'putio',
    title: 'put.io downloads',
    provides: 'Sends approved requests to put.io to download, and shows live download progress on each request.',
    getKey: <>Needs a put.io account: create an OAuth app at {link('https://app.put.io/oauth', 'app.put.io/oauth')} and copy its token. Turn on Jackett too, so Drovie can find releases.</>,
    note: 'Files finish on put.io. Getting them into your Plex library needs a sync tool on your side; the companion downloader ships with the beta.',
    fields: [{ name: 'putioOauthToken', label: 'put.io OAuth token', secret: true }],
  },
];

function isConfigured(id: IntegrationId, status: IntegrationStatus): boolean {
  if (id === 'putio') return status.putio.enabled && status.putio.tokenConfigured;
  if (id === 'jackett') return !!status.jackett.url && status.jackett.apiKeyConfigured;
  return status[id];
}

/** Which fields already hold a stored value, so they can be left blank to keep it. */
function storedFields(status: IntegrationStatus): Set<string> {
  const stored = new Set<string>();
  if (status.omdb) stored.add('omdbApiKey');
  if (status.fanart) stored.add('fanartApiKey');
  // Status reports Trakt as one flag; a stored client ID implies its secret was saved with it.
  if (status.trakt) { stored.add('traktClientId'); stored.add('traktClientSecret'); }
  if (status.anthropic) stored.add('anthropicApiKey');
  if (status.putio.tokenConfigured) stored.add('putioOauthToken');
  if (status.jackett.url) stored.add('jackettUrl');
  if (status.jackett.apiKeyConfigured) stored.add('jackettApiKey');
  return stored;
}

export interface IntegrationsStepProps {
  onBack: () => void;
  /** Called after saving (or skipping) with the titles of the integrations now on. */
  onDone: (enabled: string[]) => void;
}

/**
 * Optional integrations in the setup wizard: what each one adds, where to get
 * a key, and a switch to turn it on. Nothing here is required, and every value
 * can be changed later in Settings.
 */
export const IntegrationsStep: React.FC<IntegrationsStepProps> = ({ onBack, onDone }) => {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [enabled, setEnabled] = useState<Set<IntegrationId>>(new Set());
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncOn, setSyncOn] = useState(true);
  const [syncMinutes, setSyncMinutes] = useState('60');

  useEffect(() => {
    let cancelled = false;
    setupRequest<IntegrationStatus>('/integrations')
      .then(current => {
        if (cancelled) return;
        setStatus(current);
        setEnabled(new Set(INTEGRATIONS.filter(i => isConfigured(i.id, current)).map(i => i.id)));
        setSyncOn(current.plexSync.enabled);
        setSyncMinutes(String(current.plexSync.intervalMinutes));
      })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load integrations'); });
    return () => { cancelled = true; };
  }, []);

  const stored = status ? storedFields(status) : new Set<string>();
  const titlesOf = (ids: Set<IntegrationId>) => INTEGRATIONS.filter(i => ids.has(i.id)).map(i => i.title);

  const toggle = (id: IntegrationId) => setEnabled(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  /** Fields with neither a typed value nor a stored one. */
  const missingFor = (integration: Integration): Field[] =>
    integration.fields.filter(f => !values[f.name]?.trim() && !stored.has(f.name));

  const incomplete = INTEGRATIONS.filter(i => enabled.has(i.id) && missingFor(i).length > 0);
  const minutes = Number(syncMinutes);
  const syncInvalid = syncOn && (!Number.isInteger(minutes) || minutes < 15);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {};
      for (const integration of INTEGRATIONS) {
        if (!enabled.has(integration.id)) continue;
        for (const field of integration.fields) {
          const value = values[field.name]?.trim();
          if (value) body[field.name] = value;
        }
      }
      // put.io is the one integration with an on/off switch of its own.
      if (enabled.has('putio') || status?.putio.enabled) body.putioEnabled = enabled.has('putio');
      body.plexSyncEnabled = syncOn;
      if (syncOn) body.plexSyncIntervalMinutes = minutes;
      const result = await setupRequest<IntegrationStatus>('/integrations', body);
      setStatus(result);
      onDone(titlesOf(new Set(INTEGRATIONS.filter(i => isConfigured(i.id, result)).map(i => i.id))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save integrations');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="text-lg font-semibold">Extras (optional)</h2>
      <p className="text-sm text-gray-400">
        Turn on any of these to add more to Drovie. Each needs its own API key; skip any you
        don&apos;t want. You can change them later in Settings.
      </p>

      {status === null && !error && <p className="text-sm text-gray-400">Loading…</p>}

      {status && (
        <div className="space-y-3">
          <div className="rounded-lg border border-gray-700 bg-plex-black/40 p-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={syncOn}
                onChange={() => setSyncOn(on => !on)}
                aria-label="Sync the Plex library"
              />
              <span className="flex-1">
                <span className="font-medium">Plex library sync</span>
                <span className="block text-sm text-gray-400">
                  Reads your Plex library into Drovie so it knows what you already have: &quot;On Plex&quot;
                  badges, requests marked available when they arrive, and the Plex shelves. Recommended.
                </span>
              </span>
            </label>
            {syncOn && (
              <div className="mt-3 ml-7 flex items-center gap-2 text-sm text-gray-300">
                <span>Every</span>
                <input
                  type="number"
                  min={15}
                  aria-label="Minutes between syncs"
                  className="w-24 px-3 py-2 rounded-lg bg-gray-700 border-2 border-gray-600 text-white focus:outline-none focus:ring-2 focus:ring-plex-orange"
                  value={syncMinutes}
                  onChange={e => setSyncMinutes(e.target.value)}
                />
                <span>minutes (15 or more). The first sync starts when you save.</span>
              </div>
            )}
          </div>

          {INTEGRATIONS.map(integration => {
            const on = enabled.has(integration.id);
            const configured = isConfigured(integration.id, status);
            return (
              <div key={integration.id} className="rounded-lg border border-gray-700 bg-plex-black/40 p-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={on}
                    onChange={() => toggle(integration.id)}
                    aria-label={`Use ${integration.title}`}
                  />
                  <span className="flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{integration.title}</span>
                      {configured && <span className="text-xs text-green-400">Configured</span>}
                    </span>
                    <span className="block text-sm text-gray-400">{integration.provides}</span>
                  </span>
                </label>
                {on && (
                  <div className="mt-3 ml-7 space-y-2">
                    <p className="text-xs text-gray-400">{integration.getKey}</p>
                    {integration.note && <p className="text-xs text-gray-500">{integration.note}</p>}
                    {integration.fields.map(field => (
                      <Input
                        key={field.name}
                        type={field.secret ? 'password' : 'text'}
                        autoComplete="off"
                        aria-label={field.label}
                        placeholder={field.name === 'jackettUrl' && status.jackett.url
                          ? `Saved: ${status.jackett.url}`
                          : stored.has(field.name) ? `${field.label} (saved; leave blank to keep)` : (field.placeholder ?? field.label)}
                        value={values[field.name] ?? ''}
                        onChange={e => setValues(v => ({ ...v, [field.name]: e.target.value }))}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {incomplete.length > 0 && (
        <p className="text-xs text-gray-400">
          Fill in the keys for {incomplete.map(i => i.title).join(', ')}, or untick {incomplete.length > 1 ? 'them' : 'it'}.
        </p>
      )}

      {error && (
        <div role="alert" className="bg-red-900/50 border border-red-600 rounded-lg p-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="flex gap-3 justify-between">
        <Button variant="ghost" onClick={onBack} disabled={busy}>Back</Button>
        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => onDone(status ? titlesOf(new Set(INTEGRATIONS.filter(i => isConfigured(i.id, status)).map(i => i.id))) : [])} disabled={busy}>
            Skip
          </Button>
          <Button onClick={() => void save()} disabled={busy || status === null || incomplete.length > 0 || syncInvalid}>
            {busy ? 'Saving…' : 'Save and continue'}
          </Button>
        </div>
      </div>
    </>
  );
};

IntegrationsStep.displayName = 'IntegrationsStep';

export default IntegrationsStep;
