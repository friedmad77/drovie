import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SeasonPackSelectionModal from '../../../src/features/admin/components/SeasonPackSelectionModal';
import type { TVShowGrouping, TorrentScore } from '../../../src/shared/utils/apiTypes';

vi.mock('../../../src/shared/contexts/UIContext', () => ({
  useUI: () => ({ toast: { showToast: vi.fn() } }),
}));
vi.mock('../../../src/features/admin/components/bulk-search/DetailedLogContent', () => ({
  DetailedLogContent: () => null,
}));

const score = (extra: Partial<TorrentScore> = {}): TorrentScore => ({
  total: 80,
  breakdown: { quality: 30, seeders: 20, size: 10, source: 10, encode: 10 },
  weights: { quality: 30, seeders: 20, size: 10, source: 10, encode: 10 },
  confidence: 'high',
  ...extra,
});

const makeGrouping = (
  scores: Array<Partial<TorrentScore>>,
  filtering?: Record<string, unknown>,
): TVShowGrouping => ({
  show_name: 'Magnum, P.I.',
  tmdb_id: 1,
  season: 1,
  episodes: [{ episode_number: 1, id: 1, title: 'Ep' }],
  searchMode: 'season_pack',
  reason: 'complete_season',
  allEpisodesAired: true,
  seasonPackResult: {
    torrents: scores.map((s, i) => ({
      title: `Pack ${i}`,
      download_url: `u${i}`,
      size: 1024,
      seeders: 5,
      score: score(s),
    })),
    detailedLogs: filtering
      ? ({ filtering } as unknown as NonNullable<TVShowGrouping['seasonPackResult']>['detailedLogs'])
      : undefined,
  },
});

const renderModal = (g: TVShowGrouping) =>
  render(
    <SeasonPackSelectionModal isOpen onClose={() => {}} grouping={g} groupingKey="k" onSelectTorrent={async () => {}} />,
  );

const fullFiltering = {
  searchQuery: 'Magnum, P.I. S01 | Magnum PI S01',
  showYear: 1980,
  yearRejectedCount: 44,
  filteringStats: { totalResults: 200, finalResults: 10 },
};

describe('SeasonPackSelectionModal year info', () => {
  it('renders the search summary with queries, year and counts', () => {
    renderModal(makeGrouping([{}], fullFiltering));
    expect(screen.getByTestId('search-summary').textContent).toBe(
      'Searched: "Magnum, P.I. S01", "Magnum PI S01" · Show year 1980 (±1) · 200 results · 44 rejected for wrong year · 10 kept',
    );
  });

  it('omits year segments when absent or zero', () => {
    renderModal(
      makeGrouping([{}], { searchQuery: 'Foo S01', yearRejectedCount: 0, filteringStats: { totalResults: 5, finalResults: 2 } }),
    );
    const text = screen.getByTestId('search-summary').textContent;
    expect(text).toBe('Searched: "Foo S01" · 5 results · 2 kept');
  });

  it('renders no summary without detailedLogs', () => {
    renderModal(makeGrouping([{}]));
    expect(screen.queryByTestId('search-summary')).toBeNull();
  });

  it('renders year badges per yearMatch state (desktop + mobile lists)', () => {
    renderModal(makeGrouping([{ yearMatch: true }, { yearMatch: false }, {}], fullFiltering));
    expect(screen.getAllByText('1980 ✓')).toHaveLength(2);
    expect(screen.getAllByText('no year')).toHaveLength(2);
  });

  it('falls back to "year ✓" when showYear is unknown', () => {
    renderModal(makeGrouping([{ yearMatch: true }], { searchQuery: 'x', filteringStats: { totalResults: 1, finalResults: 1 } }));
    expect(screen.getAllByText('year ✓').length).toBeGreaterThan(0);
  });

  it('shows the year bonus line only when bonus is positive', () => {
    renderModal(makeGrouping([{ bonuses: { yearMatch: 10 } }, { bonuses: { yearMatch: 0 } }, {}], fullFiltering));
    expect(screen.getAllByText('Year match +10')).toHaveLength(2);
    expect(screen.queryByText('Year match +0')).toBeNull();
  });
});
