/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(),
    debug: jest.fn(), status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  })),
}));

import { pool } from '../../../../shared/database/db';
import { enrichSectionsWithAvailability } from '../forYouAvailabilityEnricher';
import { PersonalizedSection } from '../../types';

const mockedQuery = pool.query as jest.Mock;

function shelf(id: string, mediaType: 'movie' | 'tv', items: Array<Record<string, unknown>>): PersonalizedSection {
  return { id, title: id, type: 'media', source: id, mediaType, items };
}

describe('enrichSectionsWithAvailability', () => {
  beforeEach(() => jest.clearAllMocks());

  it('marks movie items present in plex_movies as available', async () => {
    mockedQuery
      // plex_movies active rows
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 1 }, { tmdb_id: 3 }] })
      // plex_availability overrides (movies)
      .mockResolvedValueOnce({ rows: [] })
      // plex_tv_shows active rows
      .mockResolvedValueOnce({ rows: [] });

    const sections = [
      shelf('s1', 'movie', [
        { id: 1, title: 'A' },
        { id: 2, title: 'B' },
        { id: 3, title: 'C', isAvailableOnPlex: undefined },
      ]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items).toEqual([
      { id: 1, title: 'A', isAvailableOnPlex: true },
      { id: 2, title: 'B' },
      { id: 3, title: 'C', isAvailableOnPlex: true },
    ]);
  });

  it('marks tv items present in plex_tv_shows as available', async () => {
    // No movie ids in the input → movie queries are skipped, so only the tv
    // sync query runs.
    mockedQuery.mockResolvedValueOnce({ rows: [{ tmdb_id: 100 }] });

    const sections = [
      shelf('tv-shelf', 'tv', [
        { id: 100, name: 'Show A' },
        { id: 101, name: 'Show B' },
      ]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items).toEqual([
      { id: 100, name: 'Show A', isAvailableOnPlex: true },
      { id: 101, name: 'Show B' },
    ]);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('honors plex_availability overrides (override-true beats missing sync row; override-false beats sync row)', async () => {
    mockedQuery
      // sync: 1 present
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 1 }] })
      // overrides: 1 -> false (forces unavailable), 2 -> true (forces available)
      .mockResolvedValueOnce({ rows: [
        { tmdb_id: 1, is_available: false },
        { tmdb_id: 2, is_available: true },
      ]})
      .mockResolvedValueOnce({ rows: [] });

    const sections = [
      shelf('s1', 'movie', [
        { id: 1, title: 'Was synced, now overridden unavailable' },
        { id: 2, title: 'Not synced but overridden available' },
        { id: 3, title: 'Truly missing' },
      ]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items[0]).toEqual({ id: 1, title: 'Was synced, now overridden unavailable' }); // no fabricated false
    expect(out[0].items[1]).toEqual({ id: 2, title: 'Not synced but overridden available', isAvailableOnPlex: true });
    expect(out[0].items[2]).toEqual({ id: 3, title: 'Truly missing' });
  });

  it('passes through items already available with a rating key without re-querying for them', async () => {
    const sections = [
      shelf('s1', 'movie', [
        { id: 1, title: 'Pre-enriched', isAvailableOnPlex: true, plexRatingKey: '55' },
      ]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items).toEqual([{ id: 1, title: 'Pre-enriched', isAvailableOnPlex: true, plexRatingKey: '55' }]);
    // No unresolved ids → enricher skips the DB entirely. Explicit not-called
    // assertion (the previous `if (movieCallArgs && ...)` guard short-circuited
    // when mockedQuery.mock.calls was empty, making the test vacuous).
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('returns sections unchanged when there are no unresolved items', async () => {
    const sections = [
      shelf('s1', 'movie', [
        { id: 1, isAvailableOnPlex: true, plexRatingKey: '55' },
      ]),
    ];
    const out = await enrichSectionsWithAvailability(sections);
    expect(out).toEqual(sections);
    // Skips DB entirely when nothing to look up — both movie ids and tv ids are empty.
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('attaches Plex rating keys so the web cards can offer Play', async () => {
    mockedQuery
      // plex_movies active rows
      .mockResolvedValueOnce({ rows: [
        { tmdb_id: 1, plex_rating_key: '101' },
        { tmdb_id: 2, plex_rating_key: '102' },
        { tmdb_id: 4, plex_rating_key: '104' },
      ] })
      // overrides: 4 forced unavailable
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 4, is_available: false }] });

    const sections = [
      shelf('s1', 'movie', [
        { id: 1, title: 'Newly found' },
        { id: 2, title: 'Available, no key', isAvailableOnPlex: true },
        { id: 3, title: 'Keeps its key', isAvailableOnPlex: true, plexRatingKey: '9' },
        { id: 4, title: 'Overridden unavailable' },
      ]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items).toEqual([
      { id: 1, title: 'Newly found', isAvailableOnPlex: true, plexRatingKey: '101' },
      { id: 2, title: 'Available, no key', isAvailableOnPlex: true, plexRatingKey: '102' },
      { id: 3, title: 'Keeps its key', isAvailableOnPlex: true, plexRatingKey: '9' },
      { id: 4, title: 'Overridden unavailable' },
    ]);
  });

  it('attaches show rating keys to tv items', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ tmdb_id: 100, plex_rating_key: '700' }] });
    const out = await enrichSectionsWithAvailability([shelf('tv', 'tv', [{ id: 100, name: 'Show' }])]);
    expect(out[0].items).toEqual([{ id: 100, name: 'Show', isAvailableOnPlex: true, plexRatingKey: '700' }]);
  });

  it('throws on DB error (so the aggregator can skip caching the unenriched response)', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('connection refused'));

    const sections = [
      shelf('s1', 'movie', [
        { id: 1, title: 'A' },
        { id: 2, title: 'B' },
      ]),
    ];

    await expect(enrichSectionsWithAvailability(sections)).rejects.toThrow('connection refused');
  });

  it('handles mixed movie + tv sections in a single pass', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 10 }] })          // movies sync
      .mockResolvedValueOnce({ rows: [] })                         // movie overrides
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 200 }] });        // tv sync

    const sections = [
      shelf('movies', 'movie', [{ id: 10 }, { id: 11 }]),
      shelf('tv', 'tv', [{ id: 200 }, { id: 201 }]),
    ];

    const out = await enrichSectionsWithAvailability(sections);
    expect(out[0].items).toEqual([{ id: 10, isAvailableOnPlex: true }, { id: 11 }]);
    expect(out[1].items).toEqual([{ id: 200, isAvailableOnPlex: true }, { id: 201 }]);
  });

  it('returns immediately when there are zero sections', async () => {
    const out = await enrichSectionsWithAvailability([]);
    expect(out).toEqual([]);
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});
