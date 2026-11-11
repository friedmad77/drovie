import { tmdbGet } from '../../tmdb/tmdbClient';
import { fetchTmdbListWithBackfill } from '../tmdbListBackfill';

// Paging goes through the shared TMDB client (global limiter + 429 retry),
// so that is what gets stubbed here rather than axios directly.
jest.mock('../../tmdb/tmdbClient');
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

// Loosely typed: these stubs return only the `data` the helper reads, not a
// full AxiosResponse.
const mockedGet = tmdbGet as unknown as jest.Mock;

// Each page returns 5 items; `passCount` of them pass the predicate below.
const page = (passCount: number) => ({
  data: {
    results: [
      ...Array.from({ length: passCount }, (_, i) => ({ id: i, keep: true })),
      ...Array.from({ length: 5 - passCount }, (_, i) => ({ id: 100 + i, keep: false })),
    ],
  },
});

const passes = (item: { keep?: boolean }) => item.keep === true;

describe('fetchTmdbListWithBackfill', () => {
  afterEach(() => jest.clearAllMocks());

  it('fetches only one page when no predicate is supplied', async () => {
    mockedGet.mockResolvedValue(page(2));
    const out = await fetchTmdbListWithBackfill('url', {}, { target: 20, maxPages: 3 });
    expect(mockedGet).toHaveBeenCalledTimes(1);
    expect(out).toHaveLength(5);
  });

  it('pages until enough passing items are accumulated', async () => {
    // 2 passing per page; need target 5 → must fetch 3 pages (6 passing).
    mockedGet.mockResolvedValue(page(2));
    const out = await fetchTmdbListWithBackfill('url', {}, { target: 5, maxPages: 5, passes });
    expect(mockedGet).toHaveBeenCalledTimes(3);
    expect(out).toHaveLength(15);
  });

  it('stops at maxPages even if the target is unmet', async () => {
    mockedGet.mockResolvedValue(page(1)); // only 1 passing per page
    const out = await fetchTmdbListWithBackfill('url', {}, { target: 20, maxPages: 2, passes });
    expect(mockedGet).toHaveBeenCalledTimes(2);
    expect(out).toHaveLength(10);
  });

  it('stops on page 1 when the target is already met', async () => {
    mockedGet.mockResolvedValue(page(5)); // all 5 pass
    const out = await fetchTmdbListWithBackfill('url', {}, { target: 5, maxPages: 3, passes });
    expect(mockedGet).toHaveBeenCalledTimes(1);
    expect(out).toHaveLength(5);
  });

  it('returns what it has when a later page fetch fails', async () => {
    mockedGet.mockResolvedValueOnce(page(2)).mockRejectedValueOnce(new Error('boom'));
    const out = await fetchTmdbListWithBackfill('url', {}, { target: 20, maxPages: 3, passes });
    expect(out).toHaveLength(5);
  });
});
