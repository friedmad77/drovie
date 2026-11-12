import type { Request, Response } from 'express';

// Mock push notification service used by the routes
jest.mock('../../services/pushNotificationService', () => ({
  __esModule: true,
  default: {
    sendTestNotificationToUser: jest.fn(),
    sendTestNotificationToDevice: jest.fn(),
    cleanupExpiredSubscriptions: jest.fn(),
    getStats: jest.fn()
  }
}));

import pushRoutes from '../push';
import pushNotificationService from '../../services/pushNotificationService';
import { requireAuth, requireAdmin } from '../../../../shared/middleware/auth';

type AuthedReq = Request & {
  user?: { id: number; username: string };
  body?: unknown;
};

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

describe('Push routes - test notification targeting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should protect POST /test with requireAuth middleware', () => {
    // Express stores routes on router.stack
    const layer = (pushRoutes as any).stack.find(
      (l: any) => l.route?.path === '/test' && l.route?.methods?.post
    );

    expect(layer).toBeTruthy();
    expect(layer.route.stack.length).toBeGreaterThanOrEqual(2);
    // First middleware should be requireAuth
    expect(layer.route.stack[0].handle).toBe(requireAuth);
  });

  it('should send test notification only to requesting user devices when no endpoint provided', async () => {
    const layer = (pushRoutes as any).stack.find(
      (l: any) => l.route?.path === '/test' && l.route?.methods?.post
    );
    const handler = layer.route.stack[layer.route.stack.length - 1].handle as Function;

    (pushNotificationService.sendTestNotificationToUser as jest.Mock).mockResolvedValue(true);

    const req = {
      user: { id: 123, username: 'alice' },
      body: {}
    } as AuthedReq;
    const res = createMockResponse();

    await handler(req, res);

    expect(pushNotificationService.sendTestNotificationToUser).toHaveBeenCalledWith(123);
    expect(pushNotificationService.sendTestNotificationToDevice).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true })
    );
  });

  it('should only allow endpoint-based tests for endpoints owned by requesting user', async () => {
    const layer = (pushRoutes as any).stack.find(
      (l: any) => l.route?.path === '/test' && l.route?.methods?.post
    );
    const handler = layer.route.stack[layer.route.stack.length - 1].handle as Function;

    (pushNotificationService.sendTestNotificationToDevice as jest.Mock).mockResolvedValue(true);

    const req = {
      user: { id: 456, username: 'bob' },
      body: { endpoint: 'https://example.push.endpoint/abc' }
    } as AuthedReq;
    const res = createMockResponse();

    await handler(req, res);

    expect(pushNotificationService.sendTestNotificationToDevice).toHaveBeenCalledWith(
      'https://example.push.endpoint/abc',
      456,
      'bob'
    );
    expect(pushNotificationService.sendTestNotificationToUser).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true })
    );
  });
});


describe('Push routes - admin-only maintenance endpoints', () => {
  const findLayer = (path: string, method: 'get' | 'post') =>
    (pushRoutes as any).stack.find((l: any) => l.route?.path === path && l.route?.methods?.[method]);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['/stats', 'get'],
    ['/cleanup', 'post'],
  ] as const)('protects %s with requireAuth then requireAdmin', (path, method) => {
    const layer = findLayer(path, method);
    expect(layer).toBeTruthy();
    expect(layer.route.stack[0].handle).toBe(requireAuth);
    expect(layer.route.stack[1].handle).toBe(requireAdmin);
  });

  const cleanupHandler = () => {
    const layer = findLayer('/cleanup', 'post');
    return layer.route.stack[layer.route.stack.length - 1].handle as Function;
  };

  it('passes undefined so the configured expiry is used when daysOld is omitted', async () => {
    (pushNotificationService.cleanupExpiredSubscriptions as jest.Mock).mockResolvedValue(2);
    const res = createMockResponse();

    await cleanupHandler()({ body: {} } as AuthedReq, res);

    expect(pushNotificationService.cleanupExpiredSubscriptions).toHaveBeenCalledWith(undefined);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ cleanedUp: 2 }));
  });

  it.each([["1' ; DROP TABLE users; --"], [0], [-5], [1.5], ['abc']])(
    'rejects daysOld=%p without touching the database',
    async (daysOld) => {
      const res = createMockResponse();

      await cleanupHandler()({ body: { daysOld } } as AuthedReq, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(pushNotificationService.cleanupExpiredSubscriptions).not.toHaveBeenCalled();
    }
  );

  it('accepts a numeric-string daysOld', async () => {
    (pushNotificationService.cleanupExpiredSubscriptions as jest.Mock).mockResolvedValue(0);
    const res = createMockResponse();

    await cleanupHandler()({ body: { daysOld: '14' } } as AuthedReq, res);

    expect(pushNotificationService.cleanupExpiredSubscriptions).toHaveBeenCalledWith(14);
  });
});
