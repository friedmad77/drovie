import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// PLX-275: production moved from /plex/ to /drovie/. A browser that enabled
// push under /plex/ keeps that subscription on the old service worker
// registration; the app moves it to the new one on first load.

type FakeSub = { endpoint: string; unsubscribe: ReturnType<typeof vi.fn>; getKey: () => ArrayBuffer };

const makeSub = (endpoint: string): FakeSub => ({
  endpoint,
  unsubscribe: vi.fn().mockResolvedValue(true),
  getKey: () => new Uint8Array([1, 2, 3]).buffer,
});

const makeReg = (scopePath: string, sub: FakeSub | null, newSub?: FakeSub) => ({
  scope: `http://localhost${scopePath}`,
  unregister: vi.fn().mockResolvedValue(true),
  pushManager: {
    getSubscription: vi.fn().mockResolvedValue(sub),
    subscribe: vi.fn().mockResolvedValue(newSub ?? makeSub('https://push.example/new')),
  },
});

let fetchMock: ReturnType<typeof vi.fn>;

const setup = async (opts: {
  base?: string;
  legacySub: FakeSub | null;
  currentSub?: FakeSub | null;
  permission?: NotificationPermission;
  subscribeOk?: boolean;
}) => {
  vi.resetModules();
  vi.stubEnv('BASE_URL', opts.base ?? '/drovie/');

  const current = makeReg('/drovie/', opts.currentSub ?? null);
  const legacy = makeReg('/plex/', opts.legacySub);

  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn().mockResolvedValue(current),
      ready: Promise.resolve(current),
      getRegistrations: vi.fn().mockResolvedValue([current, legacy]),
    },
  });
  (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
  vi.stubGlobal('Notification', { permission: opts.permission ?? 'granted', requestPermission: vi.fn() });

  fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/push/vapid-public-key') {
      return { ok: true, status: 200, json: async () => ({ publicKey: 'AAAA' }) };
    }
    if (url === '/api/push/subscribe') {
      const ok = opts.subscribeOk ?? true;
      return { ok, status: ok ? 200 : 500, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);

  const mod = await import('../pushNotificationService');
  await mod.default.initialize();
  return { current, legacy };
};

const posted = (url: string) =>
  fetchMock.mock.calls.filter(([u]) => u === url).map(([, init]) => JSON.parse(init.body));

describe('legacy /plex/ push registration migration', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('moves a subscription to the new worker, then retires the old one', async () => {
    const old = makeSub('https://push.example/old');
    const { current, legacy } = await setup({ legacySub: old });

    expect(current.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(posted('/api/push/subscribe').map(b => b.endpoint)).toEqual(['https://push.example/new']);
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(posted('/api/push/unsubscribe')).toEqual([{ endpoint: 'https://push.example/old' }]);
    expect(legacy.unregister).toHaveBeenCalled();
  });

  it('keeps the old subscription when saving the new one fails', async () => {
    const old = makeSub('https://push.example/old');
    const { legacy } = await setup({ legacySub: old, subscribeOk: false });

    expect(old.unsubscribe).not.toHaveBeenCalled();
    expect(posted('/api/push/unsubscribe')).toEqual([]);
    expect(legacy.unregister).not.toHaveBeenCalled();
  });

  it('never prompts: without granted permission the old registration is left alone', async () => {
    const old = makeSub('https://push.example/old');
    const { current, legacy } = await setup({ legacySub: old, permission: 'default' });

    expect(current.pushManager.subscribe).not.toHaveBeenCalled();
    expect(legacy.unregister).not.toHaveBeenCalled();
  });

  it('only drops the old subscription when the new worker already has one', async () => {
    const old = makeSub('https://push.example/old');
    const { current, legacy } = await setup({ legacySub: old, currentSub: makeSub('https://push.example/kept') });

    expect(current.pushManager.subscribe).not.toHaveBeenCalled();
    expect(posted('/api/push/unsubscribe')).toEqual([{ endpoint: 'https://push.example/old' }]);
    expect(legacy.unregister).toHaveBeenCalled();
  });

  it('unregisters an old worker that never had push', async () => {
    const { current, legacy } = await setup({ legacySub: null });

    expect(current.pushManager.subscribe).not.toHaveBeenCalled();
    expect(legacy.unregister).toHaveBeenCalled();
  });

  it('does nothing when the app itself still runs under /plex/', async () => {
    const { legacy } = await setup({ base: '/plex/', legacySub: makeSub('https://push.example/old') });

    expect(legacy.unregister).not.toHaveBeenCalled();
  });
});
