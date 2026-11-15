import express from 'express';
import request from 'supertest';

jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

jest.mock('../../services/processorStatusService', () => ({
  processorStatusService: { getSnapshot: jest.fn() },
  resolveConfiguredStatusdUrl: jest.fn(),
}));

jest.mock('../../services/processorStatusClient', () => ({
  ...jest.requireActual('../../services/processorStatusClient'),
  fetchProcessorStatus: jest.fn(),
}));

import { processorStatusService, resolveConfiguredStatusdUrl } from '../../services/processorStatusService';
import { fetchProcessorStatus } from '../../services/processorStatusClient';
import processorRoutes from '../processor';

const app = express();
app.use(express.json());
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

describe('POST /api/processor/test', () => {
  beforeEach(() => jest.clearAllMocks());

  it('tests a typed address without saving it', async () => {
    (fetchProcessorStatus as jest.Mock).mockResolvedValue({
      reachable: true,
      status: { state: 'idle', schedule: '*/5 * * * *', last_run: { at: null, at_epoch: null, outcome: null } },
    });
    const res = await request(app).post('/api/processor/test').send({ url: ' http://downloader:9494/ ' });
    expect(res.status).toBe(200);
    expect(fetchProcessorStatus).toHaveBeenCalledWith('http://downloader:9494');
    expect(resolveConfiguredStatusdUrl).not.toHaveBeenCalled();
    expect(res.body).toMatchObject({ reachable: true, url: 'http://downloader:9494', state: 'idle', schedule: '*/5 * * * *' });
  });

  it('falls back to the address Drovie would use now', async () => {
    (resolveConfiguredStatusdUrl as jest.Mock).mockResolvedValue('http://127.0.0.1:9494');
    (fetchProcessorStatus as jest.Mock).mockResolvedValue({ reachable: false, reason: 'refused' });
    const res = await request(app).post('/api/processor/test').send({});
    expect(res.status).toBe(200);
    expect(fetchProcessorStatus).toHaveBeenCalledWith('http://127.0.0.1:9494');
    expect(res.body).toMatchObject({ reachable: false, reason: 'refused', url: 'http://127.0.0.1:9494' });
    expect(res.body.message).toMatch(/Nothing is answering/);
  });

  it('rejects an address that is not http(s)', async () => {
    const res = await request(app).post('/api/processor/test').send({ url: 'ftp://downloader' });
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe('invalid_url');
    expect(fetchProcessorStatus).not.toHaveBeenCalled();
  });
});
