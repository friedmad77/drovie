import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { Input } from '../../../shared/components/ui/Input';
import { BASE_PATH } from '../../../shared/utils/basePath';
import { setupRequest } from '../api';
import { IntegrationsStep } from './IntegrationsStep';
import { EmailStep } from './EmailStep';
import { DownloadsStep } from './DownloadsStep';
import { IndexerStep, type IndexerChoice } from './IndexerStep';
import { PushStep, type PushRelayStatus } from './PushStep';
import { REMINDER_CONSEQUENCES } from '../../../shared/utils/setupPaths';
import { plexAddress } from '../utils/plexAddress';

interface ServerConnection {
  uri: string;
  local: boolean;
  relay: boolean;
}

interface PlexServer {
  name: string;
  machineIdentifier: string;
  connections: ServerConnection[];
}

interface SetupState {
  plexConfigured: boolean;
  tmdbConfigured: boolean;
  appUrl: string | null;
}

type Step = 'plex' | 'tmdb' | 'appUrl' | 'email' | 'push' | 'indexer' | 'downloads' | 'integrations' | 'finish';

/** Optional steps the owner can skip. Each one skipped becomes a reminder dot in Settings. */
type SkippableStep = 'appUrl' | 'email' | 'downloads' | 'integrations';

const SKIPPED_LABELS: Record<SkippableStep, string> = {
  appUrl: 'Public address',
  email: 'Email',
  downloads: 'Downloads',
  integrations: 'Extras',
};

const STEPS: Array<{ id: Step; label: string }> = [
  { id: 'plex', label: 'Plex server' },
  { id: 'tmdb', label: 'TMDB' },
  { id: 'appUrl', label: 'Address' },
  { id: 'email', label: 'Email' },
  { id: 'push', label: 'iPhone push' },
  { id: 'indexer', label: 'Indexers' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'integrations', label: 'Extras' },
  { id: 'finish', label: 'Finish' },
];

const connectionLabel = (c: ServerConnection) =>
  c.relay ? 'Relay (slow, works anywhere)' : c.local ? 'Local network' : 'Remote';

export interface SetupWizardProps {
  ownerName?: string;
  onComplete: () => void;
  onSignOut: () => void;
}

/**
 * First-run setup (PLX-212). The owner has already claimed the install by
 * signing in with Plex; this collects the rest: which Plex server, a TMDB key,
 * the public address, email, downloads, and the optional integrations. The last four
 * can be skipped; a skipped step leaves a reminder dot in the Settings menu.
 * Every value can be changed later in Settings.
 */
export const SetupWizard: React.FC<SetupWizardProps> = ({ ownerName, onComplete, onSignOut }) => {
  const [step, setStep] = useState<Step>('plex');
  const [state, setState] = useState<SetupState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [servers, setServers] = useState<PlexServer[] | null>(null);
  const [serverId, setServerId] = useState('');
  const [uri, setUri] = useState('');
  const [savedServer, setSavedServer] = useState<string | null>(null);

  const [tmdbKey, setTmdbKey] = useState('');
  const [extras, setExtras] = useState<string[]>([]);
  const [emailSummary, setEmailSummary] = useState<string | null>(null);
  const [downloadsSummary, setDownloadsSummary] = useState<string | null>(null);
  const [indexer, setIndexer] = useState<IndexerChoice | null>(null);
  const [indexerSummary, setIndexerSummary] = useState<string | null>(null);
  /** put.io was picked on Downloads; it can't find anything until Jackett is set up. */
  const [usesPutio, setUsesPutio] = useState(false);
  /** Null until known; the push step only shows on a server without its own Apple key. */
  const [pushRelay, setPushRelay] = useState<PushRelayStatus | null>(null);
  const [pushSummary, setPushSummary] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<SkippableStep[]>([]);
  const [appUrlValue, setAppUrlValue] = useState(`${window.location.origin}${BASE_PATH}`.replace(/\/+$/, ''));

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadServers = useCallback(() => run(async () => {
    const data = await setupRequest<{ servers: PlexServer[] }>('/servers');
    setServers(data.servers);
    if (data.servers.length > 0) {
      setServerId(data.servers[0].machineIdentifier);
      setUri(data.servers[0].connections[0]?.uri ?? '');
    }
  }), [run]);

  useEffect(() => {
    void run(async () => {
      const current = await setupRequest<SetupState>('/state');
      setState(current);
      if (current.appUrl) setAppUrlValue(current.appUrl);
    });
    void loadServers();
    // Not run(): a server that can't answer simply doesn't get the push step.
    setupRequest<PushRelayStatus>('/push-relay')
      .then(setPushRelay)
      .catch(() => setPushRelay({ available: false, enabled: false }));
  }, [run, loadServers]);

  const showPush = pushRelay?.available === true;
  const steps = showPush ? STEPS : STEPS.filter(s => s.id !== 'push');
  const afterEmail: Step = showPush ? 'push' : 'indexer';
  const needsJackett = usesPutio && indexer !== 'jackett';
  /** What stays off, shown on the finish screen: skipped steps, plus Jackett when put.io has nothing to search with. */
  const notSet: Array<{ key: string; label: string; consequence: string }> = [
    ...skipped.map(item => ({ key: item, label: SKIPPED_LABELS[item], consequence: REMINDER_CONSEQUENCES[item] })),
    ...(needsJackett ? [{ key: 'jackett', label: 'Jackett', consequence: "put.io can't find downloads until Jackett is set up in Settings › Downloads › Indexer." }] : []),
  ];

  const selectedServer = servers?.find(s => s.machineIdentifier === serverId) ?? null;
  const stepIndex = steps.findIndex(s => s.id === step);
  const go = (next: Step) => { setError(null); setStep(next); };

  const saveServer = () => run(async () => {
    const result = await setupRequest<{ name: string; uri: string }>('/server', { machineIdentifier: serverId, uri });
    setSavedServer(`${result.name} (${result.uri})`);
    setState(s => (s ? { ...s, plexConfigured: true } : s));
    go('tmdb');
  });

  const saveTmdb = () => run(async () => {
    await setupRequest('/tmdb', { apiKey: tmdbKey });
    setState(s => (s ? { ...s, tmdbConfigured: true } : s));
    go('appUrl');
  });

  const markDone = (item: SkippableStep) => setSkipped(list => list.filter(i => i !== item));

  const saveAppUrl = () => run(async () => {
    const result = await setupRequest<{ appUrl: string }>('/app-url', { appUrl: appUrlValue });
    setAppUrlValue(result.appUrl);
    markDone('appUrl');
    go('email');
  });

  /** Skip an optional step: the server remembers it and Settings shows a dot until it's set up. */
  const skip = (item: SkippableStep, next: Step) => run(async () => {
    await setupRequest('/skip', { step: item });
    setSkipped(list => (list.includes(item) ? list : [...list, item]));
    go(next);
  });

  const finish = () => run(async () => {
    await setupRequest('/complete', {});
    onComplete();
  });

  return (
    <div className="min-h-screen brand-backdrop text-white flex items-start sm:items-center justify-center px-4 py-10">
      <div className="w-full max-w-4xl">
        <div className="mb-6">
          <h1 className="text-2xl font-bold">Set up your request server</h1>
          <p className="text-gray-400 mt-1">
            {ownerName ? `Signed in as ${ownerName}, the owner. ` : ''}
            A few steps and your friends can start requesting.
          </p>
        </div>

        <ol className="flex gap-1 sm:gap-2 mb-6 text-xs" aria-label="Setup steps">
          {steps.map((s, i) => (
            <li
              key={s.id}
              aria-current={s.id === step ? 'step' : undefined}
              className={`flex-1 border-t-2 pt-2 ${i <= stepIndex ? 'border-plex-orange text-white' : 'border-gray-700 text-gray-500'}`}
            >
              <span className="sr-only sm:not-sr-only">{s.label}</span>
            </li>
          ))}
        </ol>
        {/* Eight labels don't fit a phone; it gets the bars plus one line. */}
        <p aria-hidden="true" className="sm:hidden -mt-4 mb-6 text-xs text-gray-400">
          Step {stepIndex + 1} of {steps.length}: <span className="text-white">{steps[stepIndex]?.label}</span>
        </p>

        <div className="bg-plex-gray/40 border border-gray-700 rounded-xl p-5 sm:p-8 space-y-4">
          {step === 'plex' && (
            <>
              <h2 className="text-lg font-semibold">Choose your Plex server</h2>
              <p className="text-sm text-gray-400">
                These are the servers on your Plex account. Pick the address this server can reach;
                local is usually right when both run at home.
              </p>
              {servers === null && busy && <p className="text-sm text-gray-400">Asking plex.tv for your servers…</p>}
              {servers !== null && servers.length === 0 && (
                <p className="text-sm text-gray-300">
                  No servers you own were found on this Plex account. Make sure Plex Media Server is
                  signed in to the same account, then try again.
                </p>
              )}
              {servers !== null && servers.length > 0 && (
                <div className="space-y-3">
                  <label className="block text-sm">
                    <span className="text-gray-300">Server</span>
                    <select
                      className="mt-1 w-full rounded-lg bg-plex-black border border-gray-600 px-3 py-2"
                      value={serverId}
                      onChange={e => {
                        setServerId(e.target.value);
                        const next = servers.find(s => s.machineIdentifier === e.target.value);
                        setUri(next?.connections[0]?.uri ?? '');
                      }}
                    >
                      {servers.map(s => <option key={s.machineIdentifier} value={s.machineIdentifier}>{s.name}</option>)}
                    </select>
                  </label>
                  <fieldset className="space-y-2">
                    <legend className="text-sm text-gray-300">Address</legend>
                    {selectedServer?.connections.map(c => (
                      <label key={c.uri} className="flex items-start gap-2 text-sm cursor-pointer">
                        <input
                          type="radio"
                          name="plex-uri"
                          className="mt-1"
                          checked={uri === c.uri}
                          onChange={() => setUri(c.uri)}
                        />
                        <span title={c.uri}>
                          <span className="block break-all font-medium tabular-nums">{plexAddress(c.uri).display}</span>
                          <span className="text-gray-500">
                            {connectionLabel(c)}
                            {plexAddress(c.uri).secure ? ' · Secure' : ''}
                          </span>
                        </span>
                      </label>
                    ))}
                    {selectedServer?.connections.some(c => plexAddress(c.uri).plexDirect) && (
                      <p className="text-xs text-gray-500 pt-1">
                        Secure addresses connect through Plex&apos;s plex.direct name for this IP, so HTTPS works
                        with no setup. Hover an address to see it in full.
                      </p>
                    )}
                  </fieldset>
                </div>
              )}
              <div className="flex gap-3 justify-end">
                <Button variant="secondary" onClick={() => void loadServers()} disabled={busy}>Refresh</Button>
                {state?.plexConfigured && (
                  <Button variant="ghost" onClick={() => go('tmdb')} disabled={busy}>Keep current server</Button>
                )}
                <Button onClick={() => void saveServer()} disabled={busy || !serverId || !uri}>
                  {busy ? 'Checking…' : 'Use this server'}
                </Button>
              </div>
            </>
          )}

          {step === 'tmdb' && (
            <>
              <h2 className="text-lg font-semibold">Connect TMDB</h2>
              <p className="text-sm text-gray-400">
                Movie and show details come from The Movie Database. Create a free account, then copy
                the <strong>API Key</strong> from{' '}
                <a className="text-plex-orange underline" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">
                  themoviedb.org/settings/api
                </a>.
              </p>
              {savedServer && <p className="text-xs text-gray-500">Plex server saved: {savedServer}</p>}
              <Input
                type="password"
                autoComplete="off"
                placeholder="TMDB API key"
                value={tmdbKey}
                onChange={e => setTmdbKey(e.target.value)}
              />
              <div className="flex gap-3 justify-between">
                <Button variant="ghost" onClick={() => go('plex')} disabled={busy}>Back</Button>
                <div className="flex gap-3">
                  {state?.tmdbConfigured && (
                    <Button variant="ghost" onClick={() => go('appUrl')} disabled={busy}>Keep current key</Button>
                  )}
                  <Button onClick={() => void saveTmdb()} disabled={busy || !tmdbKey.trim()}>
                    {busy ? 'Checking…' : 'Save key'}
                  </Button>
                </div>
              </div>
            </>
          )}

          {step === 'appUrl' && (
            <>
              <h2 className="text-lg font-semibold">Public address</h2>
              <p className="text-sm text-gray-400">
                The address your users open. It goes into email and notification links.
              </p>
              <Input value={appUrlValue} onChange={e => setAppUrlValue(e.target.value)} placeholder="https://requests.example.com" />
              <div className="flex gap-3 justify-between">
                <Button variant="ghost" onClick={() => go('tmdb')} disabled={busy}>Back</Button>
                <div className="flex gap-3">
                  <Button variant="ghost" onClick={() => void skip('appUrl', 'email')} disabled={busy}>Skip</Button>
                  <Button onClick={() => void saveAppUrl()} disabled={busy || !appUrlValue.trim()}>Save address</Button>
                </div>
              </div>
            </>
          )}

          {step === 'email' && (
            <EmailStep
              busy={busy}
              onBack={() => go('appUrl')}
              onDone={summary => { setEmailSummary(summary); markDone('email'); go(afterEmail); }}
              onSkip={() => void skip('email', afterEmail)}
            />
          )}

          {step === 'push' && (
            <PushStep
              initiallyEnabled={pushRelay?.enabled ?? false}
              onBack={() => go('email')}
              onDone={(summary, enabled) => { setPushSummary(summary); setPushRelay({ available: true, enabled }); go('indexer'); }}
            />
          )}

          {step === 'indexer' && (
            <IndexerStep
              initial={indexer}
              onBack={() => go(showPush ? 'push' : 'email')}
              onDone={(summary, choice) => { setIndexerSummary(summary); setIndexer(choice); go('downloads'); }}
              onSkip={() => { setIndexerSummary(null); go('downloads'); }}
            />
          )}

          {step === 'downloads' && (
            <DownloadsStep
              indexer={indexer}
              onBack={() => go('indexer')}
              onDone={(summary, putio) => { setDownloadsSummary(summary); setUsesPutio(putio); markDone('downloads'); go('integrations'); }}
              onSkip={() => { setUsesPutio(false); void skip('downloads', 'integrations'); }}
            />
          )}

          {step === 'integrations' && (
            <IntegrationsStep
              onBack={() => go('downloads')}
              onDone={enabled => { setExtras(enabled); markDone('integrations'); go('finish'); }}
              onSkip={() => void skip('integrations', 'finish')}
            />
          )}

          {step === 'finish' && (
            <>
              <h2 className="text-lg font-semibold">All set</h2>
              <ul className="text-sm text-gray-300 space-y-1">
                <li>{state?.plexConfigured ? '✓' : '✗'} Plex server</li>
                <li>{state?.tmdbConfigured ? '✓' : '✗'} TMDB key</li>
                {!skipped.includes('appUrl') && <li>✓ Address: {appUrlValue}</li>}
                {emailSummary && <li>✓ Email: {emailSummary}</li>}
                {pushSummary && <li>✓ {pushSummary}</li>}
                {indexerSummary && <li>✓ Indexers: {indexerSummary}</li>}
                {downloadsSummary && <li>✓ Downloads: {downloadsSummary}</li>}
                {extras.length > 0 && <li>✓ Extras: {extras.join(', ')}</li>}
              </ul>
              {notSet.length > 0 && (
                <>
                  <ul className="text-sm space-y-2" aria-label="Skipped for now">
                    {notSet.map(item => (
                      <li key={item.key} className="flex gap-2">
                        <span aria-hidden="true" className="text-gray-500">○</span>
                        <span>
                          <span className="text-gray-300">{item.label}: <span className="text-gray-400">Not set</span></span>
                          <span className="block text-xs text-gray-400">{item.consequence}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-sm text-gray-300">
                    Home and Settings will list {notSet.length > 1 ? 'these' : 'this'} until{' '}
                    {notSet.length > 1 ? 'they are' : 'it is'} set up.
                  </p>
                </>
              )}
              <p className="text-sm text-gray-400">
                Anyone you share your Plex server with can now sign in with Plex. Everything here can be
                changed later in Settings.
              </p>
              <div className="flex gap-3 justify-between">
                <Button variant="ghost" onClick={() => go('integrations')} disabled={busy}>Back</Button>
                <Button onClick={() => void finish()} disabled={busy || !state?.plexConfigured || !state?.tmdbConfigured}>
                  {busy ? 'Finishing…' : 'Finish setup'}
                </Button>
              </div>
            </>
          )}

          {error && (
            <div role="alert" className="bg-red-900/50 border border-red-600 rounded-lg p-3 text-sm text-red-200">
              {error}
            </div>
          )}
        </div>

        <div className="mt-4 text-right">
          <button type="button" onClick={onSignOut} className="text-sm text-gray-500 hover:text-plex-orange">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
};

SetupWizard.displayName = 'SetupWizard';

export default SetupWizard;
