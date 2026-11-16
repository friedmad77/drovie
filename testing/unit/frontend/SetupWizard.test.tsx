import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SetupWizard } from '../../../src/features/setup/components/SetupWizard';
import { IntegrationsStep } from '../../../src/features/setup/components/IntegrationsStep';
import { EmailStep } from '../../../src/features/setup/components/EmailStep';
import { DownloadsStep } from '../../../src/features/setup/components/DownloadsStep';
import { PushStep } from '../../../src/features/setup/components/PushStep';
import { IndexerStep } from '../../../src/features/setup/components/IndexerStep';

const settingsApi = vi.hoisted(() => ({
  getSettings: vi.fn(async () => [] as unknown[]),
  updateSettings: vi.fn(),
  testArr: vi.fn(),
  testPutio: vi.fn(),
}));
vi.mock('../../../src/shared/utils/apiClient', () => ({ default: settingsApi }));

/**
 * First-run setup wizard (PLX-212): walks the owner through server, TMDB,
 * address, email, optional integrations and finish, sending each step to
 * /api/setup with the session token, and shows the server's own error text
 * when a step is refused. Address, email and extras can be skipped, which the
 * server records as a reminder for Settings.
 */

type Handler = (body: unknown) => { status?: number; body: unknown };

function mockApi(routes: Record<string, Handler>) {
  const calls: Array<{ path: string; method: string; body: unknown; auth?: string }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace('/api/setup', '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body, auth: (init?.headers as Record<string, string>)?.Authorization });
    const handler = routes[`${method} ${path}`];
    if (!handler) throw new Error(`unexpected ${method} ${path}`);
    const { status = 200, body: payload } = handler(body);
    return { ok: status < 400, status, json: async () => payload } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

const servers = [{
  name: 'Basement',
  machineIdentifier: 'machine-1',
  connections: [
    { uri: 'http://192.168.1.10:32400', local: true, relay: false },
    { uri: 'https://relay.plex.direct:8443', local: false, relay: true },
  ],
}];

const noEmail = {
  provider: 'smtp', configured: false,
  smtp: { host: null, port: 587, secure: false, username: null, passwordSet: false, fromAddress: null, fromName: null },
  resend: { fromEmail: null, fromName: null, apiKeySet: false },
};

const integrations = {
  omdb: false, fanart: false, trakt: false, anthropic: false,
  putio: { enabled: false, tokenConfigured: false },
  jackett: { url: null, apiKeyConfigured: false },
  plexSync: { enabled: true, intervalMinutes: 60 },
};

describe('SetupWizard', () => {
  beforeEach(() => {
    // The global test setup replaces localStorage with bare vi.fn()s.
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'authToken' ? 'session-jwt' : null) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('walks the owner through every step and completes setup', async () => {
    const onComplete = vi.fn();
    const calls = mockApi({
      'GET /state': () => ({ body: { plexConfigured: false, tmdbConfigured: false, appUrl: null } }),
      'GET /servers': () => ({ body: { servers } }),
      'POST /server': () => ({ body: { name: 'Basement', uri: 'https://relay.plex.direct:8443' } }),
      'POST /tmdb': () => ({ body: { ok: true } }),
      'POST /app-url': (b) => ({ body: { appUrl: (b as { appUrl: string }).appUrl } }),
      'GET /email': () => ({ body: noEmail }),
      'POST /skip': () => ({ body: { ok: true } }),
      'GET /integrations': () => ({ body: integrations }),
      'POST /complete': () => ({ body: { completed: true } }),
    });

    render(<SetupWizard ownerName="Dave" onComplete={onComplete} onSignOut={vi.fn()} />);

    await screen.findByText('192.168.1.10:32400');
    fireEvent.click(screen.getByText('relay.plex.direct:8443'));
    fireEvent.click(screen.getByRole('button', { name: 'Use this server' }));

    const keyInput = await screen.findByPlaceholderText('TMDB API key');
    fireEvent.change(keyInput, { target: { value: 'abc123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    const urlInput = await screen.findByPlaceholderText('https://requests.example.com');
    fireEvent.change(urlInput, { target: { value: 'https://requests.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }));

    await screen.findByLabelText('SMTP server');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByText('Indexers (optional)');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await screen.findByText('Downloads (optional)');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await screen.findByText('Plex library sync');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(calls.find(c => c.path === '/server')?.body).toEqual({ machineIdentifier: 'machine-1', uri: 'https://relay.plex.direct:8443' });
    expect(calls.find(c => c.path === '/tmdb')?.body).toEqual({ apiKey: 'abc123' });
    expect(calls.find(c => c.path === '/app-url')?.body).toEqual({ appUrl: 'https://requests.example.com' });
    expect(calls.filter(c => c.path === '/skip').map(c => c.body)).toEqual([{ step: 'email' }, { step: 'downloads' }, { step: 'integrations' }]);
    expect(calls.every(c => c.auth === 'Bearer session-jwt')).toBe(true);
  });

  it('skips the address and says a reminder will show in Settings', async () => {
    const calls = mockApi({
      'GET /state': () => ({ body: { plexConfigured: true, tmdbConfigured: true, appUrl: null } }),
      'GET /servers': () => ({ body: { servers } }),
      'POST /skip': () => ({ body: { ok: true } }),
      'GET /email': () => ({ body: noEmail }),
      'GET /integrations': () => ({ body: integrations }),
    });

    render(<SetupWizard onComplete={vi.fn()} onSignOut={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Keep current server' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep current key' }));
    await screen.findByPlaceholderText('https://requests.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByLabelText('SMTP server');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByText('Indexers (optional)');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await screen.findByText('Downloads (optional)');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await screen.findByText('Plex library sync');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    const skippedList = await screen.findByRole('list', { name: 'Skipped for now' });
    expect(skippedList.textContent).toMatch(/Public address: Not set.*Email: Not set.*Downloads: Not set.*Extras: Not set/);
    expect(screen.getByText('Requests are kept, but nothing downloads.')).toBeInTheDocument();
    expect(screen.queryByText(/Address:/)).not.toBeInTheDocument();
    expect(calls.some(c => c.path === '/app-url')).toBe(false);
  });

  it("shows the server's error and stays on the step when a key is refused", async () => {
    mockApi({
      'GET /state': () => ({ body: { plexConfigured: true, tmdbConfigured: false, appUrl: null } }),
      'GET /servers': () => ({ body: { servers } }),
      'POST /tmdb': () => ({ status: 400, body: { error: 'TMDB rejected that key.' } }),
    });

    render(<SetupWizard onComplete={vi.fn()} onSignOut={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Keep current server' }));
    fireEvent.change(await screen.findByPlaceholderText('TMDB API key'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('TMDB rejected that key.');
    expect(screen.getByPlaceholderText('TMDB API key')).toBeInTheDocument();
  });

  it('explains when the account owns no servers', async () => {
    mockApi({
      'GET /state': () => ({ body: { plexConfigured: false, tmdbConfigured: false, appUrl: null } }),
      'GET /servers': () => ({ body: { servers: [] } }),
    });

    render(<SetupWizard onComplete={vi.fn()} onSignOut={vi.fn()} />);

    expect(await screen.findByText(/No servers you own were found/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use this server' })).toBeDisabled();
  });

  it('lists Jackett as not set when put.io is picked without it', async () => {
    mockApi({
      'GET /state': () => ({ body: { plexConfigured: true, tmdbConfigured: true, appUrl: 'https://r.example.com' } }),
      'GET /servers': () => ({ body: { servers } }),
      'POST /skip': () => ({ body: { ok: true } }),
      'GET /email': () => ({ body: noEmail }),
      'GET /integrations': () => ({ body: integrations }),
    });
    settingsApi.updateSettings.mockResolvedValue([]);

    render(<SetupWizard onComplete={vi.fn()} onSignOut={vi.fn()} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Keep current server' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep current key' }));
    await screen.findByPlaceholderText('https://requests.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByLabelText('SMTP server');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByText('Indexers (optional)');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(await screen.findByLabelText('put.io'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await screen.findByText('Plex library sync');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    const notSet = await screen.findByRole('list', { name: 'Skipped for now' });
    expect(notSet.textContent).toMatch(/Jackett: Not set/);
    expect(screen.getByText(/put.io can't find downloads until Jackett is set up/)).toBeInTheDocument();
  });

  describe('integrations step', () => {
    const renderStep = (routes: Record<string, Handler>) => {
      const calls = mockApi(routes);
      const onDone = vi.fn();
      const onSkip = vi.fn();
      render(<IntegrationsStep onBack={vi.fn()} onDone={onDone} onSkip={onSkip} />);
      return { calls, onDone, onSkip };
    };

    it('explains each integration and only asks for keys once one is ticked', async () => {
      renderStep({ 'GET /integrations': () => ({ body: integrations }) });

      expect(await screen.findByText(/Rotten Tomatoes scores/)).toBeInTheDocument();
      // Jackett moved to the Indexers step (PLX-354).
      expect(screen.queryByLabelText('Use Jackett')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('OMDb API key')).not.toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Use OMDb'));

      expect(screen.getByLabelText('OMDb API key')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
    });

    it('turns the Plex webhook on and shows the URL to paste into Plex once (PLX-343)', async () => {
      const url = 'https://drovie.example/api/webhooks/plex-event?api_key=secret';
      const { calls, onDone } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /plex-webhook': () => ({ body: { enabled: false, keyConfigured: false } }),
        'POST /plex-webhook': () => ({ body: { enabled: true, keyConfigured: true, url } }),
        'POST /integrations': () => ({ body: integrations }),
      });

      expect(await screen.findByText(/Needs Plex Pass/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Turn on and show the URL' }));

      expect(await screen.findByLabelText('Plex webhook URL')).toHaveTextContent(url);
      expect(calls.find(c => c.path === '/plex-webhook' && c.method === 'POST')?.body)
        .toEqual({ fallbackAppUrl: window.location.origin });

      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith(['Plex webhook']));
    });

    it('turns the Plex webhook off and says to remove it in Plex too', async () => {
      const { calls } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /plex-webhook': () => ({ body: { enabled: true, keyConfigured: true } }),
        'DELETE /plex-webhook': () => ({ body: { enabled: false, keyConfigured: false } }),
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));

      expect(await screen.findByText(/Remove the Drovie webhook in Plex/)).toBeInTheDocument();
      expect(calls.some(c => c.path === '/plex-webhook' && c.method === 'DELETE')).toBe(true);
      expect(screen.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Turn on and show the URL' })).toBeInTheDocument();
    });

    it('shows the server\'s reason when the webhook cannot be turned on', async () => {
      renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /plex-webhook': () => ({ body: { enabled: false, keyConfigured: false } }),
        'POST /plex-webhook': () => ({ status: 400, body: { error: 'Set Drovie\'s address first' } }),
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Turn on and show the URL' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Set Drovie\'s address first');
    });

    it('sends only the ticked integrations and the sync schedule', async () => {
      const { calls, onDone } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'POST /integrations': () => ({ body: { ...integrations, omdb: true, plexSync: { enabled: true, intervalMinutes: 30 } } }),
      });

      fireEvent.click(await screen.findByLabelText('Use OMDb'));
      fireEvent.change(screen.getByLabelText('OMDb API key'), { target: { value: 'omdb-key' } });
      fireEvent.click(screen.getByLabelText('Use Fanart.tv'));
      fireEvent.click(screen.getByLabelText('Use Fanart.tv'));
      fireEvent.change(screen.getByLabelText('Minutes between syncs'), { target: { value: '30' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith(['OMDb']));
      expect(calls.find(c => c.method === 'POST')?.body).toEqual({
        omdbApiKey: 'omdb-key', plexSyncEnabled: true, plexSyncIntervalMinutes: 30,
      });
    });

    it('keeps a saved key when its field is left blank, and no longer offers put.io', async () => {
      const saved = { ...integrations, omdb: true };
      const { calls } = renderStep({
        'GET /integrations': () => ({ body: saved }),
        'POST /integrations': () => ({ body: saved }),
      });

      expect(await screen.findByLabelText('Use OMDb')).toBeChecked();
      expect(screen.queryByLabelText('Use put.io downloads')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true));
      expect(calls.find(c => c.method === 'POST')?.body).toEqual({
        plexSyncEnabled: true, plexSyncIntervalMinutes: 60,
      });
    });

    it('skips without saving anything', async () => {
      const { calls, onDone, onSkip } = renderStep({ 'GET /integrations': () => ({ body: integrations }) });

      await screen.findByText('Plex library sync');
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

      expect(onSkip).toHaveBeenCalledTimes(1);
      expect(onDone).not.toHaveBeenCalled();
      expect(calls.some(c => c.method === 'POST')).toBe(false);
    });

    const storageOff = {
      enabled: false, moviesPath: '/media/Movies', tvPath: '/media/TV', capacityGb: null, detectedCapacityGb: null,
      checks: [
        { library: 'movies', path: '/media/Movies', ok: false, problem: "/media/Movies doesn't exist in the container." },
        { library: 'tv', path: '/media/TV', ok: false, problem: "/media/TV doesn't exist in the container." },
      ],
    };

    it('explains the media mount, checks the folders, and turns storage monitoring on', async () => {
      const okChecks = [
        { library: 'movies', path: '/data/Movies', ok: true, problem: null },
        { library: 'tv', path: '/data/TV', ok: true, problem: null },
      ];
      const { calls, onDone } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /storage': () => ({ body: storageOff }),
        'POST /storage/check': () => ({ body: { checks: okChecks } }),
        'POST /storage': () => ({ body: { ...storageOff, enabled: true, moviesPath: '/data/Movies', tvPath: '/data/TV', checks: okChecks } }),
        'POST /integrations': () => ({ body: integrations }),
      });

      fireEvent.click(await screen.findByLabelText('Monitor NAS storage'));
      expect(screen.getByText("/media/TV doesn't exist in the container.")).toBeInTheDocument();
      expect(screen.getAllByText(/\/path\/to\/media:\/media:ro/).length).toBeGreaterThan(0);

      fireEvent.change(screen.getByLabelText('Movies folder'), { target: { value: '/data/Movies' } });
      fireEvent.change(screen.getByLabelText('TV folder'), { target: { value: '/data/TV' } });
      fireEvent.change(screen.getByLabelText('Drive size in GB'), { target: { value: '8000' } });
      fireEvent.click(screen.getByRole('button', { name: 'Check folders' }));
      expect(await screen.findByText('Found /data/Movies')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith(['NAS storage monitoring']));
      expect(calls.find(c => c.method === 'POST' && c.path === '/storage')?.body).toEqual({
        enabled: true, moviesPath: '/data/Movies', tvPath: '/data/TV', capacityGb: 8000,
      });
    });

    it('leaves storage alone when it was off and stays off', async () => {
      const { calls, onDone } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /storage': () => ({ body: storageOff }),
        'POST /integrations': () => ({ body: integrations }),
      });

      await screen.findByLabelText('Monitor NAS storage');
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith([]));
      expect(calls.some(c => c.path === '/storage' && c.method === 'POST')).toBe(false);
    });

    it("shows the server's error when a folder is missing", async () => {
      const { onDone } = renderStep({
        'GET /integrations': () => ({ body: integrations }),
        'GET /storage': () => ({ body: storageOff }),
        'POST /storage': () => ({ status: 400, body: { error: "/media/TV doesn't exist in the container. Mount your media folder." } }),
      });

      fireEvent.click(await screen.findByLabelText('Monitor NAS storage'));
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/Mount your media folder/);
      expect(onDone).not.toHaveBeenCalled();
    });

    it('blocks a sync interval under 15 minutes', async () => {
      renderStep({ 'GET /integrations': () => ({ body: integrations }) });

      fireEvent.change(await screen.findByLabelText('Minutes between syncs'), { target: { value: '5' } });

      expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
    });
  });

  describe('indexer step', () => {
    const renderIndexer = (routes: Record<string, Handler>, initial: 'arr' | 'jackett' | null = null) => {
      const calls = mockApi(routes);
      const onDone = vi.fn();
      const onSkip = vi.fn();
      render(<IndexerStep initial={initial} onBack={vi.fn()} onDone={onDone} onSkip={onSkip} />);
      return { calls, onDone, onSkip };
    };
    const bundledRoute = (found: Record<string, unknown>) => () => ({ body: { url: 'http://jackett:9117', uiPort: 9117, ...found } });

    it('offers Radarr and Sonarr, Prowlarr as coming soon, and Jackett', async () => {
      const { calls, onDone } = renderIndexer({ 'GET /integrations': () => ({ body: integrations }) });

      expect(await screen.findByLabelText('Prowlarr')).toBeDisabled();
      expect(screen.getByText('Coming soon')).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText('Radarr and Sonarr'));
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Radarr and Sonarr', 'arr'));
      expect(calls.some(c => c.method === 'POST')).toBe(false);
    });

    it('fills in the bundled Jackett and lets the server supply its key', async () => {
      const { calls, onDone } = renderIndexer({
        'GET /integrations': () => ({ body: integrations }),
        'GET /jackett/bundled': bundledRoute({ found: true, apiKeyFound: true, indexerCount: 0 }),
        'POST /integrations': () => ({ body: { ...integrations, jackett: { url: 'http://jackett:9117', apiKeyConfigured: true } } }),
      });

      fireEvent.click(await screen.findByLabelText('Jackett'));
      expect(await screen.findByText('Bundled Jackett found')).toBeInTheDocument();
      expect(screen.getByLabelText('Use the bundled Jackett')).toBeChecked();
      expect(screen.queryByLabelText('Jackett API key')).not.toBeInTheDocument();
      expect(screen.getByText(/no indexers yet/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Jackett', 'jackett'));
      expect(calls.find(c => c.method === 'POST')?.body).toEqual({ useBundledJackett: true });
    });

    it('asks for an address and key when there is no bundled Jackett, and says how to start one', async () => {
      const { calls, onDone } = renderIndexer({
        'GET /integrations': () => ({ body: integrations }),
        'GET /jackett/bundled': bundledRoute({ found: false, apiKeyFound: false, indexerCount: null }),
        'POST /integrations': () => ({ body: { ...integrations, jackett: { url: 'http://10.0.0.5:9117', apiKeyConfigured: true } } }),
      });

      fireEvent.click(await screen.findByLabelText('Jackett'));
      expect(await screen.findByText('docker compose --profile jackett up -d')).toBeInTheDocument();
      const save = screen.getByRole('button', { name: 'Save and continue' });
      expect(save).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Jackett address'), { target: { value: 'http://10.0.0.5:9117' } });
      fireEvent.change(screen.getByLabelText('Jackett API key'), { target: { value: 'k' } });
      fireEvent.click(save);

      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Jackett', 'jackett'));
      expect(calls.find(c => c.method === 'POST')?.body).toEqual({ jackettUrl: 'http://10.0.0.5:9117', jackettApiKey: 'k' });
    });

    it('asks for the key when the bundled Jackett is running but its key cannot be read', async () => {
      renderIndexer({
        'GET /integrations': () => ({ body: integrations }),
        'GET /jackett/bundled': bundledRoute({ found: true, apiKeyFound: false, indexerCount: null }),
      });

      fireEvent.click(await screen.findByLabelText('Jackett'));

      expect(await screen.findByText(/API key could not be read/)).toBeInTheDocument();
      expect(screen.getByLabelText('Jackett API key')).toBeInTheDocument();
      expect(screen.queryByLabelText('Use the bundled Jackett')).not.toBeInTheDocument();
    });

    it('preselects an already configured Jackett and leaves a different one alone', async () => {
      const own = { ...integrations, jackett: { url: 'http://10.0.0.5:9117', apiKeyConfigured: true } };
      renderIndexer({
        'GET /integrations': () => ({ body: own }),
        'GET /jackett/bundled': bundledRoute({ found: true, apiKeyFound: true, indexerCount: 3 }),
      });

      expect(await screen.findByText('Bundled Jackett found')).toBeInTheDocument();
      expect(screen.getByLabelText('Jackett')).toBeChecked();
      expect(screen.getByLabelText('Use the bundled Jackett')).not.toBeChecked();
      expect(screen.getByLabelText('Jackett API key')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save and continue' })).toBeEnabled();
    });
  });

  describe('downloads step', () => {
    const setting = (key: string, value: string, category = 'download_providers') =>
      ({ id: 0, key, value, description: null, category, is_sensitive: false });
    const base = [
      setting('download_provider_movies', 'none'),
      setting('download_provider_tv', 'none'),
      setting('radarr_url', '', 'radarr_config'),
      setting('radarr_api_key', '', 'radarr_config'),
      setting('sonarr_url', '', 'sonarr_config'),
      setting('sonarr_api_key', '', 'sonarr_config'),
      setting('putio_oauth_token', '', 'putio_config'),
    ];

    beforeEach(() => {
      settingsApi.getSettings.mockReset().mockResolvedValue(base);
      settingsApi.updateSettings.mockReset().mockResolvedValue([]);
    });

    it('picks Radarr and Sonarr, shows their cards, and saves the choice', async () => {
      const onDone = vi.fn();
      render(<DownloadsStep onBack={vi.fn()} onDone={onDone} onSkip={vi.fn()} />);

      const save = await screen.findByRole('button', { name: 'Save and continue' });
      expect(save).toBeDisabled();
      fireEvent.click(screen.getByLabelText('Radarr and Sonarr'));

      expect(screen.getByTestId('download-client-radarr')).toBeInTheDocument();
      expect(screen.getByTestId('download-client-sonarr')).toBeInTheDocument();
      expect(screen.queryByTestId('download-client-putio')).not.toBeInTheDocument();
      expect(screen.getByText(/Release rules \(Settings › Downloads\)/)).toBeInTheDocument();

      fireEvent.click(save);
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Movies: Radarr, TV: Sonarr', false));
      expect(settingsApi.updateSettings).toHaveBeenCalledWith([
        { key: 'download_provider_movies', value: 'radarr' },
        { key: 'download_provider_tv', value: 'sonarr' },
      ]);
    });

    it('shows the put.io card and the Jackett reminder for put.io', async () => {
      render(<DownloadsStep onBack={vi.fn()} onDone={vi.fn()} onSkip={vi.fn()} />);

      fireEvent.click(await screen.findByLabelText('put.io'));

      expect(screen.getByTestId('download-client-putio')).toBeInTheDocument();
      expect(screen.queryByTestId('download-client-radarr')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(/isn.t set up yet/);
    });

    it('locks Downloads to put.io when Jackett is the indexer', async () => {
      const onDone = vi.fn();
      render(<DownloadsStep indexer="jackett" onBack={vi.fn()} onDone={onDone} onSkip={vi.fn()} />);

      expect(await screen.findByLabelText('put.io')).toBeChecked();
      expect(screen.getByLabelText('Radarr and Sonarr')).toBeDisabled();
      expect(screen.getByText(/search with their own indexers, not Jackett/)).toBeInTheDocument();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Movies: put.io, TV: put.io', true));
    });

    it('preselects Radarr and Sonarr when they are the indexer', async () => {
      render(<DownloadsStep indexer="arr" onBack={vi.fn()} onDone={vi.fn()} onSkip={vi.fn()} />);
      expect(await screen.findByLabelText('Radarr and Sonarr')).toBeChecked();
    });

    it('links to Radarr, Sonarr, Jackett and Drovie Downloader', async () => {
      render(<DownloadsStep onBack={vi.fn()} onDone={vi.fn()} onSkip={vi.fn()} />);
      await screen.findByLabelText('put.io');

      const hrefs = screen.getAllByRole('link').map(a => a.getAttribute('href'));
      expect(hrefs).toEqual(expect.arrayContaining([
        'https://radarr.video',
        'https://sonarr.tv',
        'https://github.com/Jackett/Jackett',
        'https://github.com/friedmad77/drovie-downloader',
      ]));
      // A link inside a choice card opens the page without picking that card.
      fireEvent.click(screen.getAllByRole('link', { name: 'Radarr' })[0]);
      expect(screen.getByLabelText('Radarr and Sonarr')).not.toBeChecked();
    });

    it('lets each media type use a different client', async () => {
      const onDone = vi.fn();
      render(<DownloadsStep onBack={vi.fn()} onDone={onDone} onSkip={vi.fn()} />);

      fireEvent.click(await screen.findByLabelText('Radarr and Sonarr'));
      fireEvent.change(screen.getByLabelText('TV'), { target: { value: 'putio' } });

      expect(screen.getByTestId('download-client-radarr')).toBeInTheDocument();
      expect(screen.queryByTestId('download-client-sonarr')).not.toBeInTheDocument();
      expect(screen.getByTestId('download-client-putio')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('Movies: Radarr, TV: put.io', true));
    });

    it('"Not now" saves nothing', async () => {
      const onSkip = vi.fn();
      render(<DownloadsStep onBack={vi.fn()} onDone={vi.fn()} onSkip={onSkip} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
      expect(onSkip).toHaveBeenCalledTimes(1);
      expect(settingsApi.updateSettings).not.toHaveBeenCalled();
    });
  });

  describe('email step', () => {
    const renderEmail = (routes: Record<string, Handler>) => {
      const calls = mockApi(routes);
      const onDone = vi.fn();
      const onSkip = vi.fn();
      render(<EmailStep onBack={vi.fn()} onDone={onDone} onSkip={onSkip} />);
      return { calls, onDone, onSkip };
    };

    it('saves SMTP settings, tests the connection, and moves on', async () => {
      const { calls, onDone } = renderEmail({
        'GET /email': () => ({ body: noEmail }),
        'POST /email': () => ({ body: { ...noEmail, configured: true, smtp: { ...noEmail.smtp, host: 'smtp.example.com', passwordSet: true } } }),
        'POST /email/test': () => ({ body: { success: true, message: 'Connected' } }),
      });

      fireEvent.change(await screen.findByLabelText('SMTP server'), { target: { value: 'smtp.example.com' } });
      fireEvent.change(screen.getByLabelText('SMTP port'), { target: { value: '465' } });
      fireEvent.change(screen.getByLabelText('SMTP username'), { target: { value: 'me' } });
      fireEvent.change(screen.getByLabelText('SMTP password'), { target: { value: 'secret' } });
      fireEvent.change(screen.getByLabelText('From address'), { target: { value: 'requests@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and test' }));

      await waitFor(() => expect(onDone).toHaveBeenCalledWith('SMTP (smtp.example.com)'));
      expect(calls.find(c => c.path === '/email' && c.method === 'POST')?.body).toEqual({
        provider: 'smtp', smtpHost: 'smtp.example.com', smtpPort: 465, smtpSecure: true,
        smtpUsername: 'me', smtpPassword: 'secret', fromAddress: 'requests@example.com', fromName: '',
      });
      expect(calls.some(c => c.path === '/email/test')).toBe(true);
    });

    it('sends Resend settings when Resend is chosen', async () => {
      const { calls } = renderEmail({
        'GET /email': () => ({ body: noEmail }),
        'POST /email': () => ({ body: { ...noEmail, provider: 'resend', configured: true } }),
        'POST /email/test': () => ({ body: { success: true, message: 'ok' } }),
      });

      fireEvent.click(await screen.findByLabelText('Resend'));
      fireEvent.change(screen.getByLabelText('Resend API key'), { target: { value: 're_123' } });
      fireEvent.change(screen.getByLabelText('Resend from address'), { target: { value: 'hi@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and test' }));

      await waitFor(() => expect(calls.some(c => c.path === '/email/test')).toBe(true));
      expect(calls.find(c => c.path === '/email' && c.method === 'POST')?.body).toEqual({
        provider: 'resend', resendApiKey: 're_123', resendFromEmail: 'hi@example.com', resendFromName: '',
      });
    });

    it('stays on the step when the connection test fails, and lets the owner continue anyway', async () => {
      const { onDone } = renderEmail({
        'GET /email': () => ({ body: noEmail }),
        'POST /email': () => ({ body: { ...noEmail, configured: true, smtp: { ...noEmail.smtp, host: 'smtp.example.com' } } }),
        'POST /email/test': () => ({ body: { success: false, message: 'Invalid login' } }),
      });

      fireEvent.change(await screen.findByLabelText('SMTP server'), { target: { value: 'smtp.example.com' } });
      fireEvent.change(screen.getByLabelText('From address'), { target: { value: 'requests@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and test' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login');
      expect(onDone).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));
      expect(onDone).toHaveBeenCalledWith('SMTP (smtp.example.com)');
    });

    it("shows the server's error when the settings are refused", async () => {
      renderEmail({
        'GET /email': () => ({ body: noEmail }),
        'POST /email': () => ({ status: 400, body: { error: 'Enter the SMTP port, usually 587 or 465.' } }),
      });

      fireEvent.change(await screen.findByLabelText('SMTP server'), { target: { value: 'smtp.example.com' } });
      fireEvent.change(screen.getByLabelText('From address'), { target: { value: 'requests@example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and test' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Enter the SMTP port');
    });

    it('offers Skip until email is set up, then Keep current', async () => {
      const { onSkip } = renderEmail({ 'GET /email': () => ({ body: noEmail }) });
      await screen.findByLabelText('SMTP server');
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
      expect(onSkip).toHaveBeenCalledTimes(1);
    });

    it('offers Keep current when email is already set up', async () => {
      const { onDone } = renderEmail({
        'GET /email': () => ({ body: { ...noEmail, configured: true, smtp: { ...noEmail.smtp, host: 'mail.example.com', fromAddress: 'a@example.com' } } }),
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Keep current' }));
      expect(onDone).toHaveBeenCalledWith('SMTP (mail.example.com)');
      expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
    });
  });

  describe('iPhone push step', () => {
    const baseRoutes = (relay: { available: boolean; enabled: boolean }, saved: unknown[]) => ({
      'GET /state': () => ({ body: { plexConfigured: true, tmdbConfigured: true, appUrl: 'https://r.example.com' } }),
      'GET /servers': () => ({ body: { servers } }),
      'POST /server': () => ({ body: { name: 'Basement', uri: 'http://192.168.1.10:32400' } }),
      'POST /tmdb': () => ({ body: { ok: true } }),
      'POST /app-url': (b: unknown) => ({ body: { appUrl: (b as { appUrl: string }).appUrl } }),
      'GET /email': () => ({ body: noEmail }),
      'POST /skip': () => ({ body: { ok: true } }),
      'GET /push-relay': () => ({ body: relay }),
      'POST /push-relay': (b: unknown) => { saved.push(b); return { body: { available: true, ...(b as object) } }; },
    });

    const walkToEmail = async () => {
      await screen.findByText('192.168.1.10:32400');
      fireEvent.click(screen.getByRole('button', { name: 'Use this server' }));
      fireEvent.change(await screen.findByPlaceholderText('TMDB API key'), { target: { value: 'abc123' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
      fireEvent.change(await screen.findByPlaceholderText('https://requests.example.com'), { target: { value: 'https://r.example.com' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save address' }));
      await screen.findByLabelText('SMTP server');
    };

    it('explains push.drovie.app after email and saves the owner\'s choice', async () => {
      const saved: unknown[] = [];
      mockApi(baseRoutes({ available: true, enabled: false }, saved));
      render(<SetupWizard ownerName="Dave" onComplete={vi.fn()} onSignOut={vi.fn()} />);
      expect(await screen.findByText('iPhone push')).toBeInTheDocument();
      await walkToEmail();
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

      expect(await screen.findByText('iPhone notifications')).toBeInTheDocument();
      expect(screen.getByText('push.drovie.app')).toBeInTheDocument();
      expect(screen.getByText(/Nothing is sent now/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Use the relay' }));

      await screen.findByRole('button', { name: 'Not now' });
      expect(saved).toEqual([{ enabled: true }]);
    });

    it('leaves the step out on a server with its own Apple key', async () => {
      const saved: unknown[] = [];
      mockApi(baseRoutes({ available: false, enabled: false }, saved));
      render(<SetupWizard ownerName="Dave" onComplete={vi.fn()} onSignOut={vi.fn()} />);
      await walkToEmail();
      expect(screen.queryByText('iPhone push')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
      await screen.findByRole('button', { name: 'Not now' });
      expect(screen.queryByText('iPhone notifications')).not.toBeInTheDocument();
      expect(saved).toEqual([]);
    });

    it('"Not now" turns the relay off', async () => {
      const calls = mockApi({ 'POST /push-relay': () => ({ body: { available: true, enabled: false } }) });
      const onDone = vi.fn();
      render(<PushStep onBack={vi.fn()} onDone={onDone} />);
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('iPhone push off', false));
      expect(calls[0].body).toEqual({ enabled: false });
    });
  });
});
