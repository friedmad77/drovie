import type { Request, Response } from 'express';

// Mock push notification service used by the routes
jest.mock('../../services/pushNotificationService', () => ({
  __esModule: true,
  default: {
    sendTestNotificationToUser: jest.fn(),
    sendTestNotificationToDevice: jest.fn()
  }
}));

import pushRoutes from '../push';
import pushNotificationService from '../../services/pushNotificationService';
import { requireAuth } from '../../../../shared/middleware/auth';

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

