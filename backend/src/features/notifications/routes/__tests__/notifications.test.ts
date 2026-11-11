import type { Request, Response } from 'express';

jest.mock('../../services/notificationLogService', () => ({
  __esModule: true,
  default: {
    listForUser: jest.fn(),
    markRead: jest.fn(),
    markAllRead: jest.fn(),
    deleteOne: jest.fn(),
    deleteRead: jest.fn()
  }
}));

import notificationsRoutes from '../notifications';
import notificationLogService from '../../services/notificationLogService';
import { requireAuth } from '../../../../shared/middleware/auth';

type AuthedReq = Request & {
  user?: { id: number; username: string };
  query?: Record<string, string>;
  params?: Record<string, string>;
};

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.end = jest.fn().mockReturnValue(res);
  return res as Response;
};

const findRoute = (method: 'get' | 'post' | 'delete', path: string) => {
  const layer = (notificationsRoutes as any).stack.find(
    (l: any) => l.route?.path === path && l.route?.methods?.[method]
  );
  return {
    layer,
    handler: layer.route.stack[layer.route.stack.length - 1].handle as Function,
    middlewares: layer.route.stack as Array<{ handle: Function }>
  };
};

describe('Notifications routes', () => {
  beforeEach(() => jest.clearAllMocks());

  it('protects every route with requireAuth', () => {
    for (const [method, path] of [
      ['get', '/'],
      ['post', '/:id/read'],
      ['post', '/read-all'],
      ['delete', '/read'],
      ['delete', '/:id'],
    ] as const) {
      const { middlewares } = findRoute(method, path);
      expect(middlewares[0].handle).toBe(requireAuth);
    }
  });

  it('GET / scopes the list query to the authenticated user and forwards limit/before', async () => {
    (notificationLogService.listForUser as jest.Mock).mockResolvedValue({ items: [], unread_count: 3 });
    const { handler } = findRoute('get', '/');

    const req = { user: { id: 42, username: 'alice' }, query: { limit: '25', before: '100' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);

    expect(notificationLogService.listForUser).toHaveBeenCalledWith(42, { limit: 25, before: 100 });
    expect(res.json).toHaveBeenCalledWith({ items: [], unread_count: 3 });
  });

  it('POST /:id/read returns ok JSON and forwards the user id', async () => {
    (notificationLogService.markRead as jest.Mock).mockResolvedValue(true);
    const { handler } = findRoute('post', '/:id/read');

    const req = { user: { id: 42, username: 'alice' }, params: { id: '7' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);

    expect(notificationLogService.markRead).toHaveBeenCalledWith(42, 7);
    expect(res.json).toHaveBeenCalledWith({ ok: true });
  });

  it('POST /:id/read rejects non-numeric ids with 400', async () => {
    const { handler } = findRoute('post', '/:id/read');
    const req = { user: { id: 42, username: 'alice' }, params: { id: 'abc' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(notificationLogService.markRead).not.toHaveBeenCalled();
  });

  it('POST /read-all returns the updated count', async () => {
    (notificationLogService.markAllRead as jest.Mock).mockResolvedValue(8);
    const { handler } = findRoute('post', '/read-all');
    const req = { user: { id: 42, username: 'alice' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);
    expect(notificationLogService.markAllRead).toHaveBeenCalledWith(42);
    expect(res.json).toHaveBeenCalledWith({ updated: 8 });
  });

  it('DELETE /read returns the deleted count, scoped to the user', async () => {
    (notificationLogService.deleteRead as jest.Mock).mockResolvedValue(11);
    const { handler } = findRoute('delete', '/read');
    const req = { user: { id: 42, username: 'alice' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);
    expect(notificationLogService.deleteRead).toHaveBeenCalledWith(42);
    expect(res.json).toHaveBeenCalledWith({ deleted: 11 });
  });

  it('DELETE /:id returns ok JSON and forwards the user id', async () => {
    (notificationLogService.deleteOne as jest.Mock).mockResolvedValue(true);
    const { handler } = findRoute('delete', '/:id');
    const req = { user: { id: 42, username: 'alice' }, params: { id: '7' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);
    expect(notificationLogService.deleteOne).toHaveBeenCalledWith(42, 7);
    expect(res.json).toHaveBeenCalledWith({ ok: true });
  });

  it('DELETE /:id rejects non-numeric ids with 400', async () => {
    const { handler } = findRoute('delete', '/:id');
    const req = { user: { id: 42, username: 'alice' }, params: { id: 'abc' } } as unknown as AuthedReq;
    const res = createMockResponse();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(notificationLogService.deleteOne).not.toHaveBeenCalled();
  });
});
