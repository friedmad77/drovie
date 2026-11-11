import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SetupWizard } from '../../../src/features/setup/components/SetupWizard';

/**
 * First-run setup wizard (PLX-212): walks the owner through server, TMDB,
 * address and finish, sending each step to /api/setup with the session token,
 * and shows the server's own error text when a step is refused.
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

    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(calls.find(c => c.path === '/server')?.body).toEqual({ machineIdentifier: 'machine-1', uri: 'https://relay.plex.direct:8443' });
    expect(calls.find(c => c.path === '/tmdb')?.body).toEqual({ apiKey: 'abc123' });
    expect(calls.find(c => c.path === '/app-url')?.body).toEqual({ appUrl: 'https://requests.example.com' });
    expect(calls.every(c => c.auth === 'Bearer session-jwt')).toBe(true);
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
});
