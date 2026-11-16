import { describe, it, expect } from 'vitest';
import { movieReadySources, showReadySources } from '../readySources';

describe('movieReadySources', () => {
  it('is ready when wanted with sources', () => {
    expect(movieReadySources({ status: 'wanted', torrentAvailability: { count: 4, healthScore: 3 } }))
      .toEqual({ count: 4, healthScore: 3 });
  });
  it('is not ready with no sources, or when not wanted', () => {
    expect(movieReadySources({ status: 'wanted', torrentAvailability: { count: 0, healthScore: 0 } })).toBeNull();
    expect(movieReadySources({ status: 'wanted' })).toBeNull();
    expect(movieReadySources({ status: 'acquiring', torrentAvailability: { count: 4, healthScore: 3 } })).toBeNull();
  });
});

describe('showReadySources', () => {
  const ep = (o: Partial<{ status: string; requestedBy: string; show: number; count: number; health: number }>) => ({
    status: o.status ?? 'wanted',
    requestedBy: o.requestedBy ?? 'dave',
    tvshow: { id: o.show ?? 1 },
    torrent_count: o.count ?? 0,
    torrent_health_score: o.health ?? 0,
  });

  it('sums the user\'s own wanted episodes with sources for that show', () => {
    const eps = [ep({ count: 3, health: 4 }), ep({ count: 2, health: 2 }), ep({ count: 0 }),
      ep({ count: 9, requestedBy: 'kid' }), ep({ count: 9, show: 2 }), ep({ count: 9, status: 'acquiring' })];
    expect(showReadySources('wanted', 1, eps, 'dave')).toEqual({ count: 5, healthScore: 3 });
  });
  it('is not ready when the show is not wanted or nothing has sources', () => {
    expect(showReadySources('acquiring', 1, [ep({ count: 3 })], 'dave')).toBeNull();
    expect(showReadySources('wanted', 1, [ep({ count: 0 })], 'dave')).toBeNull();
    expect(showReadySources('wanted', 1, [ep({ count: 3 })], undefined)).toBeNull();
  });
});
