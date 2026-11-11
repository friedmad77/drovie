import { syncScreenerFlag } from '../screenerFlag';

type MockPool = { query: jest.Mock };

const makePool = (impl?: (...args: unknown[]) => unknown): MockPool => ({
  query: jest.fn(impl ?? (async () => ({ rows: [] })))
});

describe('syncScreenerFlag', () => {
  it('sets is_screener true for a screener title', async () => {
    const pool = makePool();
    await syncScreenerFlag(pool as never, 42, 'Some.Movie.2024.DVDScr.x264-GROUP');
    expect(pool.query).toHaveBeenCalledWith(
      'UPDATE requests SET is_screener = $2 WHERE id = $1',
      [42, true]
    );
  });

  it('clears is_screener for a non-screener title (two-way)', async () => {
    const pool = makePool();
    await syncScreenerFlag(pool as never, 'abc', 'Some.Movie.2024.1080p.BluRay.x264-GROUP');
    expect(pool.query).toHaveBeenCalledWith(
      'UPDATE requests SET is_screener = $2 WHERE id = $1',
      ['abc', false]
    );
  });

  it('is a no-op when the title is missing, null, or whitespace-only', async () => {
    const pool = makePool();
    await syncScreenerFlag(pool as never, 42, undefined);
    await syncScreenerFlag(pool as never, 42, null);
    await syncScreenerFlag(pool as never, 42, '   ');
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('swallows DB errors and never throws', async () => {
    const pool = makePool(async () => {
      throw new Error('db down');
    });
    await expect(
      syncScreenerFlag(pool as never, 42, 'Movie.2024.DVDSCR')
    ).resolves.toBeUndefined();
  });
});
