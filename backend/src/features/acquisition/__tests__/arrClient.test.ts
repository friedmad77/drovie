/**
 * ArrClient: the Radarr / Sonarr v3 client behind the settings page's Test
 * button (PLX-219). Every failure has to come back as an ArrError whose
 * message tells the admin what to fix, so these tests pin the kinds and the
 * gist of each message.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

import { ArrClient, ArrError, normalizeArrUrl } from '../arr/arrClient';

type FetchMock = jest.Mock<Promise<Response>, [string, RequestInit?]>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function client(app: 'radarr' | 'sonarr', fetchImpl: FetchMock, url = 'http://radarr:7878') {
  return new ArrClient(app, { url, apiKey: ' key123 ' }, 1000, fetchImpl as unknown as typeof fetch);
}

async function expectArrError(promise: Promise<unknown>, kind: string, message?: RegExp) {
  await expect(promise).rejects.toBeInstanceOf(ArrError);
  await promise.catch((error: ArrError) => {
    expect(error.kind).toBe(kind);
    if (message) expect(error.message).toMatch(message);
  });
}

describe('normalizeArrUrl', () => {
  it.each([
    ['http://radarr:7878/', 'http://radarr:7878'],
    ['  http://radarr:7878  ', 'http://radarr:7878'],
    ['http://radarr:7878/api/v3', 'http://radarr:7878'],
    ['http://radarr:7878/api/v3/', 'http://radarr:7878'],
    ['http://host/radarr/api', 'http://host/radarr'],
    ['http://host/radarr', 'http://host/radarr'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeArrUrl(input)).toBe(expected);
  });
});

describe('ArrClient constructor', () => {
  const fetchImpl: FetchMock = jest.fn();

  it('asks for an address and key when either is missing', () => {
    expect(() => new ArrClient('radarr', { url: '', apiKey: 'k' })).toThrow(ArrError);
    expect(() => new ArrClient('sonarr', { url: 'http://sonarr:8989', apiKey: '  ' })).toThrow(/Sonarr address and API key/);
  });

  it('rejects an address that is not a URL, with an example', () => {
    expect(() => client('radarr', fetchImpl, 'radarr:7878')).toThrow(/http:\/\/radarr:7878/);
  });

  it('rejects other schemes', () => {
    expect(() => client('radarr', fetchImpl, 'ftp://radarr')).toThrow(/http:\/\/ or https:\/\//);
  });
});

describe('ArrClient.request', () => {
  it('sends the trimmed key to /api/v3 under any URL base', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse([]));
    await client('radarr', fetchImpl, 'http://host/radarr/').getTags();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://host/radarr/api/v3/tag');
    expect((init?.headers as Record<string, string>)['X-Api-Key']).toBe('key123');
  });

  it('maps 401 to unauthorized', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({}, 401));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'unauthorized', /API key/);
  });

  it('maps 404 to not_found and mentions the URL base', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({}, 404));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'not_found', /URL base/);
  });

  it('maps other HTTP errors to bad_response', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({}, 500));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'bad_response', /HTTP 500/);
  });

  it('maps a non-JSON body (a login page, another app) to bad_response', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(new Response('<html>hi</html>', { status: 200 }));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'bad_response', /not with Radarr's API/);
  });

  it('maps a network failure to unreachable', async () => {
    const fetchImpl: FetchMock = jest.fn().mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'unreachable', /couldn't reach Radarr/);
  });

  it('adds the Docker hint when the address is localhost', async () => {
    const fetchImpl: FetchMock = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expectArrError(client('sonarr', fetchImpl, 'http://localhost:8989').getTags(), 'unreachable', /container name/);
  });

  it('maps a timeout to timeout', async () => {
    const fetchImpl: FetchMock = jest.fn().mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    await expectArrError(client('radarr', fetchImpl).getTags(), 'timeout', /within 1 seconds/);
  });
});

describe('ArrClient.getSystemStatus', () => {
  it('accepts Radarr 5', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({ appName: 'Radarr', version: '5.14.0.9383' }));
    await expect(client('radarr', fetchImpl).getSystemStatus()).resolves.toEqual({ appName: 'Radarr', version: '5.14.0.9383' });
  });

  it('refuses Radarr 4 as too old', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({ appName: 'Radarr', version: '4.7.5.7809' }));
    await expectArrError(client('radarr', fetchImpl).getSystemStatus(), 'unsupported_version', /Radarr 5 or newer/);
  });

  it('refuses Sonarr 3 as too old', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({ appName: 'Sonarr', version: '3.0.10.1567' }));
    await expectArrError(client('sonarr', fetchImpl, 'http://sonarr:8989').getSystemStatus(), 'unsupported_version', /Sonarr 4 or newer/);
  });

  it('notices Sonarr at the Radarr address', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({ appName: 'Sonarr', version: '4.0.0' }));
    await expectArrError(client('radarr', fetchImpl).getSystemStatus(), 'wrong_app', /is Sonarr, not Radarr/);
  });

  it('refuses a JSON answer that is not a status', async () => {
    const fetchImpl: FetchMock = jest.fn().mockResolvedValue(jsonResponse({ hello: 'world' }));
    await expectArrError(client('radarr', fetchImpl).getSystemStatus(), 'bad_response');
  });
});

describe('ArrClient lists', () => {
  it('keeps only well-formed rows and the fields Drovie uses', async () => {
    const fetchImpl: FetchMock = jest.fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 1, name: 'HD-1080p', items: [] }, { name: 'broken' }]))
      .mockResolvedValueOnce(jsonResponse([{ id: 2, path: '/movies', freeSpace: 10, accessible: true, unmappedFolders: [] }, { id: 'x' }]))
      .mockResolvedValueOnce(jsonResponse([{ id: 3, label: 'drovie' }, null]));
    const c = client('radarr', fetchImpl);
    await expect(c.getQualityProfiles()).resolves.toEqual([{ id: 1, name: 'HD-1080p' }]);
    await expect(c.getRootFolders()).resolves.toEqual([{ id: 2, path: '/movies', freeSpace: 10, accessible: true }]);
    await expect(c.getTags()).resolves.toEqual([{ id: 3, label: 'drovie' }]);
  });
});
