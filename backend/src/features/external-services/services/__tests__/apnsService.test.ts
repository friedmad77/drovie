// Capture the constructed apn.Notification so we can assert on it.
const capturedNotifications: any[] = [];
// Every apn.Provider the service builds — a rebuild shows up as a new entry.
const constructedProviders: any[] = [];
// FIFO of send() outcomes; once drained, sends succeed. Lets a test make the
// first attempt fail the way a dead provider does and the retry succeed.
const queuedSendResults: any[] = [];
// How many sends were in flight as each one began — `observed[0] === 1` proves
// the session-establishing send went out alone.
const sendConcurrency = { inFlight: 0, observed: [] as number[] };

jest.mock('@parse/node-apn', () => {
  class FakeNotification {
    topic?: string;
    alert?: unknown;
    sound?: string;
    pushType?: string;
    mutableContent?: boolean;
    payload?: Record<string, unknown>;
    constructor() {
      capturedNotifications.push(this);
    }
  }
  class FakeProvider {
    send = jest.fn(async () => {
      sendConcurrency.inFlight += 1;
      sendConcurrency.observed.push(sendConcurrency.inFlight);
      // Yield so genuinely concurrent sends overlap and show up in `observed`.
      await new Promise((resolve) => setImmediate(resolve));
      sendConcurrency.inFlight -= 1;
      return queuedSendResults.shift() ?? { sent: [{ device: 'tok' }], failed: [] };
    });
    shutdown = jest.fn();
    constructor() {
      constructedProviders.push(this);
    }
  }
  return {
    __esModule: true,
    default: { Notification: FakeNotification, Provider: FakeProvider },
    Notification: FakeNotification,
    Provider: FakeProvider,
  };
});

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn().mockResolvedValue({ rows: [] }) }
}));

import apnsService, { describeApnsError } from '../apnsService';
import { pool } from '../../../../shared/database/db';
import type { PushNotificationPayload } from '../pushNotificationService';

describe('apnsService.sendToToken', () => {
  beforeEach(() => {
    capturedNotifications.length = 0;
    constructedProviders.length = 0;
    queuedSendResults.length = 0;
    process.env.APNS_TEAM_ID = 'TEST_TEAM';
    process.env.APNS_BUNDLE_ID = 'com.plexdrop.mobile';
    process.env.APNS_KEY_ID_PROD = 'KEYID';
    process.env.APNS_KEY_P8_PROD = '-----FAKE-----';
  });

  it('sets mutableContent and forwards posterUrl in custom payload', async () => {
    // url is resolved against BASE_PATH; a /plex deployment keeps /plex links.
    process.env.BASE_PATH = '/plex';
    await apnsService.initialize();

    const payload: PushNotificationPayload = {
      title: 'Test',
      body: 'Body',
      type: 'media_available',
      tag: 'media-available-1',
      url: '/plex/movie/1',
      requestId: 1,
      posterUrl: 'https://image.tmdb.org/t/p/w500/abc.jpg',
    };

    const ok = await apnsService.sendToToken(
      {
        deviceToken: 'a'.repeat(64),
        bundleId: 'com.plexdrop.mobile',
        isProduction: true,
        userIdInt: 1,
        username: 'u',
      },
      payload
    );

    expect(ok).toBe(true);
    expect(capturedNotifications.length).toBe(1);
    const note = capturedNotifications[0];
    expect(note.mutableContent).toBe(true);
    expect(note.payload).toMatchObject({
      type: 'media_available',
      tag: 'media-available-1',
      url: '/plex/movie/1',
      requestId: 1,
      posterUrl: 'https://image.tmdb.org/t/p/w500/abc.jpg',
    });
    delete process.env.BASE_PATH;
  });

  it('still sets mutableContent when posterUrl is absent', async () => {
    await apnsService.initialize();

    const payload: PushNotificationPayload = {
      title: 'Test',
      body: 'Body',
      type: 'request_acknowledgment',
      requestId: 1,
    };

    await apnsService.sendToToken(
      {
        deviceToken: 'a'.repeat(64),
        bundleId: 'com.plexdrop.mobile',
        isProduction: true,
        userIdInt: 1,
        username: 'u',
      },
      payload
    );

    const note = capturedNotifications[0];
    expect(note.mutableContent).toBe(true);
    expect(note.payload.posterUrl).toBeUndefined();
  });
});

describe('apnsService provider self-heal', () => {
  const subscriptionRow = {
    device_token: 'b'.repeat(64),
    bundle_id: 'com.plexdrop.mobile',
    is_production: true,
    user_id_int: 1,
    username: 'u',
  };

  const payload: PushNotificationPayload = {
    title: 'Test',
    body: 'Body',
    type: 'media_available',
    requestId: 1,
  };

  beforeEach(async () => {
    capturedNotifications.length = 0;
    constructedProviders.length = 0;
    queuedSendResults.length = 0;
    process.env.APNS_TEAM_ID = 'TEST_TEAM';
    process.env.APNS_BUNDLE_ID = 'com.plexdrop.mobile';
    process.env.APNS_KEY_ID_PROD = 'KEYID';
    process.env.APNS_KEY_P8_PROD = '-----FAKE-----';
    // Both gateways configured, so a mixed-environment batch has two providers.
    process.env.APNS_KEY_ID_DEV = 'KEYID_DEV';
    process.env.APNS_KEY_P8_DEV = '-----FAKE-DEV-----';
    (pool.query as jest.Mock).mockReset();
    (pool.query as jest.Mock).mockResolvedValue({ rows: [] });
    await apnsService.initialize();
    // Rebuilds are rate-limited, so clear any cooldown left by a prior test.
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  });

  afterEach(() => {
    jest.spyOn(Date, 'now').mockRestore();
  });

  it('rebuilds the provider and retries when Apple never answers', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [subscriptionRow] });
    // Status-less, reason-less failure: the shape a dead provider produces.
    queuedSendResults.push({
      sent: [],
      failed: [{ device: subscriptionRow.device_token, error: new Error('client is destroyed') }],
    });

    const providersBefore = constructedProviders.length;
    const result = await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    expect(constructedProviders.length).toBe(providersBefore + 1);
    expect(result).toEqual({ sent: 1, failed: 0 });
  });

  it('sends the first notification alone so it can establish the session', async () => {
    // Four devices on one gateway: racing them at a cold provider is what makes
    // Apple's sandbox drop the session with PROTOCOL_ERROR.
    const rows = ['b', 'c', 'd', 'e'].map((c) => ({ ...subscriptionRow, device_token: c.repeat(64) }));
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows });
    sendConcurrency.observed.length = 0;

    const result = await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    expect(result).toEqual({ sent: 4, failed: 0 });
    expect(sendConcurrency.observed).toHaveLength(4);
    expect(sendConcurrency.observed[0]).toBe(1);
    // The remaining three still go out together — the warm-up is not a full
    // serialization of the batch.
    expect(Math.max(...sendConcurrency.observed)).toBe(3);
  });

  it('lets a second batch fan out fully once the session exists', async () => {
    const rows = ['b', 'c', 'd', 'e'].map((c) => ({ ...subscriptionRow, device_token: c.repeat(64) }));
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows });
    await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    (pool.query as jest.Mock).mockResolvedValueOnce({ rows });
    sendConcurrency.observed.length = 0;
    await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    // The gate stays open, so nothing is held back the second time.
    expect(Math.max(...sendConcurrency.observed)).toBe(4);
  });

  it('holds back a concurrent batch instead of racing it to open the session', async () => {
    const rows = ['b', 'c'].map((c) => ({ ...subscriptionRow, device_token: c.repeat(64) }));
    (pool.query as jest.Mock).mockResolvedValue({ rows });
    sendConcurrency.observed.length = 0;

    // Two independent notifications dispatched at once against a cold provider —
    // per-batch ordering alone would let their first sends race.
    await Promise.all([
      apnsService.sendToUser(1, 'notify_on_media_available', payload),
      apnsService.sendToUser(1, 'notify_on_media_available', payload),
    ]);

    expect(sendConcurrency.observed[0]).toBe(1);
  });

  it('does not spend the session-establishing send on a subscription it will skip', async () => {
    // A stale row for another bundle id never reaches the network, so it must
    // not count as the send that establishes the session.
    const rows = [
      { ...subscriptionRow, device_token: 'b'.repeat(64), bundle_id: 'com.plexdrop.old' },
      ...['c', 'd', 'e'].map((c) => ({ ...subscriptionRow, device_token: c.repeat(64) })),
    ];
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows });
    sendConcurrency.observed.length = 0;

    await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    expect(sendConcurrency.observed).toHaveLength(3);
    expect(sendConcurrency.observed[0]).toBe(1);
  });

  it('warms each gateway separately when a batch spans dev and production', async () => {
    const rows = [
      { ...subscriptionRow, device_token: 'b'.repeat(64), is_production: true },
      { ...subscriptionRow, device_token: 'c'.repeat(64), is_production: true },
      { ...subscriptionRow, device_token: 'd'.repeat(64), is_production: false },
      { ...subscriptionRow, device_token: 'e'.repeat(64), is_production: false },
    ];
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows });
    sendConcurrency.observed.length = 0;

    await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    // One warm-up per gateway, both running concurrently, then one tail send
    // each: never more than two sends in flight.
    expect(sendConcurrency.observed).toHaveLength(4);
    expect(Math.max(...sendConcurrency.observed)).toBe(2);
  });

  it('does not rebuild when Apple answered — the provider is fine, the send is not', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [subscriptionRow] });
    queuedSendResults.push({
      sent: [],
      failed: [
        {
          device: subscriptionRow.device_token,
          status: 413,
          response: { reason: 'PayloadTooLarge' },
        },
      ],
    });

    const providersBefore = constructedProviders.length;
    const result = await apnsService.sendToUser(1, 'notify_on_media_available', payload);

    expect(constructedProviders.length).toBe(providersBefore);
    expect(result).toEqual({ sent: 0, failed: 1 });
  });
});

describe('describeApnsError', () => {
  it('reports "none" when node-apn supplied no error object', () => {
    expect(describeApnsError(undefined)).toBe('none');
  });

  it('includes the errno code that names the fault', () => {
    const err: NodeJS.ErrnoException = new Error('connect ENETUNREACH 17.188.180.1:443');
    err.code = 'ENETUNREACH';
    expect(describeApnsError(err)).toBe('connect ENETUNREACH 17.188.180.1:443 (ENETUNREACH)');
  });

  it('walks a VError cause chain, whose cause is a method rather than a property', () => {
    const root: NodeJS.ErrnoException = new Error('getaddrinfo EAI_AGAIN api.push.apple.com');
    root.code = 'EAI_AGAIN';
    const wrapper = Object.assign(new Error('Failed to connect'), { cause: () => root });

    expect(describeApnsError(wrapper)).toBe(
      'Failed to connect <- getaddrinfo EAI_AGAIN api.push.apple.com (EAI_AGAIN)'
    );
  });

  it('terminates on a self-referencing cause chain', () => {
    const err = new Error('loop') as Error & { cause?: unknown };
    err.cause = err;
    expect(describeApnsError(err)).toBe('loop');
  });
});

describe('apnsService.getStatus', () => {
  beforeEach(() => {
    (pool.query as jest.Mock).mockReset();
    process.env.APNS_TEAM_ID = 'TEST_TEAM';
    process.env.APNS_BUNDLE_ID = 'com.plexdrop.mobile';
    process.env.APNS_KEY_ID_PROD = 'KEYID';
    process.env.APNS_KEY_P8_PROD = '-----FAKE-----';
    delete process.env.APNS_KEY_ID_DEV;
    delete process.env.APNS_KEY_P8_DEV;
  });

  it('reports production live, sandbox off, and device counts — never key values', async () => {
    await apnsService.initialize();
    (pool.query as jest.Mock).mockResolvedValueOnce({
      rows: [{ total: 3, production: 2, sandbox: 1, active: 2 }],
    });

    const status = await apnsService.getStatus();

    expect(status).toEqual({
      ready: true,
      mode: 'direct',
      relayAvailable: false,
      bundleId: 'com.plexdrop.mobile',
      sandbox: false,
      production: true,
      missing: [],
      devices: { total: 3, production: 2, sandbox: 1, active: 2 },
    });
    expect(JSON.stringify(status)).not.toContain('FAKE');
    expect(JSON.stringify(status)).not.toContain('KEYID');
  });

  it('names the missing env vars and survives a failed count', async () => {
    (pool.query as jest.Mock).mockRejectedValueOnce(new Error('db down'));

    const status = await apnsService.getStatus({} as NodeJS.ProcessEnv);

    expect(status.missing).toEqual(
      expect.arrayContaining(['APNS_TEAM_ID', 'APNS_BUNDLE_ID'])
    );
    expect(status.devices).toEqual({ total: 0, production: 0, sandbox: 0, active: 0 });
  });
});
