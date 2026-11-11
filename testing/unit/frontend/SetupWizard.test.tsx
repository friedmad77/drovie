import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SetupWizard } from '../../../src/features/setup/components/SetupWizard';
import { IntegrationsStep } from '../../../src/features/setup/components/IntegrationsStep';
import { EmailStep } from '../../../src/features/setup/components/EmailStep';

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

    await screen.findByText('http://192.168.1.10:32400');
    fireEvent.click(screen.getByText('https://relay.plex.direct:8443'));
    fireEvent.click(screen.getByRole('button', { name: 'Use this server' }));

    const keyInput = await screen.findByPlaceholderText('TMDB API key');
    fireEvent.change(keyInput, { target: { value: 'abc123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    const urlInput = await screen.findByPlaceholderText('https://requests.example.com');
    fireEvent.change(urlInput, { target: { value: 'https://requests.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save address' }));

    await screen.findByLabelText('SMTP server');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByText('Plex library sync');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(calls.find(c => c.path === '/server')?.body).toEqual({ machineIdentifier: 'machine-1', uri: 'https://relay.plex.direct:8443' });
    expect(calls.find(c => c.path === '/tmdb')?.body).toEqual({ apiKey: 'abc123' });
    expect(calls.find(c => c.path === '/app-url')?.body).toEqual({ appUrl: 'https://requests.example.com' });
    expect(calls.filter(c => c.path === '/skip').map(c => c.body)).toEqual([{ step: 'email' }, { step: 'integrations' }]);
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
    await screen.findByText('Plex library sync');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(await screen.findByText(/Skipped for now: Public address, Email, Extras/)).toBeInTheDocument();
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
      expect(screen.getByText(/Searches your torrent indexers/)).toBeInTheDocument();
      expect(screen.queryByLabelText('OMDb API key')).not.toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('Use OMDb'));

      expect(screen.getByLabelText('OMDb API key')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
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

    it('keeps a saved key when its field is left blank, and turns put.io on with the switch', async () => {
      const saved = { ...integrations, putio: { enabled: false, tokenConfigured: true } };
      const { calls } = renderStep({
        'GET /integrations': () => ({ body: saved }),
        'POST /integrations': () => ({ body: { ...saved, putio: { enabled: true, tokenConfigured: true } } }),
      });

      fireEvent.click(await screen.findByLabelText('Use put.io downloads'));
      fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

      await waitFor(() => expect(calls.some(c => c.method === 'POST')).toBe(true));
      expect(calls.find(c => c.method === 'POST')?.body).toEqual({
        putioEnabled: true, plexSyncEnabled: true, plexSyncIntervalMinutes: 60,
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

    it('blocks a sync interval under 15 minutes', async () => {
      renderStep({ 'GET /integrations': () => ({ body: integrations }) });

      fireEvent.change(await screen.findByLabelText('Minutes between syncs'), { target: { value: '5' } });

      expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled();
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
});
