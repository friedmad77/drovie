import React, { useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { setupRequest } from '../api';
import type { IntegrationStatus } from './IntegrationsStep';

/** What finds releases. Drives the default on the Downloads step that follows. */
export type IndexerChoice = 'arr' | 'jackett';

/** The optional Jackett container from docker-compose (`--profile jackett`). */
export interface BundledJackett {
  found: boolean;
  url: string;
  apiKeyFound: boolean;
  indexerCount: number | null;
  uiPort: number;
}

const link = (href: string, text: string) => (
  <a className="text-plex-orange underline" href={href} target="_blank" rel="noreferrer">{text}</a>
);

const JACKETT_URL = 'https://github.com/Jackett/Jackett';

type ChoiceId = IndexerChoice | 'prowlarr';

const CHOICES: Array<{ id: ChoiceId; title: string; badge: string; text: React.ReactNode; disabled?: boolean }> = [
  {
    id: 'arr',
    title: 'Radarr and Sonarr',
    badge: 'Recommended',
    text: (
      <>
        {link('https://radarr.video', 'Radarr')} and {link('https://sonarr.tv', 'Sonarr')} search with the
        indexers you already added to them, so there is nothing to set up here. Pick this if you run them.
      </>
    ),
  },
  {
    id: 'prowlarr',
    title: 'Prowlarr',
    badge: 'Coming soon',
    text: <>Connect {link('https://prowlarr.com', 'Prowlarr')} to share one set of indexers. Not available yet.</>,
    disabled: true,
  },
  {
    id: 'jackett',
    title: 'Jackett',
    badge: 'For put.io',
    text: (
      <>
        Drovie searches your trackers through {link(JACKETT_URL, 'Jackett')}. put.io needs it to find
        downloads, and admins also get a release search on every movie and episode page.
      </>
    ),
  },
];

export interface IndexerStepProps {
  /** The choice made on an earlier visit, if any. */
  initial: IndexerChoice | null;
  onBack: () => void;
  /** Called after saving, with a one-line summary and the choice. */
  onDone: (summary: string, choice: IndexerChoice) => void;
  /** "Not now": nothing is saved. */
  onSkip: () => void;
}

/**
 * Setup wizard: what searches for releases (PLX-354). Radarr and Sonarr bring
 * their own indexers; Jackett is set up here, using the bundled container
 * when it is running. Prowlarr is shown as coming soon (PLX-243).
 */
export const IndexerStep: React.FC<IndexerStepProps> = ({ initial, onBack, onDone, onSkip }) => {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [bundled, setBundled] = useState<BundledJackett | null>(null);
  const [choice, setChoice] = useState<IndexerChoice | null>(initial);
  const [useBundled, setUseBundled] = useState(false);
  const [jackettUrl, setJackettUrl] = useState('');
  const [jackettKey, setJackettKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setupRequest<IntegrationStatus>('/integrations')
      .then(current => {
        if (cancelled) return;
        setStatus(current);
        if (current.jackett.url && current.jackett.apiKeyConfigured) setChoice(c => c ?? 'jackett');
      })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load indexer settings'); });
    // Only a hint: when the lookup fails the Jackett fields work as before.
    setupRequest<BundledJackett>('/jackett/bundled')
      .then(found => { if (!cancelled) setBundled(found); })
      .catch(() => { /* no bundled Jackett */ });
    return () => { cancelled = true; };
  }, []);

  const bundledUsable = !!bundled?.found && bundled.apiKeyFound;
  const savedUrl = status?.jackett.url ?? null;
  const savedKey = !!status?.jackett.apiKeyConfigured;

  // A running bundled Jackett is almost certainly what the owner wants, unless
  // a different Jackett is already set up.
  useEffect(() => {
    if (!status || !bundledUsable || !bundled) return;
    if (savedUrl && savedKey && savedUrl !== bundled.url) return;
    setUseBundled(true);
  }, [status, bundled, bundledUsable, savedUrl, savedKey]);

  const usingBundled = useBundled && bundledUsable;
  const jackettMissing = choice === 'jackett' && !usingBundled
    && ((!jackettUrl.trim() && !savedUrl) || (!jackettKey.trim() && !savedKey));

  const save = async () => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      if (choice === 'jackett') {
        const body: Record<string, unknown> = usingBundled
          // The server fills in the address and key; the key never reaches the browser.
          ? { useBundledJackett: true }
          : {
              ...(jackettUrl.trim() ? { jackettUrl: jackettUrl.trim() } : {}),
              ...(jackettKey.trim() ? { jackettApiKey: jackettKey.trim() } : {}),
            };
        if (Object.keys(body).length > 0) setStatus(await setupRequest<IntegrationStatus>('/integrations', body));
      }
      onDone(choice === 'jackett' ? 'Jackett' : 'Radarr and Sonarr', choice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the indexer settings');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="text-lg font-semibold">Indexers (optional)</h2>
      <p className="text-sm text-gray-400">
        Choose what searches your trackers for releases. The next step, Downloads, picks what fetches them.
      </p>

      {status === null && !error && <p className="text-sm text-gray-400">Loading…</p>}

      {status && (
        <div className="space-y-2" role="radiogroup" aria-label="Indexer">
          {CHOICES.map(c => (
            <div
              key={c.id}
              className={`rounded-lg border p-3 ${
                choice === c.id ? 'border-plex-orange bg-plex-orange/10' : 'border-gray-700 bg-plex-black/40'
              } ${c.disabled ? 'opacity-60' : ''}`}
            >
              {/* Links inside a <label> don't toggle its radio: an <a> is interactive content. */}
              <label className={`flex items-start gap-3 ${c.disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                <input
                  type="radio"
                  name="indexer"
                  className="mt-1"
                  checked={choice === c.id}
                  disabled={c.disabled}
                  onChange={() => { if (c.id !== 'prowlarr') setChoice(c.id); }}
                  aria-label={c.title}
                />
                <span className="flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{c.title}</span>
                    <span className="text-xs text-gray-400">{c.badge}</span>
                    {c.id === 'jackett' && savedUrl && savedKey && <span className="text-xs text-green-400">Configured</span>}
                  </span>
                  <span className="block text-sm text-gray-400">{c.text}</span>
                </span>
              </label>

              {c.id === 'jackett' && choice === 'jackett' && (
                <div className="mt-3 ml-7 space-y-2">
                  {bundled?.found ? (
                    <BundledJackettNote bundled={bundled} useBundled={usingBundled} onToggle={() => setUseBundled(u => !u)} />
                  ) : (
                    <p className="text-xs text-gray-400">
                      Jackett isn&apos;t installed by default. Start the bundled one with{' '}
                      <code>docker compose --profile jackett up -d</code> and come back to this step, or enter the
                      address and API key of a Jackett you already run (shown at the top of its dashboard).
                    </p>
                  )}
                  {!usingBundled && (
                    <>
                      <Input
                        type="text"
                        autoComplete="off"
                        aria-label="Jackett address"
                        placeholder={savedUrl ? `Saved: ${savedUrl}` : 'http://jackett:9117'}
                        value={jackettUrl}
                        onChange={e => setJackettUrl(e.target.value)}
                      />
                      <Input
                        type="password"
                        autoComplete="off"
                        aria-label="Jackett API key"
                        placeholder={savedKey ? 'Jackett API key (saved; leave blank to keep)' : 'Jackett API key'}
                        value={jackettKey}
                        onChange={e => setJackettKey(e.target.value)}
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className="bg-red-900/50 border border-red-600 rounded-lg p-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="flex gap-3 justify-between">
        <Button variant="ghost" onClick={onBack} disabled={busy}>Back</Button>
        <div className="flex gap-3">
          <Button variant="ghost" onClick={onSkip} disabled={busy}>Not now</Button>
          <Button onClick={() => void save()} disabled={busy || status === null || !choice || jackettMissing}>
            {busy ? 'Saving…' : 'Save and continue'}
          </Button>
        </div>
      </div>
    </>
  );
};

IndexerStep.displayName = 'IndexerStep';

interface BundledJackettNoteProps {
  bundled: BundledJackett;
  useBundled: boolean;
  onToggle: () => void;
}

/** What the wizard found about the bundled Jackett, and a link to its own page for adding indexers. */
const BundledJackettNote: React.FC<BundledJackettNoteProps> = ({ bundled, useBundled, onToggle }) => {
  const jackettPage = `${window.location.protocol}//${window.location.hostname}:${bundled.uiPort}`;
  return (
    <div className="rounded-lg border border-green-700/60 bg-green-900/20 p-3 space-y-2 text-sm">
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

export default IndexerStep;
