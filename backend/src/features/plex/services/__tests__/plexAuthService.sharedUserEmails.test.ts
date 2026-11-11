/// <reference types="jest" />

/**
 * Regression tests for the shared-user email source.
 *
 * `https://plex.tv/api/v2/friends` was retired and answers 410 Gone with an
 * empty body. It was the only source of email addresses for users who share
 * the server but have never signed in to this app, so its silent removal
 * froze `newsletter_recipients` for everyone it used to cover.
 *
 * The replacement is `https://plex.tv/api/users` (XML) — the endpoint
 * Tautulli uses today.
 */

jest.mock('../../../../shared/utils/configHelper');

const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  status: jest.fn(),
  success: jest.fn(),
  batch: jest.fn(),
  serviceDebug: jest.fn(),
};

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => mockLogger),
}));

import plexAuthService, { parsePlexUsersXml } from '../plexAuthService';
import configHelper from '../../../../shared/utils/configHelper';

const mockConfigHelper = configHelper as jest.Mocked<typeof configHelper>;

const USERS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" identifier="com.plexapp.plugins.myplex" totalSize="3" size="3">
<User id="8637383" title="apflorio1" username="apflorio1" email="Apflorio1@hotmail.com" thumb="https://plex.tv/users/abc/avatar?c=1" home="0" restricted="0">
  <Server id="15362875" machineIdentifier="e10c073" name="Dave&apos;s Plex Server" owned="1"/>
</User>
<User id="70933257" title="Brendan" thumb="https://plex.tv/users/def/avatar?c=2" home="1" restricted="0">
  <Server id="15362876" machineIdentifier="e10c073" name="Dave&apos;s Plex Server" owned="1"/>
</User>
<User id="90210" title="Ren&#233;e &amp; Co" username="renee" email="renee@example.com" home="0" restricted="0"/>
</MediaContainer>`;

/**
 * `fetchServerUsers` makes four sequential calls. Route by URL so a test only
 * has to care about the one it is exercising.
 */
function routeFetch(overrides: {
  users?: Partial<Response>;
}): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input: any) => {
    const url = typeof input === 'string' ? input : input.url;

    if (url.startsWith('https://plex.tv/api/v2/user')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 1, username: 'owner', email: 'owner@example.com' }),
      } as Response;
    }

    if (url.startsWith('https://plex.tv/api/users')) {
      return {
        ok: true,
        status: 200,
        text: async () => USERS_XML,
        ...overrides.users,
      } as Response;
    }

    // Local PMS calls (play history, /accounts) — empty but successful.
    return {
      ok: true,
      status: 200,
      json: async () => ({ MediaContainer: {} }),
      text: async () => '',
    } as Response;
  });
}

function resetCaches(): void {
  (plexAuthService as any).serverUsersCache = null;
  (plexAuthService as any).serverUsersInflight = null;
  (plexAuthService as any).serverInfoCache = null;
}

describe('parsePlexUsersXml', () => {
  it('extracts id, username, title, email and thumb from each User element', () => {
    const users = parsePlexUsersXml(USERS_XML);

    expect(users).toHaveLength(3);
    expect(users[0]).toEqual({
      id: '8637383',
      username: 'apflorio1',
      title: 'apflorio1',
      email: 'Apflorio1@hotmail.com',
      thumb: 'https://plex.tv/users/abc/avatar?c=1',
    });
  });

  it('does not treat nested <Server> children as users', () => {
    const users = parsePlexUsersXml(USERS_XML);

    // Server elements carry id/name attributes that a naive attribute sweep
    // would happily read as a fourth and fifth "user".
    expect(users.map(u => u.id)).toEqual(['8637383', '70933257', '90210']);
  });

  it('keeps home users that have no email attribute', () => {
    const users = parsePlexUsersXml(USERS_XML);

    expect(users[1]).toMatchObject({ id: '70933257', title: 'Brendan' });
    expect(users[1].email).toBeUndefined();
  });

  it('decodes XML entities in attribute values', () => {
    const users = parsePlexUsersXml(USERS_XML);

    expect(users[2].title).toBe('Renée & Co');
  });

  it('returns an empty array for a body with no User elements', () => {
    expect(parsePlexUsersXml('<MediaContainer size="0"/>')).toEqual([]);
  });

  it('does not truncate a tag at a bare > inside an attribute value', () => {
    // XML allows an unescaped '>' in an attribute value. Stopping at the first
    // '>' would drop every attribute after it — email included.
    const users = parsePlexUsersXml(
      '<MediaContainer><User id="7" title="Alice > All" username="alice" email="alice@example.com"/></MediaContainer>'
    );

    expect(users).toEqual([
      { id: '7', title: 'Alice > All', username: 'alice', email: 'alice@example.com', thumb: undefined },
    ]);
  });
});

describe('PlexAuthService.getServerUsers — shared-user emails', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetCaches();
    mockConfigHelper.getPlexServerUrl.mockResolvedValue('http://plex.test');
    mockConfigHelper.getPlexToken.mockResolvedValue('token-abc');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetCaches();
  });

  it('sources shared users from plex.tv/api/users, not the retired friends endpoint', async () => {
    const fetchSpy = routeFetch({});

    const users = (await plexAuthService.getServerUsers()) as Array<{ email?: string; username?: string }>;

    const calledUrls = fetchSpy.mock.calls.map(c => String(c[0]));
    expect(calledUrls.some(u => u.startsWith('https://plex.tv/api/users'))).toBe(true);
    expect(calledUrls.some(u => u.includes('/api/v2/friends'))).toBe(false);

    expect(users.map(u => u.email)).toEqual(
      expect.arrayContaining(['owner@example.com', 'Apflorio1@hotmail.com', 'renee@example.com'])
    );
  });

  it('sends the Plex token as a header rather than a query parameter', async () => {
    const fetchSpy = routeFetch({});

    await plexAuthService.getServerUsers();

    const call = fetchSpy.mock.calls.find(c => String(c[0]).startsWith('https://plex.tv/api/users'));
    expect(call).toBeDefined();
    expect(String(call![0])).not.toContain('token-abc');
    expect((call![1] as RequestInit).headers).toMatchObject({ 'X-Plex-Token': 'token-abc' });
  });

  it('logs a 410 as a permanent retirement, not a transient failure', async () => {
    routeFetch({ users: { ok: false, status: 410, text: async () => '' } });

    await plexAuthService.getServerUsers();

    const permanent = mockLogger.error.mock.calls
      .map(c => String(c[0]))
      .filter(m => m.includes('410') && /permanently retired/i.test(m));

    expect(permanent).toHaveLength(1);
    expect(permanent[0]).toMatch(/plex\.tv\/api\/users/);
    // A permanent failure must not be reported through the transient channel.
    expect(mockLogger.warn.mock.calls.map(c => String(c[0])).join('\n')).not.toContain('410');
  });

  it('logs a 5xx as a transient failure, distinct from a retirement', async () => {
    routeFetch({ users: { ok: false, status: 503, text: async () => 'upstream down' } });

    await plexAuthService.getServerUsers();

    const transient = mockLogger.warn.mock.calls.map(c => String(c[0])).filter(m => m.includes('503'));

    expect(transient).toHaveLength(1);
    expect(transient[0]).not.toMatch(/permanently retired/i);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it('still returns the owner when the users endpoint is gone', async () => {
    routeFetch({ users: { ok: false, status: 410, text: async () => '' } });

    const users = (await plexAuthService.getServerUsers()) as Array<{ email?: string }>;

    expect(users.map(u => u.email)).toContain('owner@example.com');
  });
});
