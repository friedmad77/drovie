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

/** The optional Jackett container from docker-compose (`--profile jackett`). */
export interface BundledJackett {
  found: boolean;
  url: string;
  apiKeyFound: boolean;
  indexerCount: number | null;
  uiPort: number;
}

/** The NAS Storage page: media folders as the container sees them. */
export interface StorageCheck {
  library: 'movies' | 'tv';
  path: string;
  ok: boolean;
  problem: string | null;
}

export interface StorageStatus {
  enabled: boolean;
  moviesPath: string;
  tvPath: string;
  capacityGb: number | null;
  detectedCapacityGb: number | null;
  checks: StorageCheck[];
}

/** The optional Plex webhook (PLX-343). */
export interface PlexWebhookStatus {
  enabled: boolean;
  keyConfigured: boolean;
  /** Returned only when a key is issued; the stored key is hashed. */
  url?: string;
}

type IntegrationId = 'omdb' | 'fanart' | 'trakt' | 'anthropic' | 'jackett';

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
];

function isConfigured(id: IntegrationId, status: IntegrationStatus): boolean {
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
  if (status.jackett.url) stored.add('jackettUrl');
  if (status.jackett.apiKeyConfigured) stored.add('jackettApiKey');
  return stored;
}

export interface IntegrationsStepProps {
  onBack: () => void;
  /** Called after saving with the titles of the integrations now on. */
  onDone: (enabled: string[]) => void;
  /** The owner skipped this step without saving. */
  onSkip: () => void;
}

/**
 * Optional integrations in the setup wizard: what each one adds, where to get
 * a key, and a switch to turn it on. Nothing here is required, and every value
 * can be changed later in Settings.
 */
export const IntegrationsStep: React.FC<IntegrationsStepProps> = ({ onBack, onDone, onSkip }) => {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [enabled, setEnabled] = useState<Set<IntegrationId>>(new Set());
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncOn, setSyncOn] = useState(true);
  const [syncMinutes, setSyncMinutes] = useState('60');
  const [bundled, setBundled] = useState<BundledJackett | null>(null);
  const [useBundled, setUseBundled] = useState(false);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [storageOn, setStorageOn] = useState(false);
  const [moviesPath, setMoviesPath] = useState('');
  const [tvPath, setTvPath] = useState('');
  const [capacityGb, setCapacityGb] = useState('');
  const [storageChecks, setStorageChecks] = useState<StorageCheck[]>([]);
  const [checking, setChecking] = useState(false);
  const [webhook, setWebhook] = useState<PlexWebhookStatus | null>(null);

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
    // Only a hint: when the lookup fails the Jackett card works as before.
    setupRequest<BundledJackett>('/jackett/bundled')
      .then(found => { if (!cancelled) setBundled(found); })
      .catch(() => { /* no bundled Jackett */ });
    // Also only a hint: without it the storage card stays hidden.
    setupRequest<StorageStatus>('/storage')
      .then(current => {
        if (cancelled) return;
        setStorage(current);
        setStorageOn(current.enabled);
        setMoviesPath(current.moviesPath);
        setTvPath(current.tvPath);
        const size = current.capacityGb ?? current.detectedCapacityGb;
        setCapacityGb(size ? String(size) : '');
        setStorageChecks(current.checks);
      })
      .catch(() => { /* storage card hidden */ });
    // Hint too: without it the webhook card stays hidden.
    setupRequest<PlexWebhookStatus>('/plex-webhook')
      .then(current => { if (!cancelled) setWebhook(current); })
      .catch(() => { /* webhook card hidden */ });
    return () => { cancelled = true; };
  }, []);

  const bundledUsable = !!bundled?.found && bundled.apiKeyFound;

  // A running bundled Jackett is almost certainly what the owner wants, unless
  // a different Jackett is already set up.
  useEffect(() => {
    if (!status || !bundled?.found || !bundled.apiKeyFound) return;
    const otherJackett = isConfigured('jackett', status) && status.jackett.url !== bundled.url;
    if (otherJackett) return;
    setUseBundled(true);
    setEnabled(prev => new Set(prev).add('jackett'));
  }, [status, bundled]);

  const stored = status ? storedFields(status) : new Set<string>();
  const titlesOf = (ids: Set<IntegrationId>) => INTEGRATIONS.filter(i => ids.has(i.id)).map(i => i.title);

  const toggle = (id: IntegrationId) => setEnabled(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  /** Fields with neither a typed value nor a stored one. */
  const missingFor = (integration: Integration): Field[] =>
    integration.id === 'jackett' && useBundled && bundledUsable
      ? []
      : integration.fields.filter(f => !values[f.name]?.trim() && !stored.has(f.name));

  const incomplete = INTEGRATIONS.filter(i => enabled.has(i.id) && missingFor(i).length > 0);
  const capacityInvalid = storageOn && !!capacityGb.trim() && !(Number(capacityGb) > 0);
  const storageInvalid = storageOn && (!moviesPath.trim() || !tvPath.trim() || capacityInvalid);
  const minutes = Number(syncMinutes);
  const syncInvalid = syncOn && (!Number.isInteger(minutes) || minutes < 15);

  const checkStorage = async () => {
    setChecking(true);
    try {
      const result = await setupRequest<{ checks: StorageCheck[] }>('/storage/check', { moviesPath, tvPath });
      setStorageChecks(result.checks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the folders');
    } finally {
      setChecking(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      let storageSaved = storage;
      if (storage && (storageOn || storage.enabled)) {
        storageSaved = await setupRequest<StorageStatus>('/storage', {
          enabled: storageOn,
          moviesPath: moviesPath.trim(),
          tvPath: tvPath.trim(),
          capacityGb: capacityGb.trim() ? Number(capacityGb) : undefined,
        });
        setStorage(storageSaved);
        setStorageChecks(storageSaved.checks);
      }
      const body: Record<string, unknown> = {};
      for (const integration of INTEGRATIONS) {
        if (!enabled.has(integration.id)) continue;
        if (integration.id === 'jackett' && useBundled && bundledUsable) {
          // The server fills in the address and key; the key never reaches the browser.
          body.useBundledJackett = true;
          continue;
        }
        for (const field of integration.fields) {
          const value = values[field.name]?.trim();
          if (value) body[field.name] = value;
        }
      }
      body.plexSyncEnabled = syncOn;
      if (syncOn) body.plexSyncIntervalMinutes = minutes;
      const result = await setupRequest<IntegrationStatus>('/integrations', body);
      setStatus(result);
      const titles = titlesOf(new Set(INTEGRATIONS.filter(i => isConfigured(i.id, result)).map(i => i.id)));
      const extras = [
        ...(storageSaved?.enabled ? ['NAS storage monitoring'] : []),
        ...(webhook?.enabled ? ['Plex webhook'] : []),
      ];
      onDone([...titles, ...extras]);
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

          {storage && (
            <StorageCard
              on={storageOn}
              onToggle={() => setStorageOn(on => !on)}
              moviesPath={moviesPath}
              tvPath={tvPath}
              capacityGb={capacityGb}
              onMoviesPath={value => { setMoviesPath(value); setStorageChecks([]); }}
              onTvPath={value => { setTvPath(value); setStorageChecks([]); }}
              onCapacityGb={setCapacityGb}
              checks={storageChecks}
              checking={checking}
              onCheck={() => void checkStorage()}
              detectedCapacityGb={storage.detectedCapacityGb}
            />
          )}

          {webhook && <PlexWebhookCard status={webhook} onEnabled={setWebhook} />}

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
                {on && integration.id === 'jackett' && bundled?.found && (
                  <BundledJackettNote
                    bundled={bundled}
                    useBundled={useBundled && bundledUsable}
                    onToggle={() => setUseBundled(u => !u)}
                  />
                )}
                {on && !(integration.id === 'jackett' && useBundled && bundledUsable) && (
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
          <Button variant="ghost" onClick={onSkip} disabled={busy}>
            Skip
          </Button>
          <Button onClick={() => void save()} disabled={busy || status === null || incomplete.length > 0 || syncInvalid || storageInvalid}>
            {busy ? 'Saving…' : 'Save and continue'}
          </Button>
        </div>
      </div>
    </>
  );
};

IntegrationsStep.displayName = 'IntegrationsStep';

interface BundledJackettNoteProps {
  bundled: BundledJackett;
  useBundled: boolean;
  onToggle: () => void;
}

/** What the wizard found about the bundled Jackett, and a link to its own page for adding indexers. */
const BundledJackettNote: React.FC<BundledJackettNoteProps> = ({ bundled, useBundled, onToggle }) => {
  const jackettPage = `${window.location.protocol}//${window.location.hostname}:${bundled.uiPort}`;
  return (
    <div className="mt-3 ml-7 rounded-lg border border-green-700/60 bg-green-900/20 p-3 space-y-2 text-sm">
      <p className="font-medium text-green-300">Bundled Jackett found</p>
      {bundled.apiKeyFound ? (
        <>
          <label className="flex items-start gap-2 cursor-pointer text-gray-200">
            <input type="checkbox" className="mt-1" checked={useBundled} onChange={onToggle} aria-label="Use the bundled Jackett" />
            <span>
              Use it at <span className="font-mono">{bundled.url}</span>. Its API key is filled in for you.
            </span>
          </label>
          {bundled.indexerCount === 0 && (
            <p className="text-yellow-200">
              It has no indexers yet, so searches will find nothing. Add at least one on Jackett&apos;s page.
            </p>
          )}
          {typeof bundled.indexerCount === 'number' && bundled.indexerCount > 0 && (
            <p className="text-gray-300">{bundled.indexerCount} indexer{bundled.indexerCount === 1 ? '' : 's'} set up.</p>
          )}
        </>
      ) : (
        <p className="text-gray-300">
          It is running at <span className="font-mono">{bundled.url}</span>, but its API key could not be read. Copy the
          key from the top of Jackett&apos;s page into the field below.
        </p>
      )}
      <p className="text-xs text-gray-400">
        Add indexers and set an admin password on{' '}
        <a className="text-plex-orange underline" href={jackettPage} target="_blank" rel="noreferrer">Jackett&apos;s page</a>{' '}
        (port {bundled.uiPort}).
      </p>
    </div>
  );
};

BundledJackettNote.displayName = 'BundledJackettNote';

interface StorageCardProps {
  on: boolean;
  onToggle: () => void;
  moviesPath: string;
  tvPath: string;
  capacityGb: string;
  onMoviesPath: (value: string) => void;
  onTvPath: (value: string) => void;
  onCapacityGb: (value: string) => void;
  checks: StorageCheck[];
  checking: boolean;
  onCheck: () => void;
  detectedCapacityGb: number | null;
}

/** NAS storage monitoring: needs the media folders mounted into the container. */
const StorageCard: React.FC<StorageCardProps> = ({
  on, onToggle, moviesPath, tvPath, capacityGb, onMoviesPath, onTvPath, onCapacityGb, checks, checking, onCheck, detectedCapacityGb,
}) => {
  const checkFor = (library: StorageCheck['library']) => checks.find(c => c.library === library);
  const inputClass = 'w-full px-3 py-2 rounded-lg bg-gray-700 border-2 border-gray-600 text-white focus:outline-none focus:ring-2 focus:ring-plex-orange font-mono text-sm';
  const row = (library: StorageCheck['library'], label: string, value: string, onChange: (v: string) => void) => {
    const check = checkFor(library);
    return (
      <div className="space-y-1">
        <input aria-label={`${label} folder`} className={inputClass} value={value} onChange={e => onChange(e.target.value)} />
        {check?.ok && <p className="text-xs text-green-400">Found {check.path}</p>}
        {check && !check.ok && <p className="text-xs text-yellow-200">{check.problem}</p>}
      </div>
    );
  };
  return (
    <div className="rounded-lg border border-gray-700 bg-plex-black/40 p-3">
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" className="mt-1" checked={on} onChange={onToggle} aria-label="Monitor NAS storage" />
        <span className="flex-1">
          <span className="font-medium">NAS storage monitoring</span>
          <span className="block text-sm text-gray-400">
            Charts how much space your Movies and TV folders use over time, on the NAS Storage page in the menu. You can change it later in Settings → System → Storage.
          </span>
        </span>
      </label>
      {on && (
        <div className="mt-3 ml-7 space-y-2">
          <p className="text-xs text-gray-400">
            Drovie reads these folders inside its container, so mount your media folder first: in
            docker-compose.yml, uncomment <span className="font-mono">- /path/to/media:/media:ro</span> under the
            app, set your path, and run <span className="font-mono">docker compose up -d</span>.
          </p>
          {row('movies', 'Movies', moviesPath, onMoviesPath)}
          {row('tv', 'TV', tvPath, onTvPath)}
          <div className="flex items-center gap-2 text-sm text-gray-300">
            <span>Drive size</span>
            <input
              type="number"
              min={1}
              aria-label="Drive size in GB"
              className="w-28 px-3 py-2 rounded-lg bg-gray-700 border-2 border-gray-600 text-white focus:outline-none focus:ring-2 focus:ring-plex-orange"
              value={capacityGb}
              placeholder={detectedCapacityGb ? String(detectedCapacityGb) : 'GB'}
              onChange={e => onCapacityGb(e.target.value)}
            />
            <span>GB, used to show free space.</span>
          </div>
          <Button variant="ghost" onClick={onCheck} disabled={checking}>
            {checking ? 'Checking…' : 'Check folders'}
          </Button>
        </div>
      )}
    </div>
  );
};

StorageCard.displayName = 'StorageCard';

interface PlexWebhookCardProps {
  status: PlexWebhookStatus;
  onEnabled: (status: PlexWebhookStatus) => void;
}

/**
 * The Plex webhook (PLX-343): Plex tells Drovie the moment something is added
 * or finished, instead of Drovie finding out at the next sync. Plex's form
 * takes only a URL, so the key goes in the URL. The key is stored hashed, so
 * the URL can be shown only right after a key is made; asking again makes a
 * new key and the old URL stops working.
 */
const PlexWebhookCard: React.FC<PlexWebhookCardProps> = ({ status, onEnabled }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      onEnabled(await setupRequest<PlexWebhookStatus>('/plex-webhook', { fallbackAppUrl: window.location.origin }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not turn on the webhook');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!status.url) return;
    try {
      await navigator.clipboard.writeText(status.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-lg border border-gray-700 bg-plex-black/40 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="font-medium">Plex webhook</span>
        {status.enabled && <span className="text-xs text-green-400">On</span>}
      </div>
      <p className="text-sm text-gray-400">
        Plex tells Drovie the moment something new arrives or someone finishes watching, so requests flip to
        available and recommendations update within seconds instead of at the next sync. Needs Plex Pass.
      </p>
      {status.url ? (
        <div className="space-y-2 text-sm">
          <p className="text-gray-300">
            In Plex, open <span className="font-medium">Settings › Webhooks</span>, choose{' '}
            <span className="font-medium">Add Webhook</span>, paste this URL and save:
          </p>
          <div className="flex gap-2 items-start">
            <code className="flex-1 break-all rounded bg-black/50 px-2 py-1 text-xs" aria-label="Plex webhook URL">{status.url}</code>
            <Button variant="ghost" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <p className="text-xs text-gray-500">
            It holds a secret key, and this is the only time it is shown. If you lose it, make a new one in
            Settings › Connections › Plex › Instant updates.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {status.enabled && status.keyConfigured && (
            <p className="text-xs text-gray-400">
              Already on. Making a new URL replaces the old key, so update it in Plex too.
            </p>
          )}
          <Button variant="ghost" onClick={() => void turnOn()} disabled={busy}>
            {busy ? 'Working…' : status.enabled ? 'Make a new webhook URL' : 'Turn on and show the URL'}
          </Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </div>
  );
};

PlexWebhookCard.displayName = 'PlexWebhookCard';

export default IntegrationsStep;
