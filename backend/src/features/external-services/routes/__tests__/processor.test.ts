import express from 'express';
import request from 'supertest';

jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

jest.mock('../../services/processorStatusService', () => ({
  processorStatusService: { getSnapshot: jest.fn() },
}));

import { processorStatusService } from '../../services/processorStatusService';
import processorRoutes from '../processor';

const app = express();
app.use('/api/processor', processorRoutes);

describe('GET /api/processor/status', () => {
  it('returns the cached snapshot', async () => {
    (processorStatusService.getSnapshot as jest.Mock).mockReturnValue({
      reachable: true, unreachableReason: null, snapshotAgeMs: 120,
      status: { schema: 1, state: 'idle', transfers: [], errors_in_log: 2 },
    });
    const res = await request(app).get('/api/processor/status');
    expect(res.status).toBe(200);
    expect(res.body.reachable).toBe(true);
    expect(res.body.status.errors_in_log).toBe(2);
  });

  it('returns 200 with reachable:false when the daemon is down (NOT an error)', async () => {
    (processorStatusService.getSnapshot as jest.Mock).mockReturnValue({
      reachable: false, unreachableReason: 'refused', snapshotAgeMs: null, status: null,
    });
    const res = await request(app).get('/api/processor/status');
    expect(res.status).toBe(200);
    expect(res.body.reachable).toBe(false);
    expect(res.body.unreachableReason).toBe('refused');
  });
});
