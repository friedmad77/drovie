import express from 'express';
import request from 'supertest';

jest.mock('../../database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

import { requireSignedIn } from '../auth';
import { INTERNAL_REQUEST_HEADER, internalRequestToken } from '../../utils/internalRequestToken';

function app() {
  const a = express();
  a.use('/api/movies', requireSignedIn);
  a.use('/api/tv', requireSignedIn);
  a.get('/api/movies/trending/week', (_req, res) => res.json({ ok: true }));
  a.get('/api/tv-requests/mine', (_req, res) => res.json({ ok: true }));
  return a;
}

describe('requireSignedIn (PLX-398)', () => {
  it('refuses an anonymous browse request', async () => {
    await request(app()).get('/api/movies/trending/week').expect(401);
  });

  it('refuses a guessed internal header', async () => {
    await request(app())
      .get('/api/movies/trending/week')
      .set(INTERNAL_REQUEST_HEADER, 'a'.repeat(64))
      .expect(401);
  });

  it('lets this server call itself with the process secret', async () => {
    await request(app())
      .get('/api/movies/trending/week')
      .set(INTERNAL_REQUEST_HEADER, internalRequestToken())
      .expect(200);
  });

  it('does not cover /api/tv-requests through the /api/tv mount', async () => {
    await request(app()).get('/api/tv-requests/mine').expect(200);
  });
});
